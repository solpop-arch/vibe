// The bottom line: information only, nothing to click.
import { SHORTCUTS, STATUS_KEYS } from '../shortcuts'
import { nfc } from '../search'
import { FONT_UI, FONT_MONO } from '../constants'

const Key = ({ combo }) => (
  <kbd style={{ fontFamily:FONT_MONO, fontSize:'11px', fontWeight:500, color:'var(--text)', marginRight:'3px' }}>{combo}</kbd>
)

export default function StatusBar({ context, path, lineCount, state, branch }) {
  const lines = lineCount != null ? `${lineCount} ${lineCount === 1 ? 'line' : 'lines'}` : null
  return (
    <div style={{ height:'24px', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'space-between', gap:'24px', padding:'0 16px', borderTop:'1px solid var(--border)', background:'var(--bg)', fontSize:'11px', fontFamily:FONT_UI, color:'var(--muted)', whiteSpace:'nowrap', userSelect:'none', WebkitUserSelect:'none' }}>
      <div style={{ display:'flex', gap:'14px', flexShrink:0 }}>
        {(STATUS_KEYS[context] ?? []).map(id => (
          <span key={id}><Key combo={SHORTCUTS[id].combo} />{SHORTCUTS[id].short}</span>
        ))}
      </div>
      <div style={{ display:'flex', minWidth:0, fontFamily:FONT_MONO }}>
        {branch && <span style={{ flexShrink:0 }}>⎇ {branch}</span>}
        {branch && path && <span aria-hidden="true" style={{ flexShrink:0, whiteSpace:'pre' }}>{' · '}</span>}
        {path && (
          // In an rtl box the overflow is cut on the left, so the file name stays.
          // <bdi> keeps the characters in reading order.
          <span title={path} style={{ flexShrink:1, minWidth:0, overflow:'hidden', textOverflow:'ellipsis', direction:'rtl', textAlign:'left' }}>
            <bdi>{nfc(path)}</bdi>
          </span>
        )}
        {(branch || path) && lines && <span aria-hidden="true" style={{ flexShrink:0, whiteSpace:'pre' }}>{' · '}</span>}
        {lines && <span style={{ flexShrink:0 }}>{lines}</span>}
        {state && <span role="status" style={{ flexShrink:0, marginLeft:'8px', color:'var(--accent)' }}>{state}</span>}
      </div>
    </div>
  )
}
