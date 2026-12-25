import { useEffect, useRef, useState } from 'react'
import { resolveKey } from '../constants'

export default function ExplorerMenu({ x, y, items, onClose }) {
  const ref = useRef(null)
  const [index, setIndex] = useState(0)
  const [position, setPosition] = useState({ left:x, top:y })
  useEffect(() => {
    const rect = ref.current.getBoundingClientRect()
    setPosition({ left:Math.max(0, Math.min(x, window.innerWidth - rect.width)), top:Math.max(0, Math.min(y, window.innerHeight - rect.height)) })
    ref.current.focus()
    const key = e => {
      e.stopImmediatePropagation()
      // A shortcut the menu does not use (⌘W, say) must not reach the window
      // and close it while the menu is up. Quit, hide and minimize still work.
      if ((e.metaKey || e.ctrlKey) && !['q', 'h', 'm'].includes(resolveKey(e.key))) e.preventDefault()
      if (e.key === 'ArrowDown') { e.preventDefault(); setIndex(i => (i + 1) % items.length) }
      else if (e.key === 'ArrowUp') { e.preventDefault(); setIndex(i => (i + items.length - 1) % items.length) }
      else if (e.key === 'Enter') { e.preventDefault(); if (e.repeat) return; items[index].action(); onClose() }
      else if (e.key === 'Escape') { e.preventDefault(); onClose() }
    }
    const outside = e => { if (!ref.current?.contains(e.target)) onClose() }
    window.addEventListener('keydown', key, true)
    window.addEventListener('pointerdown', outside, true)
    window.addEventListener('scroll', onClose, true)
    window.addEventListener('resize', onClose)
    return () => {
      window.removeEventListener('keydown', key, true)
      window.removeEventListener('pointerdown', outside, true)
      window.removeEventListener('scroll', onClose, true)
      window.removeEventListener('resize', onClose)
    }
  }, [x, y, items, index, onClose])
  return <div ref={ref} role="menu" data-explorer-menu tabIndex={-1} style={{ position:'fixed', ...position, zIndex:1000, background:'var(--surface)', border:'1px solid var(--border)', borderRadius:'6px', padding:'4px', outline:'none', minWidth:'190px', boxShadow:'0 8px 32px var(--shadow)' }}>
    {items.map((item, i) => <button key={item.label} role="menuitem" onMouseEnter={() => setIndex(i)} onClick={() => { item.action(); onClose() }} style={{ display:'flex', justifyContent:'space-between', alignItems:'center', gap:'24px', width:'100%', minHeight:'24px', padding:'0 8px', borderRadius:'4px', border:0, background:i === index ? 'var(--surface-2)' : 'transparent', color:'var(--text)', fontSize:'12px', textAlign:'left', cursor:'pointer' }}>{item.label}<span style={{ color:'var(--muted)' }}>{item.shortcut}</span></button>)}
  </div>
}
