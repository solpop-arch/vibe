import { useId } from 'react'
import { FONT_UI } from '../constants'

const BASE = { cursor:'pointer', padding:'6px 16px', borderRadius:'4px', fontSize:'13px', fontFamily:FONT_UI }
export const PRIMARY_BUTTON = { ...BASE, background:'var(--accent-sub)', border:'1px solid var(--accent)', color:'var(--accent)' }
export const PLAIN_BUTTON = { ...BASE, background:'transparent', border:'1px solid var(--border)', color:'var(--muted)' }

// Tab and ⇧Tab go round the buttons of `box`, wherever the focus was.
export function cycleFocus(box, back) {
  const buttons = [...box.querySelectorAll('button')]
  if (!buttons.length) return
  const at = buttons.indexOf(document.activeElement)
  const next = at < 0 ? (back ? buttons.length - 1 : 0) : (at + (back ? -1 : 1) + buttons.length) % buttons.length
  buttons[next].focus()
}

const Modal = ({ boxRef, role, message, detail, children }) => {
  const labelId = useId()
  return (
    <div style={{ position:'fixed', inset:0, background:'var(--scrim)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
      <div ref={boxRef} role={role} aria-modal="true" aria-labelledby={labelId} tabIndex={-1} style={{ outline:'none', background:'var(--surface)', border:'1px solid var(--border)', borderRadius:'8px', padding:'24px 32px', textAlign:'center', minWidth:'280px', maxWidth:'70%', boxShadow:'0 8px 32px var(--shadow)' }}>
        <p id={labelId} style={{ marginBottom: detail ? '8px' : '20px', color:'var(--text)', fontSize:'14px', wordBreak:'break-word' }}>{message}</p>
        {detail}
        <div style={{ display:'flex', gap:'8px', justifyContent:'center' }}>{children}</div>
      </div>
    </div>
  )
}

export default Modal
