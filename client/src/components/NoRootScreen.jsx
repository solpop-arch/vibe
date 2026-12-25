import { useState, useEffect, useMemo, useRef } from 'react'
import ListPanel from './ListPanel'
import { shortPath } from './ProjectSwitcher'
import { removeProject, restoreProject, reorderProjects } from '../projectStore'
import { nfc } from '../search'
import { FONT_MONO, FONT_SERIF, FONT_UI } from '../constants'

function ProjectDropdown({ projects, currentPath, onSelect }) {
  const [open, setOpen] = useState(false)
  const btnRef = useRef(null)
  const menuRef = useRef(null)
  useEffect(() => {
    if (!open) return
    const onDocClick = (e) => {
      if (menuRef.current?.contains(e.target) || btnRef.current?.contains(e.target)) return
      setOpen(false)
    }
    const onKey = (e) => { if (e.key === 'Escape') { setOpen(false); e.stopPropagation() } }
    document.addEventListener('mousedown', onDocClick)
    document.addEventListener('keydown', onKey, true)
    return () => {
      document.removeEventListener('mousedown', onDocClick)
      document.removeEventListener('keydown', onKey, true)
    }
  }, [open])
  const current = projects.find(p => p.path === currentPath)
  if (!current) return null
  return (
    <div style={{ position:'relative' }}>
      <button ref={btnRef} onClick={() => setOpen(o => !o)}
        style={{ background:'var(--bg)', border:'1px solid var(--border)', color:'var(--muted)', borderRadius:'4px', padding:'1px 8px', fontSize:'11px', fontFamily:FONT_SERIF, fontStyle:'italic', cursor:'pointer', outline:'none', maxWidth:'140px', whiteSpace:'nowrap', overflow:'hidden', textOverflow:'ellipsis' }}>
        {current.name} ▾
      </button>
      {open && (
        <div ref={menuRef}
          style={{ position:'absolute', bottom:'calc(100% + 6px)', right:0, background:'var(--bg)', border:'1px solid var(--border)', borderRadius:'6px', padding:'4px 0', minWidth:'200px', boxShadow:'0 6px 20px var(--shadow)', zIndex:100 }}>
          {projects.map((p, i) => {
            const active = p.path === currentPath
            return (
              <div key={p.path}
                onClick={() => { onSelect(p.path); setOpen(false) }}
                onMouseEnter={e => { if (!active) e.currentTarget.style.background = 'var(--surface-2)' }}
                onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}
                style={{ display:'flex', alignItems:'center', gap:'10px', padding:'6px 12px', cursor:'pointer',
                         fontFamily:FONT_SERIF, fontStyle:'normal', fontSize:'13px',
                         color: active ? 'var(--accent)' : 'var(--text)',
                         background: active ? 'var(--accent-sub)' : 'transparent' }}>
                <kbd style={{ fontFamily:FONT_MONO, fontSize:'10px', color:'var(--muted)', minWidth:'18px', fontStyle:'normal' }}>⌘{i+1}</kbd>
                <span style={{ flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap' }}>{p.name}</span>
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

function NoRootScreen({ projects, onOpen, onPick, onProjectsChange }) {
  const [removed, setRemoved] = useState(null)
  const [missing, setMissing] = useState(() => new Set())

  const items = useMemo(() => projects.map((p, i) => ({
    id: p.path, name: p.name, path: shortPath(p.path), detail: shortPath(p.path),
    missing: missing.has(p.path), hint: i < 9 ? `⌘${i + 1}` : '',
  })), [projects, missing])

  const open = async (item) => {
    try { await onOpen(item.id) } catch { setMissing(prev => new Set(prev).add(item.id)) }
  }
  const remove = (item) => {
    const result = removeProject(item.id)
    setRemoved(result.removed)
    onProjectsChange(result.projects)
  }
  const undo = () => { onProjectsChange(restoreProject(removed)); setRemoved(null) }

  return (
    <div style={{ width:'100%', height:'100vh', background:'var(--bg)', display:'flex', alignItems:'center', flexDirection:'column', gap:'20px', padding:'0 16px', boxSizing:'border-box' }}>
      <div style={{ flex:'1 1 0', minHeight:'24px' }} />
      <h1 className="vibe-logo" style={{ fontSize:'32px', fontWeight:400, margin:0 }}>vibe<span className="vibe-logo-dot">.</span></h1>
      <p style={{ color:'var(--muted)', fontSize:'14px', margin:0 }}>Choose a project folder</p>
      <button onClick={onPick} style={{ background:'var(--accent-sub)', border:'1px solid var(--accent)', color:'var(--accent)', cursor:'pointer', padding:'8px 24px', borderRadius:'6px', fontSize:'14px', fontFamily:FONT_UI, flexShrink:0 }}>Open folder…</button>
      {(projects.length > 0 || removed) && (
        <ListPanel
          label="Recent projects" placeholder="Find a project" items={items}
          onSelect={open} onRemove={remove}
          onReorder={(from, slot) => onProjectsChange(reorderProjects(from, slot))}
          notice={removed && { text: `Removed ${nfc(removed.project.name)}`, actionLabel: 'Undo', onAction: undo }}
          emptyText={projects.length ? 'No matches' : 'No projects'}
          style={{ width:'min(420px, 100%)', maxHeight:'min(360px, 45vh)', minHeight:'120px', boxShadow:'none' }}
        />
      )}
      <p style={{ color:'var(--muted)', fontSize:'12px', margin:0 }}>or from a terminal: <code style={{ fontFamily:FONT_MONO }}>vibe /path/to/project</code></p>
      <div style={{ flex:'1.4 1 0', minHeight:'24px' }} />
    </div>
  )
}

export { ProjectDropdown }
export default NoRootScreen
