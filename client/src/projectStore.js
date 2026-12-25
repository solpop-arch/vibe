// The only place that reads or writes what the app remembers about projects.
// Stored values can be old or damaged: every read checks the shape and falls back
// to empty, so the app always starts.
const LIST_KEY  = 'vibe-projects'        // [{path, name}], the format of earlier versions
const STATE_KEY = 'vibe-project-state'   // {[path]: {tabs, active, expanded}}
const NAV_KEY   = 'vibe-project-nav'     // {current, previous}

const nameOf = (path) => path.split('/').filter(Boolean).pop() ?? path
const isPath = (p) => typeof p === 'string' && p.length > 0
const paths = (v) => Array.isArray(v) ? [...new Set(v.filter(isPath))] : []

const read = (key) => { try { return JSON.parse(localStorage.getItem(key)) } catch { return null } }
// A full or blocked storage loses the memory, never the action that was asked for.
const write = (key, value) => { try { localStorage.setItem(key, JSON.stringify(value)) } catch (e) { console.error(`Could not save ${key}:`, e) } }
const readObject = (key) => { const v = read(key); return v && typeof v === 'object' && !Array.isArray(v) ? v : {} }

export function loadProjects() {
  const stored = read(LIST_KEY)
  if (!Array.isArray(stored)) return []
  const seen = new Set()
  return stored
    .filter(p => p && isPath(p.path) && !seen.has(p.path) && seen.add(p.path))
    .map(p => ({ path: p.path, name: isPath(p.name) ? p.name : nameOf(p.path) }))
}

export const saveProjects = (list) => write(LIST_KEY, list)

export function addProject(path) {
  const list = loadProjects()
  if (!isPath(path) || list.some(p => p.path === path)) return list
  list.push({ path, name: nameOf(path) })
  saveProjects(list)
  return list
}

// Returns the new list and what `restoreProject` needs to undo the removal.
export function removeProject(path) {
  const list = loadProjects()
  const index = list.findIndex(p => p.path === path)
  if (index < 0) return { projects: list, removed: null }
  const [project] = list.splice(index, 1)
  saveProjects(list)
  const all = readObject(STATE_KEY)
  const removed = { project, index, state: all[path] ?? null }
  if (path in all) { delete all[path]; write(STATE_KEY, all) }
  return { projects: list, removed }
}

export function restoreProject(removed) {
  const list = loadProjects()
  if (!removed || list.some(p => p.path === removed.project.path)) return list
  list.splice(Math.min(removed.index, list.length), 0, removed.project)
  saveProjects(list)
  if (removed.state) write(STATE_KEY, { ...readObject(STATE_KEY), [removed.project.path]: removed.state })
  return list
}

// Moves the item at `fromIdx` to the gap `slot` (0 … length).
export function reorderProjects(fromIdx, slot) {
  const list = loadProjects()
  if (fromIdx < 0 || fromIdx >= list.length || slot < 0 || slot > list.length) return list
  if (slot === fromIdx || slot === fromIdx + 1) return list
  const [item] = list.splice(fromIdx, 1)
  list.splice(slot > fromIdx ? slot - 1 : slot, 0, item)
  saveProjects(list)
  return list
}

// Open tabs, the active one and the expanded folders, per project. Files that
// no longer exist are for the caller to skip: it is the one that can tell.
export function loadProjectState(path) {
  const s = readObject(STATE_KEY)[path]
  const tabs = paths(s?.tabs)
  return { tabs, active: tabs.includes(s?.active) ? s.active : (tabs[0] ?? null), expanded: paths(s?.expanded) }
}

// Saves the parts given and keeps the rest.
export function saveProjectState(path, partial) {
  if (!isPath(path)) return
  const all = readObject(STATE_KEY)
  write(STATE_KEY, { ...all, [path]: { ...loadProjectState(path), ...partial } })
}

// Call whenever a project becomes the open one.
export function rememberProject(path) {
  if (!isPath(path)) return
  const nav = readObject(NAV_KEY)
  if (nav.current === path) return
  write(NAV_KEY, { current: path, previous: isPath(nav.current) ? nav.current : null })
}

const listed = (path) => isPath(path) && loadProjects().some(p => p.path === path) ? path : null
export const lastProject = () => listed(readObject(NAV_KEY).current)
export const previousProject = () => listed(readObject(NAV_KEY).previous)
