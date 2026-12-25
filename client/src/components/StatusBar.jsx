// The bottom line: information only, nothing to click.
import { SHORTCUTS, STATUS_KEYS } from '../shortcuts'
import { nfc } from '../search'
import { FONT_UI, FONT_MONO } from '../constants'

const Key = ({ combo }) => (
  <kbd style={{ fontFamily:FONT_MONO, fontSize:'11px', fontWeight:500, color:'var(--text)', marginRight:'3px' }}>{combo}</kbd>
)

export default function StatusBar({ context, path, lineCount, state, branch }) {
  const info = [branch && `⎇ ${branch}`, path && nfc(path), lineCount != null && `${lineCount} ${lineCount === 1 ? 'line' : 'lines'}`].filter(Boolean)
  return (
    <div style={{ height:'24px', flexShrink:0, display:'flex', alignItems:'center', justifyContent:'space-between', gap:'24px', padding:'0 16px', borderTop:'1px solid var(--border)', background:'var(--bg)', fontSize:'11px', fontFamily:FONT_UI, color:'var(--muted)', whiteSpace:'nowrap', userSelect:'none', WebkitUserSelect:'none' }}>
      <div style={{ display:'flex', gap:'14px', flexShrink:0 }}>
        {(STATUS_KEYS[context] ?? []).filter(id => !SHORTCUTS[id]?.pending).map(id => (
          <span key={id}><Key combo={SHORTCUTS[id].combo} />{SHORTCUTS[id].short}</span>
        ))}
      </div>
      <div style={{ display:'flex', gap:'8px', minWidth:0, fontFamily:FONT_MONO }}>
        {info.length > 0 && <span title={path} style={{ overflow:'hidden', textOverflow:'ellipsis', minWidth:0 }}>{info.join(' · ')}</span>}
        {state && <span role="status" style={{ flexShrink:0, color:'var(--accent)' }}>{state}</span>}
      </div>
    </div>
  )
}
