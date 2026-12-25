import { useState, useMemo } from 'react'
import ListPanel from './ListPanel'
import { shortPath } from './ProjectSwitcher'
import { removeProject, restoreProject, reorderProjects } from '../projectStore'
import { nfc } from '../search'
import { FONT_MONO, FONT_UI } from '../constants'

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

export default NoRootScreen
