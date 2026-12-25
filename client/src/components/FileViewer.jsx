import { matchShortcut } from '../shortcuts'
import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Prism as SyntaxHighlighter } from 'react-syntax-highlighter'
import { List as VirtualList } from 'react-window'
import { vscDarkPlus } from 'react-syntax-highlighter/dist/esm/styles/prism'
import { oneLight }    from 'react-syntax-highlighter/dist/esm/styles/prism'
import * as api from '../api'
import CodeRow from './CodeRow'
import PlainCodeRow from './PlainCodeRow'
import DiffView from './DiffView'
import MarkdownView from './MarkdownView'
import BacklinksPanel from './BacklinksPanel'
import ViewerHeader from './ViewerHeader'
import ViewerSearchBar from './ViewerSearchBar'
import EditPane from './EditPane'
import ChangedOnDisk from './ChangedOnDisk'
import ReadError from './ReadError'
import { usePersistedZoom } from '../hooks/usePersistedZoom'
import { useFileSearch } from '../hooks/useFileSearch'
import { restoreScrollTop, reapplyOnLoad } from '../restoreScroll'
import { scrollToAnchor } from '../markdownAnchors'
import { resolveKey, EDIT_PADDING_PX, LINE_HEIGHT_PX, FONT_MONO, EXT_TO_DISPLAY, HIGHLIGHT_SIZE_LIMIT } from '../constants'

const lineStart = (text, line) => {
  let at = 0
  for (let i = 0; i < line; i++) {
    const next = text.indexOf('\n', at)
    if (next === -1) break
    at = next + 1
  }
  return at
}

const FileViewer = ({
  selectedFile, content, isEditing, editContent, isDirty, isMd, isDark,
  onEditContentChange, onEnterEdit, onExitEdit, onSave, onViewTaskToggle,
  isFocused, onFocus, onClose, innerRef,
  gitDirty, diffMode, onEnterDiff, onExitDiff,
  externallyChanged, missing, readError, onReload, openSearchRef, closeSearchRef,
  rootPath, onLinkOpen,
  onBack, onForward, canBack, canForward,
  initialScroll, onScrollChange, loading, readOnly,
}) => {
  const [mdTab, setMdTab] = useState('edit')
  const [diffData, setDiffData] = useState(null)
  const [diffError, setDiffError] = useState('')
  const [diffSideBySide, setDiffSideBySide] = useState(false)
  const [copied, setCopied] = useState(false)
  const [wrapEnabled, setWrapEnabled] = useState(true)
  const textareaRef        = useRef(null)
  const listRef            = useRef(null)
  const scrollContainerRef = useRef(null)
  const pendingScrollRef   = useRef(null)
  const lastViewScrollRef  = useRef(null)  // { type:'code', line } | { type:'md', ratio, top }
  // Caret and scroll of the editor, and which view position they belong to.
  const editStateRef       = useRef(null)  // { top, start, end, anchor, preview }
  const mdTabRef           = useRef(mdTab)
  mdTabRef.current = mdTab
  const ext = selectedFile?.name.split('.').pop()?.toLowerCase() ?? ''
  const langBadge = EXT_TO_DISPLAY[ext] || ext || '—'

  const [brokenHrefs, setBrokenHrefs] = useState(null)

  const search = useFileSearch({ content, isMd, listRef, openSearchRef, closeSearchRef })
  const {
    searchOpen, searchQuery, setSearchQuery, currentMatchIdx, setCurrentMatchIdx, setMdMatchCount,
    totalMatches, searchInputRef, searchNext, searchPrev, closeSearch, searchMatchSet, currentMatchLine,
  } = search

  // Cmd +/- zoom for markdown preview (Cmd+0 resets).
  const mdZoomActive = isMd && !diffMode && (!isEditing || mdTab === 'preview')
  const mdZoom = usePersistedZoom('vibe-md-zoom', mdZoomActive)
  // Cmd +/- zoom for the edit textarea. Mutually exclusive with mdZoomActive —
  // the markdown preview pane is never the edit pane.
  const editZoomActive = isEditing && (!isMd || mdTab === 'edit')
  const editZoom = usePersistedZoom('vibe-edit-zoom', editZoomActive)
  // Read at edit-entry time only — keeps the scroll-restore effect off editZoom's deps.
  const editZoomRef = useRef(editZoom)
  editZoomRef.current = editZoom

  useEffect(() => {
    if (!selectedFile?.path || !isMd) { setBrokenHrefs(null); return }
    let cancelled = false
    const load = () => {
      api.getOutgoingLinks(selectedFile.path).then(list => {
        if (cancelled) return
        const set = new Set()
        for (const l of list || []) {
          if (!l.isExternal && l.target === null && l.rawHref) set.add(l.rawHref)
        }
        // Same links, same object: nothing to redraw.
        setBrokenHrefs(prev => prev && prev.size === set.size && [...set].every(h => prev.has(h)) ? prev : set)
      }).catch(() => { if (!cancelled) setBrokenHrefs(null) })
    }
    load()
    const unlistenPromises = [api.onLinkIndexReady(load), api.onFileChanged(load)]
    return () => {
      cancelled = true
      unlistenPromises.forEach(p => p.then(fn => fn && fn()).catch(() => {}))
    }
  }, [selectedFile?.path, isMd])

  const copyAll = useCallback(() => {
    if (!content) return
    navigator.clipboard.writeText(content).then(() => {
      setCopied(true)
      setTimeout(() => setCopied(false), 1500)
    })
  }, [content])

  useEffect(() => {
    const { edit = null, mdTab: tab = 'edit', ...view } = initialScroll ?? {}
    setMdTab(tab); setDiffData(null); setDiffError(''); setDiffSideBySide(false); closeSearch()
    lastViewScrollRef.current = view.type && view.type !== 'top' ? view : null
    editStateRef.current = edit
    pendingScrollRef.current = view.type ? view : { type: 'top' }
  }, [selectedFile])

  // The parent keeps one record per tab and history entry, so a tab switch comes
  // back with the same view position, caret and editor scroll.
  const report = useCallback(() => {
    onScrollChange?.({
      ...(lastViewScrollRef.current ?? { type: 'top' }),
      ...(editStateRef.current && { edit: editStateRef.current }),
      ...(mdTabRef.current !== 'edit' && { mdTab: mdTabRef.current }),
    })
  }, [onScrollChange])

  // Leaving the view (edit, preview, diff) unmounts it: note where to come back to.
  const showingView = !isEditing && !diffMode
  useEffect(() => {
    if (!showingView && !pendingScrollRef.current) pendingScrollRef.current = lastViewScrollRef.current
  }, [showingView])

  useEffect(() => {
    if (!pendingScrollRef.current || !selectedFile || !content || readError) return
    if (!showingView) return
    const pending = pendingScrollRef.current
    pendingScrollRef.current = null
    const apply = () => {
      if (isMd) {
        const el = scrollContainerRef.current
        if (!el) return
        if (pending.type === 'anchor') {
          const jump = () => scrollToAnchor(el.querySelector('.md-body'), pending.hash)
          el.scrollTop = 0
          jump()
          reapplyOnLoad(el, jump)
        }
        else if (pending.type !== 'md') el.scrollTop = 0
        else if (pending.top != null) restoreScrollTop(el, pending.top)
        else el.scrollTop = Math.round(pending.ratio * Math.max(0, el.scrollHeight - el.clientHeight))
      } else {
        if (!listRef.current) return
        const idx = pending.type === 'code' ? pending.line : 0
        listRef.current.scrollToRow({ index: idx, align: 'start' })
      }
    }
    // An extra frame: content mounts, then its height resolves.
    requestAnimationFrame(() => requestAnimationFrame(apply))
  }, [content, selectedFile, isMd, showingView, readError])

  const showEditPane    = isEditing && (!isMd || mdTab === 'edit')
  const showPreviewPane = isEditing && isMd && mdTab === 'preview'
  const viewAnchor = () => {
    const last = lastViewScrollRef.current
    return !last ? 0 : last.type === 'code' ? last.line : last.top ?? last.ratio
  }

  // Entering the editor: back to where you were in it if the view hasn't moved
  // since, otherwise to the part of the document you were reading.
  // Order matters: focus() scrolls to the caret, so set scrollTop again after it.
  useEffect(() => {
    if (!showEditPane) return
    requestAnimationFrame(() => {
      const el = textareaRef.current
      if (!el) return
      const saved = editStateRef.current
      const last = lastViewScrollRef.current
      let top = 0, start = 0, end = 0
      if (saved && saved.top != null && saved.anchor === viewAnchor()) {
        ({ top, start, end } = saved)
      } else if (last?.type === 'code') {
        const row = el.parentElement.querySelector('[data-testid="line-mirror"]')?.firstChild?.children[last.line]
        top = row?.offsetTop ? row.offsetTop - EDIT_PADDING_PX : last.line * LINE_HEIGHT_PX * editZoomRef.current
        start = end = lineStart(el.value, last.line)
      } else if (last?.type === 'md') {
        top = Math.max(0, Math.round(last.ratio * (el.scrollHeight - el.clientHeight)))
        // Approximate the first visible line; wrapped lines make it an estimate.
        start = end = lineStart(el.value, Math.floor(last.ratio * el.value.split('\n').length))
      }
      el.setSelectionRange(start, end)
      el.focus({ preventScroll: true })
      el.scrollTop = top
    })
  }, [showEditPane])

  useEffect(() => {
    if (!showPreviewPane) return
    requestAnimationFrame(() => {
      if (scrollContainerRef.current) restoreScrollTop(scrollContainerRef.current, editStateRef.current?.preview ?? 0)
    })
  }, [showPreviewPane])

  const handleEditPosition = useCallback((position) => {
    editStateRef.current = { ...editStateRef.current, ...position, anchor: viewAnchor() }
    report()
  }, [report])

  const changeMdTab = useCallback((next) => {
    const tab = typeof next === 'function' ? next(mdTabRef.current) : next
    mdTabRef.current = tab
    setMdTab(tab)
    report()
  }, [report])

  const handleMdScroll = useCallback((e) => {
    const el = e.currentTarget
    if (isEditing) {
      editStateRef.current = { ...editStateRef.current, preview: el.scrollTop }
    } else {
      const denom = el.scrollHeight - el.clientHeight
      const ratio = denom > 0 ? Math.max(0, Math.min(1, el.scrollTop / denom)) : 0
      lastViewScrollRef.current = { type: 'md', ratio, top: el.scrollTop }
    }
    report()
  }, [isEditing, report])

  const handleRowsRendered = useCallback(({ startIndex }) => {
    // Rows mounting on the way back must not replace the position being restored.
    if (pendingScrollRef.current) return
    lastViewScrollRef.current = { type: 'code', line: startIndex }
    report()
  }, [report])

  // Fetch diff when entering diff mode (or when file re-changes while already in diff).
  useEffect(() => {
    if (!diffMode || !selectedFile) return
    let cancelled = false
    setDiffError('')
    api.gitDiff(selectedFile.path)
      .then(d => { if (!cancelled) setDiffData(d) })
      .catch(err => { if (!cancelled) { setDiffError(String(err?.message ?? err)); setDiffData(null) } })
    return () => { cancelled = true }
  }, [diffMode, selectedFile, content])

  // Diff-only shortcuts stay inside FileViewer (no timing issue — viewer already focused)
  useEffect(() => {
    if (!isFocused || isEditing || !diffMode) return
    const handle = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return
      const k = resolveKey(e.key)
      if (e.shiftKey && k === 'd') { e.preventDefault(); setDiffSideBySide(p => !p) }
      else if (k === 'v' || k === 'd') { e.preventDefault(); onExitDiff() }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [isFocused, isEditing, diffMode, onExitDiff])
  // Enter/E/D shortcuts are handled in the global keydown handler (App level) to avoid focus-transition timing issues

  useEffect(() => {
    if (!isEditing || !isMd) return
    const handle = (e) => {
      if (matchShortcut(e, 'preview')) { e.preventDefault(); changeMdTab(p => p === 'edit' ? 'preview' : 'edit') }
    }
    window.addEventListener('keydown', handle)
    return () => window.removeEventListener('keydown', handle)
  }, [isEditing, isMd, changeMdTab])

  const toggleWrap = useCallback(() => setWrapEnabled(w => !w), [])
  const toggleSideBySide = useCallback(() => setDiffSideBySide(p => !p), [])
  const handleSearchQueryChange = useCallback((v) => { setSearchQuery(v); setCurrentMatchIdx(0) }, [setSearchQuery, setCurrentMatchIdx])

  const fileDirPath     = selectedFile?.path?.substring(0, selectedFile?.path?.lastIndexOf('/'))
  const unreadable      = !!selectedFile && readError != null
  const showDiff        = !!selectedFile && diffMode && !isEditing && !unreadable
  const isCodeView      = !!selectedFile && !isMd && !showEditPane && !showPreviewPane && !showDiff && !unreadable
  const canSearch       = !!selectedFile && !showEditPane && !showPreviewPane && !showDiff && !unreadable
  const isFlexLayout    = showEditPane || isCodeView || showDiff || unreadable
  const syntaxStyle     = isDark ? vscDarkPlus : oneLight

  // Large files skip syntax highlighting — prism's whole-content tokenization would block the UI.
  const skipHighlight = !isMd && !isEditing && content.length > HIGHLIGHT_SIZE_LIMIT
  const plainLines = useMemo(() => skipHighlight ? content.split('\n') : null, [skipHighlight, content])

  const codeRenderer = useCallback(({ rows, stylesheet, useInlineStyles }) => (
    <VirtualList
      listRef={listRef}
      rowCount={rows.length}
      rowHeight={LINE_HEIGHT_PX}
      rowProps={{ rows, stylesheet, useInlineStyles, searchMatchSet, currentMatchLine }}
      rowComponent={CodeRow}
      overscanCount={5}
      onRowsRendered={handleRowsRendered}
      style={{ overflowX: 'auto' }}
    />
  ), [searchMatchSet, currentMatchLine, handleRowsRendered])

  // The app focuses the viewer frame after a tab switch; while editing, pass
  // that on to the editor so typing carries on at the caret.
  const handleFocus = (e) => {
    onFocus?.(e)
    if (e.target === e.currentTarget && showEditPane) textareaRef.current?.focus({ preventScroll: true })
  }

  return (
    <div ref={innerRef} tabIndex={0} onFocus={handleFocus} style={{ display:'flex', flexDirection:'column', height:'100%', outline:'none', background:'var(--surface)' }}>
      <ViewerHeader
        selectedFile={selectedFile} langBadge={langBadge} skipHighlight={skipHighlight}
        isDirty={isDirty} isEditing={isEditing} isMd={isMd} mdTab={mdTab} onMdTabChange={changeMdTab}
        diffMode={diffMode} diffSideBySide={diffSideBySide} onToggleSideBySide={toggleSideBySide}
        gitDirty={gitDirty} onEnterDiff={onEnterDiff} onExitDiff={onExitDiff} unreadable={unreadable}
        onEnterEdit={onEnterEdit} onExitEdit={onExitEdit} onSave={onSave} readOnly={readOnly}
        copied={copied} onCopy={copyAll} onClose={onClose}
        onBack={onBack} onForward={onForward} canBack={canBack} canForward={canForward}
      />

      <ChangedOnDisk changed={externallyChanged} missing={missing} isDirty={isDirty} onReload={onReload} />

      {searchOpen && canSearch && (
        <ViewerSearchBar
          inputRef={searchInputRef} query={searchQuery} onQueryChange={handleSearchQueryChange}
          currentMatchIdx={currentMatchIdx} totalMatches={totalMatches}
          onNext={searchNext} onPrev={searchPrev} onClose={closeSearch}
        />
      )}

      {/* Content — code viewer & edit pane fill via flex; markdown flows in scroll container. */}
      <div ref={scrollContainerRef} data-scroll-container onScroll={isMd && !showDiff && !showEditPane ? handleMdScroll : undefined} style={{ flex:1, overflow: isFlexLayout ? 'hidden' : 'auto', padding: isFlexLayout ? '0' : isMd ? '24px 32px' : '0', display: isFlexLayout ? 'flex' : 'block', flexDirection:'column', minHeight:0 }}>
        {selectedFile && (
          unreadable ? <ReadError file={selectedFile} reason={readError} onRetry={onReload} />
          : loading && !content ? (
            <div style={{ flex:1, display:'flex', alignItems:'center', justifyContent:'center', color:'var(--muted)', fontSize:'11px', fontFamily:FONT_MONO, letterSpacing:'0.08em', textTransform:'uppercase' }}>loading…</div>
          ) : showDiff ? (
            diffError ? <div style={{ padding:'24px', color:'var(--error)', fontFamily:FONT_MONO, fontSize:'12px', whiteSpace:'pre-wrap' }}>Diff failed: {diffError}</div>
            : !diffData ? <div style={{ padding:'24px', color:'var(--muted)', fontSize:'12px' }}>Loading diff…</div>
            : <DiffView diff={diffData} sideBySide={diffSideBySide} />
          ) : showEditPane ? (
            <EditPane
              textareaRef={textareaRef} editContent={editContent} isMd={isMd} editZoom={editZoom}
              wrapEnabled={wrapEnabled} resetKey={selectedFile}
              onEditContentChange={onEditContentChange} onSave={onSave} onExitEdit={onExitEdit} onToggleWrap={toggleWrap} onPositionChange={handleEditPosition}
            />
          ) : showPreviewPane ? (
            <MarkdownView content={editContent} isDark={isDark} fileDirPath={fileDirPath} rootPath={rootPath} onLinkOpen={onLinkOpen} brokenHrefs={brokenHrefs} zoom={mdZoom} onTaskToggle={onEditContentChange} onActivateEdit={() => changeMdTab('edit')} />
          ) : isMd ? (
            <>
              <MarkdownView content={content} isDark={isDark} fileDirPath={fileDirPath} rootPath={rootPath} onLinkOpen={onLinkOpen} brokenHrefs={brokenHrefs}
                searchQuery={searchOpen ? searchQuery : ''} currentMatchIdx={currentMatchIdx} onMatchesFound={setMdMatchCount} zoom={mdZoom} onTaskToggle={onViewTaskToggle} onActivateEdit={onEnterEdit} />
              <BacklinksPanel path={selectedFile?.path} rootPath={rootPath} onLinkOpen={onLinkOpen} />
            </>
          ) : skipHighlight ? (
            <VirtualList
              listRef={listRef}
              rowCount={plainLines.length}
              rowHeight={LINE_HEIGHT_PX}
              rowProps={{ lines: plainLines, searchMatchSet, currentMatchLine }}
              rowComponent={PlainCodeRow}
              overscanCount={5}
              onRowsRendered={handleRowsRendered}
              style={{ overflowX: 'auto', flex: 1, minHeight: 0 }}
            />
          ) : (
            <SyntaxHighlighter
              language={ext || 'text'}
              style={syntaxStyle}
              wrapLines
              renderer={codeRenderer}
              PreTag="div"
              CodeTag="div"
              customStyle={{ margin:0, padding:0, background:'transparent', display:'flex', flexDirection:'column', flex:1, minHeight:0 }}
              codeTagProps={{ style: { display:'flex', flexDirection:'column', flex:1, minHeight:0 } }}
            >
              {content}
            </SyntaxHighlighter>
          )
        )}
      </div>
    </div>
  )
}

export default FileViewer
