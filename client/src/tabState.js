// Rules for how a tab changes, kept apart from the screen.
// `content` is what was last read from or written to disk (what an edit started
// from), `editContent` is the editor's text, `error` replaces the content when
// the file can't be read and is never edited or saved.

export const newTab = (id, file) => ({
  id, file,
  content: '', isEditing: false, editContent: '',
  externallyChanged: false, diffMode: false, error: null,
  missing: null, // 'file' or 'folder' once an edited file is gone from disk
  nav: { stack: [file], index: 0 }, loading: true,
})

// The text of an editor whose file is gone exists nowhere else.
export const isTabDirty = (t) => !!t.isEditing && (t.editContent !== t.content || !!t.missing)

export const canEdit = (t) => !t.loading && !t.error

export const startEdit = (t) => canEdit(t) ? { ...t, isEditing: true, editContent: t.content, diffMode: false } : t

export const endEdit = (t) => ({ ...t, isEditing: false })

// The tab after loading `disk` ({content} or {error}) whether or not it has edits.
export function reloaded(t, disk) {
  if (disk.error != null) {
    return { ...t, content: '', editContent: '', isEditing: false, externallyChanged: false, missing: null, loading: false, error: disk.error }
  }
  return { ...t, content: disk.content, editContent: t.isEditing ? disk.content : '', externallyChanged: false, missing: null, loading: false, error: null }
}

// The tab after the disk was read on its own (first load, watcher). Never
// replaces text the user typed, or an open editor's text with an error.
export function fromDisk(t, disk) {
  if (disk.error != null) return t.isEditing ? { ...t, externallyChanged: true, missing: disk.missing ?? null } : reloaded(t, disk)
  if (!isTabDirty(t) || disk.content === t.editContent) return reloaded(t, disk)
  return { ...t, externallyChanged: disk.content !== t.content, missing: null }
}

export const saved = (t, text) => ({ ...t, content: text, externallyChanged: false, missing: null, error: null })

// The tab after something other than its editor wrote `text` (a checkbox).
export function toggled(t, text) {
  if (!t.isEditing) return saved(t, text)
  if (!isTabDirty(t)) return { ...saved(t, text), editContent: text }
  // Typed on the older text: keep that as the base, so saving asks first.
  return { ...t, externallyChanged: true }
}

// Would writing `next` over `disk` lose something the tab has not seen?
export function saveConflict(t, disk, next) {
  if (disk.error != null) return 'unreadable'
  return disk.content === t.content || disk.content === next ? null : 'changed'
}

// Flip the `[ ]` / `[x]` task marker on a 1-based source line. Returns new content, or null.
// The marker may follow a bullet or a number, at any depth of quotes and nested lists.
const TASK_LINE = /^((?:\s*(?:>|(?:[-*+]|\d{1,9}[.)])\s))*\s*(?:[-*+]|\d{1,9}[.)])\s+)\[([ xX])\]/

export function toggleTaskAtLine(content, lineNumber) {
  const lines = content.split('\n')
  const i = lineNumber - 1
  if (i < 0 || i >= lines.length) return null
  const m = lines[i].match(TASK_LINE)
  if (!m) return null
  lines[i] = m[1] + '[' + (m[2] === ' ' ? 'x' : ' ') + ']' + lines[i].slice(m[1].length + 3)
  return lines.join('\n')
}

export const isUnder = (path, base) => path === base || path.startsWith(base + '/')

// Point tabs (and their history) at the new name of a renamed file or folder.
export function renameInTabs(tabs, from, to) {
  const move = (f) => {
    if (!isUnder(f.path, from)) return f
    const path = to + f.path.slice(from.length)
    return { ...f, path, name: path.split('/').pop() }
  }
  return tabs.map(t => ({ ...t, file: move(t.file), nav: { ...t.nav, stack: t.nav.stack.map(move) } }))
}
