import { useRef, useEffect } from 'react'
import { nfc } from '../search'
import { FONT_UI, FONT_MONO } from '../constants'

// Tabs with the same file name show as much of their folder as tells them apart.
export function folderHints(tabs) {
  const byName = new Map()
  for (const t of tabs) {
    if (!byName.has(t.file.name)) byName.set(t.file.name, [])
    byName.get(t.file.name).push(t)
  }
  const hints = new Map()
  for (const same of byName.values()) {
    if (same.length < 2) continue
    const dirs = same.map(t => nfc(t.file.path).split('/').slice(0, -1))
    same.forEach((t, i) => {
      let n = 1
      const tail = (d) => d.slice(-n).join('/')
      while (n < dirs[i].length && dirs.some((d, j) => j !== i && tail(d) === tail(dirs[i]))) n++
      hints.set(t.id, tail(dirs[i]))
    })
  }
  return hints
}

export default function TabBar({ tabs, activeId, onSelect, onClose, changedPaths, leading }) {
  const scrollRef = useRef(null)
  const activeRef = useRef(null)

  useEffect(() => {
    if (activeRef.current) activeRef.current.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [activeId])

  if (tabs.length === 0 && !leading) return null
  const hints = folderHints(tabs)

  return (
    <div ref={scrollRef} style={{
      display:'flex', alignItems:'stretch',
      height:'30px', minHeight:'30px',
      borderBottom:'1px solid var(--border)',
      background:'var(--bg)',
      overflowX:'auto', overflowY:'hidden',
      flexShrink:0,
    }}>
      {leading}
      {tabs.map(tab => {
        const isActive = tab.id === activeId
        const dirty = tab.isEditing && tab.editContent !== tab.content
        // The one on screen has been seen.
        const changed = !isActive && !!changedPaths?.has(tab.file.path)
        const hint = hints.get(tab.id)
        return (
          <div
            key={tab.id}
            ref={isActive ? activeRef : null}
            onClick={() => onSelect(tab.id)}
            onMouseDown={e => { if (e.button === 1) { e.preventDefault(); onClose(tab.id) } }}
            title={tab.file.path}
            style={{
              display:'flex', alignItems:'center', gap:'6px',
              padding:'0 3px 0 12px',
              borderRight:'1px solid var(--border)',
              background: isActive ? 'var(--surface)' : 'transparent',
              borderBottom: isActive ? '2px solid var(--accent)' : '2px solid transparent',
              cursor:'pointer',
              minWidth:'80px', maxWidth:'220px',
              flexShrink:0,
              transition:'background 120ms',
            }}
            onMouseEnter={e => { if (!isActive) e.currentTarget.style.background = 'var(--surface-2)' }}
            onMouseLeave={e => { if (!isActive) e.currentTarget.style.background = 'transparent' }}
          >
            <span style={{
              fontFamily: FONT_UI, fontSize:'12px',
              color: isActive ? 'var(--text)' : 'var(--muted)',
              overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap',
              flex:1,
            }}>
              {tab.file.name}{dirty ? ' *' : ''}
              {hint && <span style={{ color:'var(--muted)', fontSize:'11px', marginLeft:'6px' }}>{hint}</span>}
            </span>
            {changed && <span role="img" aria-label="Changed" title="Changed since you last looked" style={{ width:'6px', height:'6px', borderRadius:'50%', background:'var(--accent)', flexShrink:0 }} />}
            <button
              onClick={e => { e.stopPropagation(); onClose(tab.id) }}
              title="Close (⌘W)"
              aria-label={`Close ${nfc(tab.file.name)}`}
              style={{
                background:'none', border:'none',
                color:'var(--muted)', cursor:'pointer',
                fontSize:'14px', lineHeight:1,
                padding:0, borderRadius:'4px',
                width:'24px', height:'24px',
                display:'flex', alignItems:'center', justifyContent:'center',
                fontFamily: FONT_MONO,
                flexShrink:0,
              }}
              onMouseEnter={e => { e.currentTarget.style.background='var(--border)'; e.currentTarget.style.color='var(--text)' }}
              onMouseLeave={e => { e.currentTarget.style.background='none'; e.currentTarget.style.color='var(--muted)' }}
            >×</button>
          </div>
        )
      })}
    </div>
  )
}
