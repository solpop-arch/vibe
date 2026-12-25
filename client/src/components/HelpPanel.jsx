// The ? panel: appearance, every shortcut, git badges and the version.
import { useLayoutEffect, useRef, useState } from 'react'
import { SHORTCUTS } from '../shortcuts'
import { PALETTES } from '../palettes'
import { gitBadgeFor, gitStateLabel, FONT_UI, FONT_MONO } from '../constants'

const HEADING = { fontSize:'11px', fontWeight:500, textTransform:'uppercase', letterSpacing:'0.08em', color:'var(--muted)', marginBottom:'4px' }
const THEMES = [{ id:'light', label:'Light' }, { id:'dark', label:'Dark' }]
const PLAIN = { background:'none', border:'none', cursor:'pointer', fontFamily:FONT_UI }

const groups = () => {
  const by = new Map()
  for (const [id, s] of Object.entries(SHORTCUTS)) {
    if (s.pending) continue
    if (!by.has(s.group)) by.set(s.group, [])
    by.get(s.group).push({ id, ...s })
  }
  return [...by]
}

// One choice out of a few, as plain text; ←→ move between them.
function Choice({ name, options, value, onChange }) {
  const move = (e) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]
    if (!step) return
    e.preventDefault()
    const at = options.findIndex(o => o.id === value)
    const next = (at + step + options.length) % options.length
    onChange(options[next].id)
    e.currentTarget.querySelectorAll('[role="radio"]')[next].focus()
  }
  return (
    <div role="radiogroup" aria-label={name} onKeyDown={move} style={{ display:'flex', alignItems:'center', gap:'4px' }}>
      <span aria-hidden="true" style={{ width:'80px', fontSize:'12px', color:'var(--muted)' }}>{name}</span>
      {options.map(o => {
        const on = o.id === value
        return (
          <button key={o.id} role="radio" aria-checked={on} tabIndex={on ? 0 : -1}
            onClick={e => { e.currentTarget.focus(); onChange(o.id) }}
            style={{ ...PLAIN, minWidth:'64px', height:'24px', borderRadius:'4px', fontSize:'12px', background: on ? 'var(--accent-sub)' : 'none', color: on ? 'var(--accent)' : 'var(--text)', fontWeight: on ? 600 : 400 }}>
            {o.label}
          </button>
        )
      })}
    </div>
  )
}

export default function HelpPanel({ theme, palette, onTheme, onPalette, version, onClose, onOpenLink }) {
  const boxRef = useRef(null)
  const [openedFrom] = useState(() => document.activeElement)

  useLayoutEffect(() => {
    boxRef.current.focus()
    return () => { if (openedFrom?.isConnected) openedFrom.focus() }
  }, [])

  // While open, the app underneath hears no keys (command combinations pass).
  const onKeyDown = (e) => {
    if (e.metaKey || e.ctrlKey) return
    e.stopPropagation()
    if (e.key === 'Escape' || e.key === '?') { e.preventDefault(); onClose() }
    else if (e.key === 'Tab') {
      const stops = [...boxRef.current.querySelectorAll('button:not([tabindex="-1"]), a[href], [tabindex="0"]')]
      const at = stops.indexOf(document.activeElement)
      e.preventDefault()
      stops[at < 0 ? (e.shiftKey ? stops.length - 1 : 0) : (at + (e.shiftKey ? -1 : 1) + stops.length) % stops.length]?.focus()
    }
  }

  return (
    <div onKeyDown={onKeyDown} onMouseDown={e => { if (e.target === e.currentTarget) onClose() }}
      style={{ position:'fixed', inset:0, background:'var(--scrim)', display:'flex', alignItems:'center', justifyContent:'center', zIndex:1000 }}>
      <div ref={boxRef} role="dialog" aria-modal="true" aria-label="Shortcuts and appearance" tabIndex={-1}
        style={{ outline:'none', width:'min(720px, calc(100vw - 48px))', maxHeight:'calc(100vh - 48px)', display:'flex', flexDirection:'column', background:'var(--surface)', border:'1px solid var(--border)', borderRadius:'10px', boxShadow:'0 16px 48px var(--shadow-strong)', fontFamily:FONT_UI, color:'var(--text)', overflow:'hidden' }}>
        <div style={{ display:'flex', alignItems:'flex-start', justifyContent:'space-between', padding:'16px 16px 12px 24px', borderBottom:'1px solid var(--border)', flexShrink:0 }}>
          <div style={{ display:'flex', flexDirection:'column', gap:'4px' }}>
            <Choice name="Brightness" options={THEMES} value={theme} onChange={onTheme} />
            <Choice name="Color" options={PALETTES} value={palette} onChange={onPalette} />
          </div>
          <button onClick={onClose} aria-label="Close" title="Close (Esc)" style={{ ...PLAIN, width:'24px', height:'24px', color:'var(--muted)', fontSize:'16px' }}>×</button>
        </div>
        <div tabIndex={0} style={{ flex:'1 1 auto', minHeight:0, overflowY:'auto', padding:'16px 24px', columns:'2 280px', columnGap:'32px' }}>
          {groups().map(([group, list]) => (
            <section key={group} aria-label={group} style={{ breakInside:'avoid', marginBottom:'16px' }}>
              <div style={HEADING}>{group}</div>
              <dl style={{ margin:0 }}>
                {list.map(s => (
                  <div key={s.id} style={{ display:'flex', justifyContent:'space-between', gap:'12px', minHeight:'22px', alignItems:'center', fontSize:'12px' }}>
                    <dt>{s.label}</dt>
                    <dd style={{ margin:0, fontFamily:FONT_MONO, fontSize:'11px', color:'var(--muted)', whiteSpace:'nowrap' }}>{s.combo}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
        <div style={{ display:'flex', alignItems:'center', flexWrap:'wrap', gap:'4px 14px', padding:'10px 24px', borderTop:'1px solid var(--border)', fontSize:'11px', color:'var(--muted)', flexShrink:0 }}>
          {['added', 'untracked', 'modified', 'deleted', 'renamed'].map(state => (
            <span key={state}><span aria-hidden="true" style={{ color:gitBadgeFor(state).color, marginRight:'4px', fontSize:'11px' }}>●</span>{gitStateLabel(state)}</span>
          ))}
          <span style={{ flex:1 }} />
          <span style={{ fontFamily:FONT_MONO }}>vibe{version ? ` v${version}` : ''}</span>
          <a href="https://github.com/solpop-arch/vibe"
            onClick={e => { e.preventDefault(); onOpenLink?.(e.currentTarget.href) }}
            style={{ color:'var(--link)', textDecoration:'none', fontFamily:FONT_MONO, minHeight:'24px', display:'inline-flex', alignItems:'center' }}>GitHub ↗</a>
        </div>
      </div>
    </div>
  )
}
