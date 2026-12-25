import { useRef, useEffect, useLayoutEffect, useCallback } from 'react'
import { resolveKey, EDIT_FONT_PX, LINE_HEIGHT_PX, EDIT_PADDING_PX, LINE_NUM_WIDTH, FONT_MONO } from '../constants'
import { matchShortcut } from '../shortcuts'
import { handleOutlineKey, continueList } from '../outline'

const GUTTER = `calc(${LINE_NUM_WIDTH} + 13px)`  // digits, their 12px gap, the rule
const BOTTOM_ROOM = 40  // lets the mirror scroll as far as a textarea with a scrollbar

// Make `root` hold one box per line, touching only the lines that changed.
function syncLines(root, prev, next) {
  let head = 0
  while (head < prev.length && head < next.length && prev[head] === next[head]) head++
  let tail = 0
  while (tail < prev.length - head && tail < next.length - head && prev[prev.length - 1 - tail] === next[next.length - 1 - tail]) tail++
  const oldCount = prev.length - head - tail
  const newCount = next.length - head - tail
  const reused = Math.min(oldCount, newCount)
  // A zero-width space gives an empty line its height.
  for (let i = 0; i < reused; i++) root.children[head + i].textContent = next[head + i] || '\u200b'
  for (let i = reused; i < oldCount; i++) root.children[head + reused].remove()
  if (newCount > reused) {
    const added = document.createDocumentFragment()
    for (let i = reused; i < newCount; i++) {
      const line = document.createElement('div')
      line.className = 'edit-line'
      line.textContent = next[head + i] || '\u200b'
      added.appendChild(line)
    }
    root.insertBefore(added, root.children[head + reused] ?? null)
  }
}

const isHighSurrogate = (c) => c >= 0xD800 && c <= 0xDBFF
const isLowSurrogate = (c) => c >= 0xDC00 && c <= 0xDFFF

// True when index `i` falls in the middle of a UTF-16 surrogate pair or `\r\n`.
function splitsPair(str, i) {
  if (i <= 0 || i >= str.length) return false
  const before = str.charCodeAt(i - 1)
  const after = str.charCodeAt(i)
  return (isHighSurrogate(before) && isLowSurrogate(after))
    || (before === 0x0D && after === 0x0A)
}

// Minimal [start, end) slice in `prev` to replace with `text` to reach `next`,
// never splitting a surrogate pair or `\r\n`.
function diffRange(prev, next) {
  let start = 0
  const minLen = Math.min(prev.length, next.length)
  while (start < minLen && prev.charCodeAt(start) === next.charCodeAt(start)) start++
  if (splitsPair(prev, start) || splitsPair(next, start)) start--

  let prevEnd = prev.length
  let nextEnd = next.length
  while (prevEnd > start && nextEnd > start
    && prev.charCodeAt(prevEnd - 1) === next.charCodeAt(nextEnd - 1)) {
    prevEnd--
    nextEnd--
  }
  if (splitsPair(prev, prevEnd) || splitsPair(next, nextEnd)) {
    prevEnd++
    nextEnd++
  }

  return { start, end: prevEnd, text: next.slice(start, nextEnd) }
}

// Line-numbered textarea. Behind it, a mirror lays out the same text with the same
// wrapping, so each number sits beside the line it counts. The parent owns `textareaRef` (it restores scroll and focus
// when entering edit mode) and the wrap flag (survives leaving and re-entering edit).
const EditPane = ({
  textareaRef, editContent, isMd, editZoom, wrapEnabled, resetKey,
  onEditContentChange, onSave, onExitEdit, onToggleWrap, onPositionChange,
}) => {
  const mirrorRef = useRef(null)
  const linesRef = useRef(null)
  const prevLinesRef = useRef([])
  const widthRef = useRef(0)

  const syncMirror = useCallback(() => {
    const ta = textareaRef.current
    if (!ta || !mirrorRef.current) return
    // The mirror wraps at the textarea's width, which its scrollbar narrows.
    if (ta.clientWidth !== widthRef.current) {
      widthRef.current = ta.clientWidth
      linesRef.current.style.width = ta.clientWidth ? `calc(${GUTTER} + ${ta.clientWidth}px)` : ''
    }
    mirrorRef.current.scrollTop = ta.scrollTop
  }, [textareaRef])

  const reportPosition = useCallback((ta) => {
    onPositionChange?.({ top: ta.scrollTop, start: ta.selectionStart, end: ta.selectionEnd })
  }, [onPositionChange])

  const handleTextareaScroll = useCallback((e) => {
    syncMirror()
    reportPosition(e.currentTarget)
  }, [syncMirror, reportPosition])

  // Replace only the changed slice through execCommand so the textarea keeps
  // its native undo stack; fall back to a controlled replacement otherwise.
  const applyEdit = useCallback((ta, nextContent, selStart, selEnd) => {
    const prev = ta.value
    const canExec = prev === editContent && !nextContent.includes('\r')
      && typeof document.execCommand === 'function'
    if (canExec) {
      const { start, end, text } = diffRange(prev, nextContent)
      if (start === end && text === '') {
        ta.setSelectionRange(selStart, selEnd)
        reportPosition(ta)
        return
      }
      const origStart = ta.selectionStart
      const origEnd = ta.selectionEnd
      ta.setSelectionRange(start, end)
      const ok = text
        ? document.execCommand('insertText', false, text)
        : document.execCommand('delete')
      if (ok && ta.value === nextContent) {
        ta.setSelectionRange(selStart, selEnd)
        reportPosition(ta)
        return
      }
      ta.setSelectionRange(origStart, origEnd)
    }
    onEditContentChange(nextContent)
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = selStart
        textareaRef.current.selectionEnd = selEnd
      }
    })
  }, [editContent, onEditContentChange, reportPosition, textareaRef])

  const handleTextareaKeyDown = useCallback((e) => {
    // Design Ref: §4 — markdown files get outliner keymaps (Tab/Shift+Tab/Cmd+Arrow).
    // The combo is fully owned (always preventDefault) so a no-op never falls through
    // to the plain insert-spaces path below.
    if (isMd) {
      const isOutlineCombo = e.key === 'Tab'
        || ((e.metaKey || e.ctrlKey) && (e.key === 'ArrowUp' || e.key === 'ArrowDown'))
      if (isOutlineCombo) {
        e.preventDefault()
        const ta = e.target
        const res = handleOutlineKey(editContent, ta.selectionStart, ta.selectionEnd, e)
        if (res) applyEdit(ta, res.content, res.selStart, res.selEnd)
        return
      }
      // Enter continues a list item onto the next line. Skip during IME
      // composition so a Korean Enter that commits Hangul is left alone.
      if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey
          && !e.nativeEvent?.isComposing && e.keyCode !== 229) {
        const ta = e.target
        const res = continueList(editContent, ta.selectionStart, ta.selectionEnd)
        if (res) {
          e.preventDefault()
          applyEdit(ta, res.content, res.selStart, res.selEnd)
          return
        }
      }
    }
    if (e.key === 'Tab') {
      e.preventDefault()
      const ta = e.target
      const s = ta.selectionStart, end = ta.selectionEnd
      applyEdit(ta, editContent.slice(0, s) + '  ' + editContent.slice(end), s + 2, s + 2)
    } else if ((e.metaKey || e.ctrlKey) && resolveKey(e.key) === 's') { e.preventDefault(); onSave() }
    else if (matchShortcut(e, 'wrap')) { e.preventDefault(); onToggleWrap() }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); onExitEdit() }
  }, [isMd, editContent, applyEdit, onSave, onExitEdit, onToggleWrap])

  const editFontPx = EDIT_FONT_PX * editZoom
  const editLinePx = LINE_HEIGHT_PX * editZoom

  useLayoutEffect(() => {
    const lines = editContent.split(/\r\n|\r|\n/)  // the textarea normalizes line endings
    syncLines(linesRef.current, prevLinesRef.current, lines)
    prevLinesRef.current = lines
    syncMirror()
  }, [editContent, wrapEnabled, editZoom, syncMirror])

  useEffect(() => {
    if (typeof ResizeObserver === 'undefined' || !textareaRef.current) return
    const observer = new ResizeObserver(syncMirror)
    observer.observe(textareaRef.current)
    return () => observer.disconnect()
  }, [syncMirror, textareaRef])

  useEffect(() => {
    if (mirrorRef.current) mirrorRef.current.scrollTop = 0
  }, [resetKey])

  // Shared by the textarea and the mirror: any difference would shift the wrapping.
  // No letter-spacing here: it turns off WebKit's fast text layout, which made
  // typing in a 5,000-line file several times slower.
  const wrapping = wrapEnabled
    ? { whiteSpace:'pre-wrap', wordBreak:'keep-all', overflowWrap:'break-word' }
    : { whiteSpace:'pre', wordBreak:'normal', overflowWrap:'normal' }

  return (
    <div style={{ position:'relative', flex:1, overflow:'hidden', minHeight:0, fontFamily:FONT_MONO, fontSize:`${editFontPx}px`, lineHeight:`${editLinePx}px`, background:'var(--surface)' }}>
      <div ref={mirrorRef} aria-hidden="true" data-testid="line-mirror" style={{ position:'absolute', inset:0, overflow:'hidden', userSelect:'none' }}>
        <div ref={linesRef} style={{ counterReset:'edit-line', padding:`${EDIT_PADDING_PX}px 0 ${EDIT_PADDING_PX + BOTTOM_ROOM}px`, ...wrapping }} />
      </div>
      <div style={{ position:'absolute', top:0, bottom:0, left:`calc(${LINE_NUM_WIDTH} + 12px)`, width:'1px', background:'var(--border)' }} />
      <textarea ref={textareaRef} value={editContent}
        onChange={e => { onEditContentChange(e.target.value); reportPosition(e.target) }}
        onSelect={e => reportPosition(e.currentTarget)}
        onKeyDown={handleTextareaKeyDown}
        onScroll={handleTextareaScroll}
        spellCheck={false}
        wrap={wrapEnabled ? 'soft' : 'off'}
        style={{ position:'absolute', top:0, left:GUTTER, width:`calc(100% - ${GUTTER})`, height:'100%', background:'transparent', color:'var(--text)', border:'none', outline:'none', resize:'none', margin:0, padding:`${EDIT_PADDING_PX}px`, fontFamily:FONT_MONO, fontSize:`${editFontPx}px`, lineHeight:`${editLinePx}px`, ...wrapping }} />
    </div>
  )
}

export default EditPane
