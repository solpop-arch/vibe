// ⌘P: find a file by name or path. Everything comes in through props.
import { useMemo } from 'react'
import ListPanel from './ListPanel'
import { gitBadgeFor, gitStateLabel, FONT_MONO } from '../constants'

const relative = (path, root) => root && path.startsWith(root + '/') ? path.slice(root.length + 1) : path

// files: [{path, name, modifiedMs?}], gitFiles: Map(path → state), openPaths: Set.
// With an empty box the changed files come first, newest on top; equal search
// ranks keep that order.
export function quickOpenItems({ files, rootPath, gitFiles, openPaths }) {
  const items = files.map(f => {
    const rel = relative(f.path, rootPath)
    const state = gitFiles?.get(f.path)
    const badge = gitBadgeFor(state)
    return {
      id: f.path, name: f.name, path: rel, changed: !!state, time: f.modifiedMs ?? 0,
      detail: rel.includes('/') ? rel.slice(0, rel.lastIndexOf('/') + 1) : '',
      hint: openPaths?.has(f.path) ? 'open' : '',
      mark: (
        <span title={state ? gitStateLabel(state) : undefined} aria-label={state ? gitStateLabel(state) : undefined}
          style={{ width:'8px', flexShrink:0, fontFamily:FONT_MONO, fontSize:'11px', color:badge?.color }}>{badge?.glyph}</span>
      ),
    }
  })
  return items.sort((a, b) => b.changed - a.changed
    || (a.changed && b.time - a.time)
    || a.path.localeCompare(b.path))
}

export default function QuickOpen({ files, rootPath, gitFiles, openPaths, currentPath, loading, partial, onOpen, onClose }) {
  const items = useMemo(() => quickOpenItems({ files, rootPath, gitFiles, openPaths }), [files, rootPath, gitFiles, openPaths])
  return (
    <ListPanel
      label="Open file" placeholder="Open a file by name or path" items={items}
      // Enter straight away goes to the newest change that is not already on screen.
      initialId={items.find(i => i.id !== currentPath)?.id}
      onSelect={item => { onClose(); onOpen({ path: item.id, name: item.name, isDirectory: false }) }}
      onClose={onClose}
      emptyText={loading ? 'Loading files…' : 'No matching files'}
      status={partial ? 'This folder is large — only part of it is listed.' : undefined}
      style={{ position:'fixed', top:'56px', left:'50%', transform:'translateX(-50%)', width:'min(560px, calc(100vw - 32px))', maxHeight:'min(480px, calc(100vh - 88px))' }}
    />
  )
}
