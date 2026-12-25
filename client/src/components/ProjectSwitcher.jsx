// The project switcher: the button at the top left, its panel, and the two
// places the button lives in. Everything comes in through props.
import { useState, useMemo } from 'react'
import ListPanel from './ListPanel'
import { nfc } from '../search'
import { FONT_UI, FONT_MONO } from '../constants'

export const shortPath = (path) => path.replace(/^\/Users\/[^/]+/, '~')

const HOVER = {
  onMouseEnter: e => { e.currentTarget.style.background = 'var(--accent-sub)' },
  onMouseLeave: e => { if (e.currentTarget.getAttribute('aria-expanded') !== 'true') e.currentTarget.style.background = 'transparent' },
}
const PLAIN = { background:'none', border:'none', cursor:'pointer', padding:0, fontFamily:FONT_UI }
const ICON = { ...PLAIN, width:'24px', height:'24px', flexShrink:0, borderRadius:'4px', color:'var(--muted)', fontSize:'14px', lineHeight:1 }

// A long name loses its middle, so that "…-kr" and "…-us" stay apart.
export function MiddleName({ name }) {
  const chars = Array.from(nfc(name))
  const tail = chars.length > 14 ? 7 : 0
  return (
    <span style={{ display:'flex', minWidth:0, whiteSpace:'pre' }}>
      <span style={{ overflow:'hidden', textOverflow:'ellipsis', minWidth:0 }}>{chars.slice(0, chars.length - tail).join('')}</span>
      {tail > 0 && <span style={{ flexShrink:0 }}>{chars.slice(-tail).join('')}</span>}
    </span>
  )
}

export function ProjectButton({ name, open, onToggle, compact }) {
  return (
    <button data-list-trigger onClick={onToggle} aria-haspopup="dialog" aria-expanded={!!open}
      aria-label={`Switch project: ${nfc(name)}`} title={`${nfc(name)} — switch project (⌘O)`} {...HOVER}
      style={{ ...PLAIN, display:'flex', alignItems:'center', gap:'6px', padding:'0 8px', borderRadius:'6px', minWidth:'24px', minHeight:'24px', color:'var(--text)', fontWeight:600,
        background: open ? 'var(--accent-sub)' : 'transparent', height: compact ? '26px' : '32px',
        fontSize: compact ? '12.5px' : '14px', ...(compact ? { maxWidth:'180px' } : { width:'100%' }) }}>
      <MiddleName name={name} />
      <span aria-hidden="true" style={{ color:'var(--muted)', fontSize:'11px', flexShrink:0 }}>▾</span>
    </button>
  )
}

// Top of the sidebar: the project, then branch, changes, new file and help.
export function SidebarHeader({ name, open, onToggle, branch, changedCount, onShowChanged, onNewFile, onHelp }) {
  return (
    <div style={{ padding:'8px 8px 6px', flexShrink:0 }}>
      <ProjectButton name={name} open={open} onToggle={onToggle} />
      <div style={{ display:'flex', alignItems:'center', gap:'4px', height:'24px', paddingLeft:'8px', fontFamily:FONT_MONO, fontSize:'11px', color:'var(--muted)', whiteSpace:'nowrap' }}>
        {branch && <span title={`Current branch: ${branch}`} style={{ overflow:'hidden', textOverflow:'ellipsis', minWidth:0, marginRight:'4px' }}>⎇ {branch}</span>}
        {changedCount > 0 && (
          <button onClick={onShowChanged} title="Show changed files (⌘⇧D)"
            style={{ ...PLAIN, height:'24px', minWidth:'24px', padding:'0 4px', borderRadius:'4px', color:'var(--accent)', fontFamily:FONT_MONO, fontSize:'11px', flexShrink:0 }}>
            {changedCount} changed
          </button>
        )}
        <span style={{ flex:1 }} />
        {onNewFile && <button onClick={onNewFile} aria-label="New file" title="New file (A)" style={ICON}>+</button>}
        <button onClick={onHelp} aria-label="Shortcuts and appearance" title="Shortcuts and appearance (?)" style={ICON}>?</button>
      </div>
    </div>
  )
}

// Start of the tab bar while the sidebar is hidden.
export function CollapsedLead({ name, open, onToggle, onExpand }) {
  return (
    <div style={{ display:'flex', alignItems:'center', gap:'4px', padding:'0 6px', borderRight:'1px solid var(--border)', flexShrink:0 }}>
      <button onClick={onExpand} aria-label="Show sidebar" title="Show sidebar (⌘B)" style={{ ...ICON, width:'28px', height:'28px' }}>☰</button>
      <ProjectButton name={name} open={open} onToggle={onToggle} compact />
    </div>
  )
}

const PANEL = { position:'fixed', left:'8px', top:'44px', width:'320px', maxHeight:'min(520px, calc(100vh - 52px))' }
const PANEL_COLLAPSED = { ...PANEL, left:'40px', top:'34px' }

// onSwitch(path) may return a promise; if it rejects, the row says the folder is
// gone. onRemove(path) removes at once and returns what onUndo takes back.
export default function ProjectSwitcher({
  projects, currentPath, previousPath, missingPaths, collapsed,
  onSwitch, onAddFolder, onRemove, onUndo, onClose,
}) {
  const [removed, setRemoved] = useState(null)  // {name, token}
  const [failed, setFailed] = useState(() => new Set())

  const items = useMemo(() => {
    const uses = new Map()
    for (const p of projects) uses.set(nfc(p.name), (uses.get(nfc(p.name)) ?? 0) + 1)
    return projects.map((p, i) => ({
      id: p.path, name: p.name, path: shortPath(p.path),
      detail: uses.get(nfc(p.name)) > 1 ? shortPath(p.path) : undefined,
      current: p.path === currentPath,
      missing: failed.has(p.path) || !!missingPaths?.has(p.path),
      hint: p.path === currentPath ? '✓' : i < 9 ? `⌘${i + 1}` : '',
    }))
  }, [projects, currentPath, missingPaths, failed])

  const select = async (item) => {
    if (item.current) return onClose()
    try {
      await onSwitch(item.id)
      onClose()
    } catch {
      setFailed(prev => new Set(prev).add(item.id))
    }
  }

  return (
    <ListPanel
      label="Switch project" placeholder="Find a project" items={items}
      initialId={items.some(i => i.id === previousPath && i.id !== currentPath) ? previousPath : currentPath}
      onSelect={select} onClose={onClose}
      onRemove={item => setRemoved({ name: nfc(item.name), token: onRemove(item.id) })}
      notice={removed && { text: `Removed ${removed.name}`, actionLabel: 'Undo', onAction: () => { onUndo(removed.token); setRemoved(null) } }}
      footer={{ label: 'Add folder…', hint: '⌘⇧O', onClick: () => { onClose(); onAddFolder() } }}
      style={collapsed ? PANEL_COLLAPSED : PANEL}
    />
  )
}
