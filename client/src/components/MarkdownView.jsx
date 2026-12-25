import { useState, useEffect, useMemo, useRef, useCallback, useContext, createContext, Component } from 'react'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { oneLight }    from 'react-syntax-highlighter/dist/esm/styles/prism'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import remarkBreaks from 'remark-breaks'
import rehypeRaw from 'rehype-raw'
import rehypeSanitize, { defaultSchema } from 'rehype-sanitize'
import * as api from '../api'
import { FONT_MONO, FONT_SERIF } from '../constants'
import { rehypeHeadingIds, scrollToAnchor } from '../markdownAnchors'

// Raw HTML in markdown is sanitized (scripts, event handlers, iframes, javascript: URLs
// are dropped). Heading ids keep their plain form (no `user-content-` prefix) so
// in-page anchors keep working; task-list checkboxes from remark-gfm stay allowed.
const SANITIZE_SCHEMA = { ...defaultSchema, clobberPrefix: '' }

// CommonMark doesn't close `**...**` emphasis when a letter follows the closer,
// so `**강조**를` never becomes bold. Preprocess by converting that exact
// pattern into raw `<strong>` HTML (rehype-raw is enabled). Code fences and
// inline code are left untouched.
const HANGUL_LOOKAHEAD = /\*\*([^*\n]+?)\*\*(?=[\uAC00-\uD7A3])/g

function preprocessKoreanBold(src) {
  if (!src || src.indexOf('**') === -1) return src
  const lines = src.split('\n')
  let inFence = false
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    if (/^\s{0,3}(```|~~~)/.test(line)) { inFence = !inFence; continue }
    if (inFence) continue
    lines[i] = transformLineOutsideInlineCode(line)
  }
  return lines.join('\n')
}

function transformLineOutsideInlineCode(line) {
  if (line.indexOf('`') === -1) return line.replace(HANGUL_LOOKAHEAD, '<strong>$1</strong>')
  let out = ''
  let i = 0
  while (i < line.length) {
    if (line[i] === '`') {
      const close = line.indexOf('`', i + 1)
      if (close !== -1) { out += line.slice(i, close + 1); i = close + 1; continue }
      out += line.slice(i); break
    }
    const next = line.indexOf('`', i)
    const end = next === -1 ? line.length : next
    out += line.slice(i, end).replace(HANGUL_LOOKAHEAD, '<strong>$1</strong>')
    i = end
  }
  return out
}

function BrokenImagePlaceholder({ src }) {
  return (
    <div style={{
      display:'inline-flex', alignItems:'center', gap:'10px',
      padding:'10px 14px', margin:'8px 0',
      border:'1.5px dashed var(--error)', borderRadius:'4px',
      color:'var(--error)', fontSize:'12px', fontFamily:FONT_MONO,
      background:'color-mix(in srgb, var(--error) 6%, transparent)',
    }}>
      <span aria-hidden="true" style={{ fontSize:'14px' }}>⊘</span>
      <span>image missing: {src}</span>
    </div>
  )
}

const imageCache = new Map()
const IMAGE_CACHE_LIMIT = 30

function joinPath(dir, rel) {
  const parts = []
  for (const part of (rel.startsWith('/') ? rel : dir + '/' + rel).split('/')) {
    if (part === '..') parts.pop()
    else if (part && part !== '.') parts.push(part)
  }
  return '/' + parts.join('/')
}

function rememberImage(path, dataUrl) {
  imageCache.delete(path)
  imageCache.set(path, dataUrl)
  if (imageCache.size > IMAGE_CACHE_LIMIT) imageCache.delete(imageCache.keys().next().value)
}

function MarkdownImage({ src, alt, fileDirPath, forcedBroken }) {
  const isDirect = !!src && /^(data:|https?:)/.test(src)
  const path = src && !isDirect ? joinPath(fileDirPath || '', src) : null
  const [loaded, setLoaded] = useState(() => ({ path, url: imageCache.get(path) ?? null }))
  useEffect(() => {
    if (!path || forcedBroken) return
    let cancelled = false
    const load = () => api.readImage(path)
      .then(r => { rememberImage(path, r.dataUrl); if (!cancelled) setLoaded({ path, url: r.dataUrl }) })
      .catch(() => { imageCache.delete(path); if (!cancelled) setLoaded({ path, url: null }) })
    load()
    const unlisten = api.onFileChanged?.(payload => { if (payload?.paths?.includes(path)) load() })
    return () => { cancelled = true; unlisten?.then(fn => fn?.()).catch(() => {}) }
  }, [path, forcedBroken])
  if (forcedBroken) return <BrokenImagePlaceholder src={src} />
  const url = isDirect ? src : loaded.path === path ? loaded.url : imageCache.get(path)
  if (!url) return <span style={{ color:'var(--muted)', fontSize:'13px' }}>[image: {alt || src}]</span>
  return <img src={url} alt={alt || ''} style={{ maxWidth:'100%', borderRadius:'4px', margin:'8px 0' }} />
}

const EXTERNAL_SCHEMES = ['http://', 'https://', 'mailto:', 'tel:']

function classifyHref(href) {
  if (!href) return { kind: 'invalid' }
  const trimmed = href.trim()
  if (!trimmed) return { kind: 'invalid' }
  if (trimmed.startsWith('#')) return { kind: 'anchor' }
  if (trimmed.startsWith('//')) return { kind: 'external', url: 'https:' + trimmed }
  const lower = trimmed.toLowerCase()
  if (EXTERNAL_SCHEMES.some(s => lower.startsWith(s))) return { kind: 'external', url: trimmed }
  // Any other scheme-looking thing (e.g., `javascript:`, `file:`) — refuse rather than treat as internal
  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) return { kind: 'invalid' }
  return { kind: 'internal', rel: trimmed }
}

function resolveInternal(rel, fileDirPath, rootPath) {
  const noFrag = rel.split('#')[0]
  const noQuery = noFrag.split('?')[0]
  if (!noQuery) return null
  const decoded = (() => { try { return decodeURIComponent(noQuery) } catch { return noQuery } })()
  if (decoded.startsWith('/')) return (rootPath || '') + decoded
  return (fileDirPath || '') + '/' + decoded
}

function InternalLink({ href, children, fileDirPath, rootPath, onLinkOpen }) {
  const handleClick = (e) => {
    e.preventDefault()
    const abs = resolveInternal(href, fileDirPath, rootPath)
    if (!abs || !onLinkOpen) return
    const name = abs.split('/').filter(Boolean).pop() || abs
    onLinkOpen({ path: abs, name, isDirectory: false })
  }
  return (
    <a href={href} onClick={handleClick}
       style={{ color:'var(--link)', textDecoration:'underline', textUnderlineOffset:'2px', cursor:'pointer' }}>
      {children}
    </a>
  )
}

function ExternalLink({ url, children }) {
  const handleClick = (e) => {
    e.preventDefault()
    api.openExternal(url).catch(err => console.error('open_external failed:', err))
  }
  return (
    <a href={url} onClick={handleClick}
       style={{ color:'var(--link)', textDecoration:'underline', textUnderlineOffset:'2px', cursor:'pointer' }}>
      {children}
      <span aria-hidden="true" style={{ fontSize:'0.85em', marginLeft:'2px', opacity:0.65 }}>↗</span>
    </a>
  )
}

function BrokenLink({ href, children }) {
  return (
    <a href={href}
       onClick={(e) => e.preventDefault()}
       title={`Broken link: ${href}`}
       style={{ color:'var(--error)', textDecoration:'underline dotted 1.5px', textUnderlineOffset:'3px', cursor:'help' }}>
      {children}
    </a>
  )
}

// Flip the `[ ]` / `[x]` task marker on a 1-based source line. Returns new content, or null.
// The marker may follow a bullet or a number, at any depth of quotes and nested lists.
const TASK_LINE = /^((?:\s*(?:>|(?:[-*+]|\d{1,9}[.)])\s))*\s*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX])\]/

export function toggleTaskAtLine(content, lineNumber) {
  const lines = content.split('\n')
  const i = lineNumber - 1
  if (i < 0 || i >= lines.length) return null
  const m = lines[i].match(TASK_LINE)
  if (!m) return null
  lines[i] = m[1] + '[' + (m[2] === ' ' ? 'x' : ' ') + ']' + lines[i].slice(m[1].length + 3)
  return lines.join('\n')
}

// Values that change while a document is open travel by context. The component map
// below must stay stable: a new component type would re-attach the whole document.
const DocContext = createContext({ brokenHrefs: null, toggle: null })
const TaskLine = createContext(null)

const LINK_STYLE = { color:'var(--link)', textDecoration:'underline', textUnderlineOffset:'2px', cursor:'pointer' }

// Restores the search highlights' original text nodes before React patches the
// DOM, so it updates the nodes it knows about.
class BeforeDomUpdate extends Component {
  getSnapshotBeforeUpdate(prev) {
    if (prev.deps.some((d, i) => d !== this.props.deps[i])) this.props.run()
    return null
  }
  componentDidUpdate() {}
  render() { return this.props.children }
}

function makeMarkdownComponents(isDark, fileDirPath, rootPath, onLinkOpen) {
  const border = '1px solid var(--border)'
  const hl = isDark ? vscDarkPlus : oneLight
  const isBroken = (brokenHrefs, href) => !!href && !!brokenHrefs && brokenHrefs.has(href)
  const heading = (Tag, style) => function Heading({ children, id, className }) {
    return <Tag id={id} className={className} style={{ color:'var(--text)', lineHeight:1.4, scrollMarginTop:'12px', ...style }}>{children}</Tag>
  }

  function Link({ href, children, id, name }) {
    const { brokenHrefs } = useContext(DocContext)
    if (!href) return <a id={id} name={name}>{children}</a>
    if (isBroken(brokenHrefs, href)) return <BrokenLink href={href}>{children}</BrokenLink>
    const c = classifyHref(href)
    if (c.kind === 'external') return <ExternalLink url={c.url}>{children}</ExternalLink>
    if (c.kind === 'internal') return <InternalLink href={c.rel} fileDirPath={fileDirPath} rootPath={rootPath} onLinkOpen={onLinkOpen}>{children}</InternalLink>
    if (c.kind === 'anchor') {
      return <a id={id} href={href} style={LINK_STYLE}
        onClick={e => { e.preventDefault(); scrollToAnchor(e.currentTarget.closest('.md-body'), href) }}>{children}</a>
    }
    // invalid — plain text styling, non-navigating
    return <a href={href} onClick={e => e.preventDefault()} style={{ color:'var(--muted)', textDecoration:'underline', textUnderlineOffset:'2px', cursor:'default' }}>{children}</a>
  }

  function ListItem({ children, node, id, className }) {
    const isTask = String(className ?? '').includes('task-list-item')
    return (
      <TaskLine.Provider value={isTask ? node?.position?.start?.line ?? null : null}>
        <li id={id} className={className} style={{ marginBottom:'6px', color:'var(--text)', lineHeight:'1.75', ...(isTask && { listStyle:'none', marginLeft:'-20px' }) }}>{children}</li>
      </TaskLine.Provider>
    )
  }

  // GFM task checkboxes (inside a <p> in loose lists) are click-toggleable.
  function Checkbox({ type, checked, disabled }) {
    const line = useContext(TaskLine)
    const { toggle } = useContext(DocContext)
    if (type !== 'checkbox') return <input type={type} disabled={disabled} />
    const live = !!line && !!toggle
    return <input type="checkbox" checked={!!checked} disabled={!live} onChange={() => live && toggle(line)}
      style={{ marginRight:'8px', cursor: live ? 'pointer' : 'default', accentColor:'var(--accent)', verticalAlign:'middle' }} />
  }

  function Image({ src, alt }) {
    const { brokenHrefs } = useContext(DocContext)
    return <MarkdownImage src={src} alt={alt} fileDirPath={fileDirPath} forcedBroken={isBroken(brokenHrefs, src)} />
  }

  return {
    h1: heading('h1', { fontFamily:FONT_SERIF, fontStyle:'italic', fontSize:'28px', fontWeight:400, borderBottom:border, paddingBottom:'8px', marginBottom:'16px', marginTop:'32px' }),
    h2: heading('h2', { fontSize:'19px', fontWeight:600, borderBottom:border, paddingBottom:'4px', marginTop:'32px', marginBottom:'8px' }),
    h3: heading('h3', { fontSize:'17px', fontWeight:600, marginTop:'24px', marginBottom:'8px' }),
    h4: heading('h4', { fontSize:'15px', fontWeight:600, marginTop:'20px', marginBottom:'6px' }),
    h5: heading('h5', { fontSize:'14px', fontWeight:600, marginTop:'16px', marginBottom:'6px' }),
    h6: heading('h6', { fontSize:'13px', fontWeight:600, color:'var(--muted)', marginTop:'16px', marginBottom:'6px' }),
    p: ({children}) => <p style={{ marginBottom:'8px', color:'var(--text)', lineHeight:'1.75' }}>{children}</p>,
    code: ({children, className, node}) => {
      const isBlock = node?.position?.start?.line !== node?.position?.end?.line || !!className
      const language = className?.replace('language-','') || 'text'
      return isBlock
        ? <SyntaxHighlighter language={language} style={hl}
            customStyle={{ borderRadius:'6px', fontSize:'13px', marginBottom:'12px', border, background:'var(--code-bg)', fontFamily:FONT_MONO }}
            codeTagProps={{ className:`language-${language}`, style:{ ...hl['code[class*="language-"]'], background:'transparent', fontFamily:FONT_MONO } }}>{String(children).replace(/\n$/,'')}</SyntaxHighlighter>
        : <code style={{ background:'var(--surface-2)', padding:'1px 5px', borderRadius:'3px', color:'var(--accent)', fontSize:'0.85em', fontFamily:FONT_MONO, letterSpacing:'0.01em' }}>{children}</code>
    },
    a: Link,
    ul: ({children}) => <ul style={{ paddingLeft:'20px', marginBottom:'12px', marginTop:'6px' }}>{children}</ul>,
    ol: ({children}) => <ol style={{ paddingLeft:'20px', marginBottom:'12px', marginTop:'6px' }}>{children}</ol>,
    li: ListItem,
    input: Checkbox,
    blockquote: ({children}) => <blockquote style={{ borderLeft:'3px solid var(--accent)', paddingLeft:'16px', margin:'0 0 8px 0', color:'var(--muted)' }}>{children}</blockquote>,
    hr: () => <hr style={{ border:'none', borderTop:'1px solid var(--border)', margin:'24px 0' }} />,
    strong: ({children}) => <strong style={{ fontWeight:600 }}>{children}</strong>,
    // A wide table scrolls by itself; `break-word` keeps cells from collapsing to one letter.
    table: ({children}) => <div className="md-table" style={{ overflowX:'auto', marginBottom:'16px' }}><table style={{ borderCollapse:'collapse', width:'100%', fontSize:'14px', overflowWrap:'break-word' }}>{children}</table></div>,
    thead: ({children}) => <thead style={{ borderBottom:'2px solid var(--border)' }}>{children}</thead>,
    th: ({children, style}) => <th style={{ padding:'5px 8px', textAlign:'left', fontWeight:600, ...style }}>{children}</th>,
    td: ({children, style}) => <td style={{ padding:'5px 8px', borderBottom:'1px solid var(--border)', ...style }}>{children}</td>,
    tr: ({children}) => <tr>{children}</tr>,
    img: Image,
  }
}

export default function MarkdownView({ content, isDark, fileDirPath, rootPath, onLinkOpen, brokenHrefs, searchQuery = '', currentMatchIdx = 0, onMatchesFound, zoom = 1, onTaskToggle, onActivateEdit }) {
  const latestRef = useRef(null)
  latestRef.current = { content, onTaskToggle }
  const handleToggleLine = useCallback((line) => {
    const { content: current, onTaskToggle: save } = latestRef.current
    const next = toggleTaskAtLine(current, line)
    if (next != null && next !== current) save?.(next)
  }, [])
  const handleDoubleClick = useCallback((e) => {
    if (!onActivateEdit) return
    if (e.target.closest('input, a')) return
    if (window.getSelection()?.toString().length > 0) return
    onActivateEdit()
  }, [onActivateEdit])
  const components = useMemo(() => makeMarkdownComponents(isDark, fileDirPath, rootPath, onLinkOpen), [isDark, fileDirPath, rootPath, onLinkOpen])
  const canToggle = !!onTaskToggle
  const context = useMemo(() => ({ brokenHrefs, toggle: canToggle ? handleToggleLine : null }), [brokenHrefs, canToggle, handleToggleLine])
  const processedContent = useMemo(() => preprocessKoreanBold(content), [content])
  const containerRef = useRef(null)
  const currentMarkRef = useRef(null)
  const marksRef = useRef([])
  const scrolledForRef = useRef('')

  // Each search mark stands in for a text node React owns; put those nodes back.
  const restoreMarks = useCallback(() => {
    for (const { original, nodes } of marksRef.current.reverse()) {
      const parent = nodes[0].parentNode
      if (!parent) continue
      parent.insertBefore(original, nodes[0])
      nodes.forEach(n => { if (n.parentNode === parent) parent.removeChild(n) })
    }
    marksRef.current = []
  }, [])

  // ReactMarkdown renders synchronously, so the DOM is ready once this effect runs.
  // Mark highlight color lives in CSS vars (index.html).
  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    restoreMarks()
    currentMarkRef.current = null

    if (!searchQuery) {
      onMatchesFound?.(0)
      return
    }

    const q = searchQuery.toLowerCase()
    const qlen = q.length
    const walker = document.createTreeWalker(container, NodeFilter.SHOW_TEXT, {
      acceptNode: (n) => (n.nodeValue ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT)
    })
    const nodes = []
    let cur
    while ((cur = walker.nextNode())) nodes.push(cur)

    let count = 0
    for (const node of nodes) {
      const text = node.nodeValue
      const lower = text.toLowerCase()
      if (lower.indexOf(q) === -1) continue
      const frag = document.createDocumentFragment()
      let i = 0, pos
      while ((pos = lower.indexOf(q, i)) !== -1) {
        if (pos > i) frag.appendChild(document.createTextNode(text.slice(i, pos)))
        const mark = document.createElement('mark')
        mark.setAttribute('data-md-match', '')
        mark.textContent = text.slice(pos, pos + qlen)
        frag.appendChild(mark)
        count++
        i = pos + qlen
      }
      if (i < text.length) frag.appendChild(document.createTextNode(text.slice(i)))
      if (!node.parentNode) continue
      marksRef.current.push({ original: node, nodes: [...frag.childNodes] })
      node.parentNode.replaceChild(frag, node)
    }

    onMatchesFound?.(count)
  // onMatchesFound is a stable useState setter by contract; excluded from deps intentionally
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchQuery, content, isDark, brokenHrefs])

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    const marks = container.querySelectorAll('mark[data-md-match]')
    if (marks.length === 0) { currentMarkRef.current = null; return }
    const next = marks[currentMatchIdx]
    const prev = currentMarkRef.current
    if (prev && prev !== next) prev.removeAttribute('data-current')
    if (next) {
      next.setAttribute('data-current', 'true')
      // A re-render of the same search must not move the reader.
      const key = `${searchQuery}\n${currentMatchIdx}`
      if (scrolledForRef.current !== key) next.scrollIntoView({ block: 'center', behavior: 'smooth' })
      scrolledForRef.current = key
    }
    currentMarkRef.current = next || null
  }, [currentMatchIdx, searchQuery, content, isDark, brokenHrefs])

  useEffect(() => { if (!searchQuery) scrolledForRef.current = '' }, [searchQuery])

  return (
    <div ref={containerRef} className="md-body" onDoubleClick={onActivateEdit ? handleDoubleClick : undefined} style={{ color:'var(--text)', lineHeight:'1.75', fontSize:'15px', maxWidth:'72ch', wordBreak:'keep-all', overflowWrap:'anywhere', zoom }}>
      <BeforeDomUpdate deps={[content, isDark, brokenHrefs]} run={restoreMarks}>
        <DocContext.Provider value={context}>
          <ReactMarkdown remarkPlugins={[[remarkGfm, { singleTilde: false }], remarkBreaks]} rehypePlugins={[rehypeRaw, [rehypeSanitize, SANITIZE_SCHEMA], rehypeHeadingIds]} components={components}>{processedContent}</ReactMarkdown>
        </DocContext.Provider>
      </BeforeDomUpdate>
    </div>
  )
}
