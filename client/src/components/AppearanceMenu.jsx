import { useState, useEffect, useRef } from 'react'
import { PALETTES } from '../palettes'
import { FONT_UI } from '../constants'

const THEMES = [{ id: 'light', label: 'Light' }, { id: 'dark', label: 'Dark' }]
const HEADING = { padding:'4px 12px 2px', fontSize:'10px', textTransform:'uppercase', letterSpacing:'0.08em', color:'var(--muted)' }

// One button for brightness and color. Self-contained: it can be placed anywhere;
// the menu opens above the button unless `placement` is "below".
export default function AppearanceMenu({ theme, palette, onTheme, onPalette, placement = 'above' }) {
  const [open, setOpen] = useState(false)
  const buttonRef = useRef(null)
  const menuRef = useRef(null)

  const close = (refocus) => { setOpen(false); if (refocus) buttonRef.current?.focus() }

  useEffect(() => {
    if (!open) return
    const items = () => [...menuRef.current.querySelectorAll('[role="menuitemradio"]')]
    items().find(el => el.getAttribute('aria-checked') === 'true')?.focus()
    // Capture phase: while the menu is open the app's own shortcuts (Esc closes
    // the file, D deletes in the explorer) must not hear these keys.
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey) return
      if (e.key === 'Tab') return close(false)
      e.stopPropagation()
      const list = items()
      const at = list.indexOf(document.activeElement)
      const move = { ArrowDown: at + 1, ArrowUp: at < 0 ? -1 : at - 1, Home: 0, End: -1 }[e.key]
      if (move !== undefined) { e.preventDefault(); list.at(move % list.length)?.focus() }
      else if (e.key === 'Escape') { e.preventDefault(); close(true) }
      else if (at < 0 || (e.key !== 'Enter' && e.key !== ' ')) e.preventDefault()
    }
    const onDown = (e) => {
      if (!menuRef.current.contains(e.target) && !buttonRef.current.contains(e.target)) close(false)
    }
    document.addEventListener('keydown', onKey, true)
    document.addEventListener('mousedown', onDown)
    return () => {
      document.removeEventListener('keydown', onKey, true)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])

  const group = (name, options, current, pick) => (
    <div role="group" aria-label={name}>
      <div aria-hidden="true" style={HEADING}>{name}</div>
      {options.map(o => {
        const checked = o.id === current
        return (
          <button key={o.id} role="menuitemradio" aria-checked={checked} tabIndex={-1}
            // Keep focus in the menu: WebKit drops it on a mouse press otherwise.
            onMouseDown={e => e.preventDefault()}
            onClick={e => { e.currentTarget.focus(); pick(o.id) }}
            style={{ display:'flex', width:'100%', justifyContent:'space-between', gap:'16px', padding:'4px 12px', border:'none', cursor:'pointer', textAlign:'left', fontSize:'12px', fontFamily:FONT_UI, background: checked ? 'var(--accent-sub)' : 'transparent', color: checked ? 'var(--accent)' : 'var(--text)' }}>
            <span>{o.label}</span>
            <span aria-hidden="true">{checked ? '✓' : ''}</span>
          </button>
        )
      })}
    </div>
  )

  return (
    <div style={{ position:'relative', display:'flex' }}>
      <button ref={buttonRef} aria-label="Appearance" aria-haspopup="menu" aria-expanded={open}
        title="Appearance (⌘⇧L switches Light/Dark)"
        onClick={() => setOpen(o => !o)}
        // The explorer and viewer listen on window for Enter and Space.
        onKeyDown={e => { if (e.key === 'Enter' || e.key === ' ') e.stopPropagation() }}
        onMouseEnter={e => { e.currentTarget.style.background='var(--surface)'; e.currentTarget.style.color='var(--text)' }}
        onMouseLeave={e => { e.currentTarget.style.background='none'; e.currentTarget.style.color='var(--muted)' }}
        style={{ background:'none', border:'1px solid var(--border)', color:'var(--muted)', borderRadius:'4px', padding:'2px 8px', fontSize:'10px', cursor:'pointer', fontFamily:FONT_UI, transition:'all 150ms' }}>
        Theme
      </button>
      {open && (
        <div ref={menuRef} role="menu" aria-label="Appearance"
          style={{ position:'absolute', right:0, ...(placement === 'below' ? { top:'calc(100% + 6px)' } : { bottom:'calc(100% + 6px)' }), background:'var(--bg)', border:'1px solid var(--border)', borderRadius:'6px', padding:'4px 0', minWidth:'140px', boxShadow:'0 6px 20px var(--shadow)', zIndex:100 }}>
          {group('Brightness', THEMES, theme, onTheme)}
          {group('Color', PALETTES, palette, onPalette)}
        </div>
      )}
    </div>
  )
}
