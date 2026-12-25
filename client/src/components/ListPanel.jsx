import { useState, useEffect, useLayoutEffect, useMemo, useRef, useId } from 'react'
import { rankItems, nfc } from '../search'
import { FONT_UI, FONT_MONO } from '../constants'

export const ROW_HEIGHT = 32
const OVERSCAN = 5
const FALLBACK_HEIGHT = 520  // before the first layout

const Marked = ({ text, hits }) => {
  if (!hits?.size) return text
  return Array.from(text).map((c, i) => hits.has(i)
    ? <mark key={i} style={{ background:'none', color:'var(--accent)', fontWeight:600 }}>{c}</mark>
    : c)
}

const SMALL = { fontSize:'11px', color:'var(--muted)' }
const PLAIN = { background:'none', border:'none', cursor:'pointer', fontFamily:FONT_UI }

// A search box over a list: type, ↑↓, Enter. Shared by the project switcher, the
// file finder and the first screen.
//
// items: {id, name, path?, detail?, hint?, mark?, current?, missing?}
// `name` and `path` are searched. Only the rows in view are drawn.
export default function ListPanel({
  label, placeholder, items, initialId, onSelect, onClose, onRemove, onReorder,
  footer, notice, emptyText = 'No matches', status, autoFocus = true, style,
}) {
  const id = useId()
  const [query, setQuery] = useState('')
  const [picked, setPicked] = useState(initialId)
  const [scrollTop, setScrollTop] = useState(0)
  const [drag, setDrag] = useState(null)  // {from, slot} while a row is dragged
  const rootRef = useRef(null)
  const inputRef = useRef(null)
  const listRef = useRef(null)
  const draggedRef = useRef(false)
  const dragCleanupRef = useRef(null)
  const [openedFrom] = useState(() => document.activeElement)

  const results = useMemo(() => rankItems(items, query), [items, query])
  const found = results.findIndex(r => r.item.id === picked)
  const index = found < 0 ? 0 : found
  const selected = results[index]?.item

  // Focus goes to the box, and back to where it was when the panel goes away
  // (unless the user has already put it somewhere else).
  useLayoutEffect(() => {
    if (autoFocus) inputRef.current?.focus()
    const root = rootRef.current
    return () => {
      const now = document.activeElement
      if (autoFocus && (!now || now === document.body || root.contains(now)) && openedFrom?.isConnected) openedFrom.focus()
    }
  }, [])

  useEffect(() => () => dragCleanupRef.current?.(), [])

  useEffect(() => {
    if (!onClose) return
    const onDown = (e) => {
      if (!rootRef.current.contains(e.target) && !e.target.closest?.('[data-list-trigger]')) onClose()
    }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [onClose])

  // Keep the selected row in sight.
  useLayoutEffect(() => {
    const el = listRef.current
    if (!el) return
    const height = el.clientHeight || FALLBACK_HEIGHT
    const top = index * ROW_HEIGHT
    if (top < el.scrollTop) el.scrollTop = top
    else if (top + ROW_HEIGHT > el.scrollTop + height - 8) el.scrollTop = top + ROW_HEIGHT - height + 8
    setScrollTop(el.scrollTop)
  }, [index, results])

  const move = (delta) => {
    if (results.length) setPicked(results[(index + delta + results.length) % results.length].item.id)
  }

  const remove = (item) => {
    const at = results.findIndex(r => r.item.id === item.id)
    const next = results[at + 1] ?? results[at - 1]
    setPicked(next?.item.id)
    inputRef.current?.focus()
    onRemove(item)
  }

  // Keys pressed here stay here: the app listens on window for arrows, Enter,
  // Esc and letters. Command combinations the panel does not use pass through.
  const onKeyDown = (e) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229) { e.stopPropagation(); return }
    const mod = e.metaKey || e.ctrlKey
    if (mod) {
      if (e.key === 'Backspace') {
        e.stopPropagation()
        if (query) { setQuery(''); setPicked(undefined) }
        else if (onRemove && selected) { e.preventDefault(); remove(selected) }
      } else if (e.key.toLowerCase() === 'z' && notice && !query) {
        e.preventDefault(); e.stopPropagation(); notice.onAction()
      }
      return
    }
    e.stopPropagation()
    if (e.key === 'Escape') { e.preventDefault(); onClose?.() }
    else if (e.key === 'ArrowDown') { e.preventDefault(); move(1) }
    else if (e.key === 'ArrowUp') { e.preventDefault(); move(-1) }
    else if (e.key === 'Enter' && e.target.tagName !== 'BUTTON') { e.preventDefault(); if (selected) onSelect(selected) }
  }

  const startDrag = (e, from) => {
    draggedRef.current = false
    if (!onReorder || query || e.button !== 0 || e.target.closest('button')) return
    const startY = e.clientY
    let slot = from, moved = false
    const onMove = (ev) => {
      if (!moved && Math.abs(ev.clientY - startY) < 5) return
      moved = draggedRef.current = true
      const list = listRef.current
      const y = ev.clientY - list.getBoundingClientRect().top + list.scrollTop - 4
      slot = Math.max(0, Math.min(results.length, Math.round(y / ROW_HEIGHT)))
      setDrag({ from, slot })
    }
    const stop = () => {
      window.removeEventListener('pointermove', onMove)
      window.removeEventListener('pointerup', onUp)
      dragCleanupRef.current = null
    }
    const onUp = () => {
      stop()
      setDrag(null)
      if (moved) onReorder(from, slot)
    }
    window.addEventListener('pointermove', onMove)
    window.addEventListener('pointerup', onUp)
    dragCleanupRef.current = stop
  }

  const height = listRef.current?.clientHeight || FALLBACK_HEIGHT
  const first = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - OVERSCAN)
  const last = Math.min(results.length, first + Math.ceil(height / ROW_HEIGHT) + OVERSCAN * 2)
  const optionId = (i) => `${id}-option-${i}`

  return (
    <div ref={rootRef} role="dialog" aria-label={label} onKeyDown={onKeyDown}
      onBlur={e => { if (onClose && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget) && !e.relatedTarget.closest?.('[data-list-trigger]')) onClose() }}
      style={{ display:'flex', flexDirection:'column', overflow:'hidden', background:'var(--surface)', border:'1px solid var(--border)', borderRadius:'10px', boxShadow:'0 12px 32px var(--shadow)', fontFamily:FONT_UI, zIndex:200, ...style }}>
      <input ref={inputRef} value={query} placeholder={placeholder} aria-label={placeholder}
        role="combobox" aria-expanded="true" aria-autocomplete="list" aria-controls={`${id}-list`}
        aria-activedescendant={selected ? optionId(index) : undefined}
        spellCheck={false} autoComplete="off"
        onChange={e => { setQuery(e.target.value); setPicked(undefined) }}
        style={{ height:'40px', flexShrink:0, border:'none', borderBottom:'1px solid var(--border)', outline:'none', background:'transparent', color:'var(--text)', padding:'0 14px', fontSize:'13.5px', fontFamily:FONT_UI }} />

      <div ref={listRef} onScroll={e => setScrollTop(e.currentTarget.scrollTop)}
        style={{ overflowY:'auto', minHeight:0, flex:'0 1 auto', padding:'4px' }}>
        <div id={`${id}-list`} role="listbox" aria-label={label} style={{ position:'relative', height:`${results.length * ROW_HEIGHT}px` }}>
          {results.slice(first, last).map(({ item, hits }, k) => {
            const i = first + k
            const on = i === index
            return (
              <div key={item.id} role="presentation"
                onPointerDown={e => startDrag(e, i)}
                onMouseMove={() => { if (!on && !drag) setPicked(item.id) }}
                // Keep the focus in the box: a click must not lose the query.
                onMouseDown={e => e.preventDefault()}
                style={{ position:'absolute', top:`${i * ROW_HEIGHT}px`, left:0, right:0, height:`${ROW_HEIGHT}px`, display:'flex', alignItems:'center', gap:'4px', borderRadius:'6px', background: on ? 'var(--accent-sub)' : 'transparent', opacity: drag?.from === i ? 0.4 : 1, userSelect:'none', WebkitUserSelect:'none' }}>
                <div id={optionId(i)} role="option" aria-selected={on} aria-current={item.current || undefined}
                  aria-setsize={results.length} aria-posinset={i + 1} title={item.path}
                  onClick={() => { if (!draggedRef.current) onSelect(item) }}
                  style={{ flex:1, minWidth:0, height:'100%', display:'flex', alignItems:'center', gap:'8px', paddingLeft:'10px', cursor:'pointer', whiteSpace:'nowrap' }}>
                  {item.mark}
                  <span style={{ flex:'0 1 auto', minWidth:0, maxWidth: item.detail || item.missing ? '70%' : '100%', overflow:'hidden', textOverflow:'ellipsis', fontSize:'13.5px', color: item.current ? 'var(--accent)' : item.missing ? 'var(--muted)' : 'var(--text)', fontWeight: item.current ? 600 : 400 }}>
                    <Marked text={nfc(item.name)} hits={hits} />
                  </span>
                  {item.missing
                    ? <span style={{ ...SMALL, color:'var(--error)' }}>Folder not found</span>
                    : item.detail && <span style={{ ...SMALL, flex:'1 1 0', minWidth:0, overflow:'hidden', textOverflow:'ellipsis' }}>{nfc(item.detail)}</span>}
                </div>
                {onRemove && (on || item.missing) && (
                  <button tabIndex={-1} aria-label={`Remove ${nfc(item.name)} from the list`} title="Remove from the list (⌘⌫)"
                    onClick={() => remove(item)}
                    style={{ ...PLAIN, width:'24px', height:'24px', flexShrink:0, borderRadius:'4px', color:'var(--muted)', fontSize:'14px' }}>×</button>
                )}
                <span aria-hidden="true" style={{ ...SMALL, fontFamily:FONT_MONO, flexShrink:0, minWidth:'24px', textAlign:'right', paddingRight:'6px' }}>{item.hint}</span>
              </div>
            )
          })}
          {drag && <div aria-hidden="true" style={{ position:'absolute', left:'4px', right:'4px', top:`${drag.slot * ROW_HEIGHT - 1}px`, height:'2px', background:'var(--accent)' }} />}
        </div>
        {results.length === 0 && <div style={{ ...SMALL, padding:'8px 10px', fontSize:'12px' }}>{emptyText}</div>}
      </div>

      {status && <div style={{ ...SMALL, padding:'4px 14px 6px', flexShrink:0 }}>{status}</div>}
      {notice && (
        <div role="status" style={{ display:'flex', alignItems:'center', justifyContent:'space-between', gap:'8px', height:'32px', flexShrink:0, padding:'0 8px 0 14px', borderTop:'1px solid var(--border)', fontSize:'12px', color:'var(--muted)' }}>
          <span style={{ overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{notice.text}</span>
          <button onClick={() => { notice.onAction(); inputRef.current?.focus() }} style={{ ...PLAIN, color:'var(--accent)', fontSize:'12px', minWidth:'48px', height:'24px' }}>{notice.actionLabel}</button>
        </div>
      )}
      {footer && (
        <button onClick={footer.onClick}
          style={{ ...PLAIN, display:'flex', alignItems:'center', justifyContent:'space-between', height:'36px', flexShrink:0, padding:'0 14px', borderTop:'1px solid var(--border)', color:'var(--text)', fontSize:'12.5px' }}>
          <span>{footer.label}</span>
          <span style={{ ...SMALL, fontFamily:FONT_MONO }}>{footer.hint}</span>
        </button>
      )}
    </div>
  )
}
