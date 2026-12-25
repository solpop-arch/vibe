import { FONT_UI } from '../constants'

const BASE = { cursor:'pointer', padding:'6px 16px', borderRadius:'4px', fontSize:'13px', fontFamily:FONT_UI }
export const PRIMARY_BUTTON = { ...BASE, background:'var(--accent-sub)', border:'1px solid var(--accent)', color:'var(--accent)' }
export const PLAIN_BUTTON = { ...BASE, background:'transparent', border:'1px solid var(--border)', color:'var(--muted)' }

const Modal = ({ boxRef, role, message, children }) => (
  <div style={{ position:'fixed', inset:0, background:'rgba(26,22,18,0.45)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
    <div ref={boxRef} role={role} aria-modal="true" tabIndex={-1} style={{ outline:'none', background:'var(--surface)', border:'1px solid var(--border)', borderRadius:'8px', padding:'24px 32px', textAlign:'center', minWidth:'280px', maxWidth:'70%', boxShadow:'0 8px 32px rgba(26,22,18,0.12)' }}>
      <p style={{ marginBottom:'20px', color:'var(--text)', fontSize:'14px', wordBreak:'break-word' }}>{message}</p>
      <div style={{ display:'flex', gap:'8px', justifyContent:'center' }}>{children}</div>
    </div>
  </div>
)

export default Modal
