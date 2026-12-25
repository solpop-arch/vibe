import { FONT_UI } from '../constants'

// The line under the header while an editor holds text the disk has moved past.
// The status region stays mounted, so screen readers hear the line appear.
export default function ChangedOnDisk({ changed, missing, isDirty, onReload }) {
  return (
    <div role="status" style={{ flexShrink:0 }}>
      {changed && (
        <div style={{ display:'flex', alignItems:'center', gap:'12px', padding:'6px 16px', borderBottom:'1px solid var(--border)', background:'var(--surface-2)', fontSize:'12px', fontFamily:FONT_UI, color:'var(--text)' }}>
          <span style={{ color:'var(--warning)' }}>
            {missing
              ? 'This file was deleted or moved. Your edits are not saved.'
              : `This file changed on disk.${isDirty ? ' Your edits are not saved.' : ''}`}
          </span>
          {!missing && (
            <button onClick={onReload} style={{ background:'none', border:'1px solid var(--border)', color:'var(--text)', cursor:'pointer', fontSize:'11px', padding:'2px 8px', borderRadius:'4px', fontFamily:FONT_UI, flexShrink:0 }}>Load from disk</button>
          )}
        </div>
      )}
    </div>
  )
}
