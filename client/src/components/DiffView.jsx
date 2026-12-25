import { useMemo } from 'react'
import { List as VirtualList, useDynamicRowHeight } from 'react-window'
import { LINE_HEIGHT_PX, FONT_MONO, DIFF_ROW_STYLE, DIFF_GUTTER, DIFF_MARK_STYLE } from '../constants'

function flattenHunks(hunks) {
  const rows = []
  for (const h of hunks) {
    rows.push({ kind: 'header', text: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@` })
    for (const l of h.lines) rows.push({ kind: 'line', line: l })
  }
  return rows
}

function pairHunks(hunks) {
  const pairs = []
  for (const h of hunks) {
    pairs.push({ kind: 'header', text: `@@ -${h.oldStart},${h.oldLines} +${h.newStart},${h.newLines} @@` })
    let i = 0
    const lines = h.lines
    while (i < lines.length) {
      const l = lines[i]
      if (l.kind === 'context') {
        pairs.push({ kind: 'pair', left: l, right: l })
        i++
      } else if (l.kind === 'del') {
        const dels = []
        while (i < lines.length && lines[i].kind === 'del') { dels.push(lines[i]); i++ }
        const adds = []
        while (i < lines.length && lines[i].kind === 'add') { adds.push(lines[i]); i++ }
        const n = Math.max(dels.length, adds.length)
        for (let k = 0; k < n; k++) pairs.push({ kind: 'pair', left: dels[k] || null, right: adds[k] || null })
      } else if (l.kind === 'add') {
        pairs.push({ kind: 'pair', left: null, right: l })
        i++
      } else {
        i++
      }
    }
  }
  return pairs
}

// Wrapped rows fill the pane and grow with their text instead of scrolling sideways.
const WRAPPED_ROW = {
  width: '100%', minHeight: `${LINE_HEIGHT_PX}px`,
  whiteSpace: 'pre-wrap', wordBreak: 'keep-all', overflowWrap: 'anywhere',
}
const HALF = { flex: '1 1 0', minWidth: 0, display: 'flex' }
const WRAPPED_TEXT = { flex: '1 1 0', minWidth: 0, paddingRight: '8px' }

function DiffRowInline({ index, style, rows }) {
  const row = rows[index]
  if (row.kind === 'header') {
    return (
      <div style={{ ...style, ...DIFF_ROW_STYLE, background: 'var(--surface-2)', color: 'var(--muted)', padding: '0 12px' }}>
        {row.text}
      </div>
    )
  }
  const l = row.line
  let bg = 'transparent', mark = ' ', color = 'var(--text)'
  if (l.kind === 'add') { bg = 'color-mix(in srgb, var(--success) 12%, transparent)'; mark = '+'; color = 'var(--success)' }
  else if (l.kind === 'del') { bg = 'color-mix(in srgb, var(--error) 12%, transparent)'; mark = '−'; color = 'var(--error)' }
  return (
    <div style={{ ...style, ...DIFF_ROW_STYLE, ...WRAPPED_ROW, background: bg }}>
      <span style={DIFF_GUTTER}>{l.oldNum ?? ''}</span>
      <span style={DIFF_GUTTER}>{l.newNum ?? ''}</span>
      <span style={{ ...DIFF_MARK_STYLE, color }}>{mark}</span>
      <span style={{ ...WRAPPED_TEXT, color: 'var(--text)' }}>{l.content}</span>
    </div>
  )
}

function DiffRowSplit({ index, style, rows }) {
  const row = rows[index]
  if (row.kind === 'header') {
    return (
      <div style={{ ...style, ...DIFF_ROW_STYLE, width: '100%', background: 'var(--surface-2)', color: 'var(--muted)', padding: '0 12px' }}>
        {row.text}
      </div>
    )
  }
  const { left, right } = row
  const cell = (side) => {
    if (!side) return { bg: 'var(--surface-2)', num: '', content: '', mark: '', color: 'var(--text)' }
    if (side.kind === 'add') return { bg: 'color-mix(in srgb, var(--success) 12%, transparent)', num: side.newNum ?? '', content: side.content, mark: '+', color: 'var(--success)' }
    if (side.kind === 'del') return { bg: 'color-mix(in srgb, var(--error) 12%, transparent)', num: side.oldNum ?? '', content: side.content, mark: '−', color: 'var(--error)' }
    return { bg: 'transparent', num: (side.oldNum ?? side.newNum) ?? '', content: side.content, mark: '', color: 'var(--text)' }
  }
  const L = cell(left), R = cell(right)
  const half = (C, borderRight) => (
    <div style={{ ...HALF, background: C.bg, borderRight }}>
      <span style={DIFF_GUTTER}>{C.num}</span>
      {/* Decoration only: it must stay out of the text and out of a copy. */}
      {C.mark && <span aria-hidden="true" style={{ ...DIFF_MARK_STYLE, color: C.color, userSelect: 'none' }}>{C.mark}</span>}
      <span style={WRAPPED_TEXT}>{C.content}</span>
    </div>
  )
  return (
    <div style={{ ...style, ...DIFF_ROW_STYLE, ...WRAPPED_ROW }}>
      {half(L, '1px solid var(--border)')}
      {half(R)}
    </div>
  )
}

let diffCount = 0

// Both views wrap, so nothing hides past the right edge. Only the rows in view
// are drawn; their heights are measured as they appear.
export default function DiffView({ diff, sideBySide }) {
  const rows = useMemo(() => sideBySide ? pairHunks(diff.hunks) : flattenHunks(diff.hunks), [diff, sideBySide])
  // Measured heights belong to one set of rows.
  const generation = useMemo(() => ++diffCount, [rows])
  const measured = useDynamicRowHeight({ defaultRowHeight: LINE_HEIGHT_PX, key: generation })
  if (diff.isBinary) {
    return <div style={{ padding: '24px', color: 'var(--muted)', fontFamily: FONT_MONO, fontSize: '12px' }}>Binary file — diff not available.</div>
  }
  if (rows.length === 0) {
    return <div style={{ padding: '24px', color: 'var(--muted)', fontFamily: FONT_MONO, fontSize: '12px' }}>No changes against HEAD.</div>
  }
  const RowComp = sideBySide ? DiffRowSplit : DiffRowInline
  return (
    <VirtualList
      rowCount={rows.length}
      rowHeight={measured}
      rowProps={{ rows }}
      rowComponent={RowComp}
      overscanCount={10}
      style={{ flex: 1, overflowX: 'hidden' }}
    />
  )
}
