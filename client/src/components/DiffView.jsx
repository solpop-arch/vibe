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

function DiffRowInline({ index, style, rows, wrap }) {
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
    <div style={{ ...style, ...DIFF_ROW_STYLE, ...(wrap && WRAPPED_ROW), background: bg }}>
      <span style={DIFF_GUTTER}>{l.oldNum ?? ''}</span>
      <span style={DIFF_GUTTER}>{l.newNum ?? ''}</span>
      <span style={{ ...DIFF_MARK_STYLE, color }}>{mark}</span>
      <span style={{ ...(wrap ? WRAPPED_TEXT : { flex: '0 0 auto' }), color: 'var(--text)' }}>{l.content}</span>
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
    if (!side) return { bg: 'var(--surface-2)', num: '', content: '' }
    if (side.kind === 'add') return { bg: 'color-mix(in srgb, var(--success) 12%, transparent)', num: side.newNum ?? '', content: side.content }
    if (side.kind === 'del') return { bg: 'color-mix(in srgb, var(--error) 12%, transparent)', num: side.oldNum ?? '', content: side.content }
    return { bg: 'transparent', num: (side.oldNum ?? side.newNum) ?? '', content: side.content }
  }
  const L = cell(left), R = cell(right)
  return (
    <div style={{ ...style, ...DIFF_ROW_STYLE, ...WRAPPED_ROW }}>
      <div style={{ ...HALF, background: L.bg, borderRight: '1px solid var(--border)' }}>
        <span style={DIFF_GUTTER}>{L.num}</span>
        <span style={WRAPPED_TEXT}>{L.content}</span>
      </div>
      <div style={{ ...HALF, background: R.bg }}>
        <span style={DIFF_GUTTER}>{R.num}</span>
        <span style={WRAPPED_TEXT}>{R.content}</span>
      </div>
    </div>
  )
}

let diffCount = 0

// Split view always wraps so both halves stay in sight; `wrapInline` (documents)
// wraps the inline view too. Code keeps one line per row there.
export default function DiffView({ diff, sideBySide, wrapInline }) {
  const rows = useMemo(() => sideBySide ? pairHunks(diff.hunks) : flattenHunks(diff.hunks), [diff, sideBySide])
  const wrap = sideBySide || !!wrapInline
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
      rowHeight={wrap ? measured : LINE_HEIGHT_PX}
      rowProps={{ rows, wrap }}
      rowComponent={RowComp}
      overscanCount={10}
      style={{ flex: 1, overflowX: wrap ? 'hidden' : 'auto' }}
    />
  )
}
