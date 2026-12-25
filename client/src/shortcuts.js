// Every shortcut the app shows comes from this list: the ? panel and the status
// bar read it, and handlers can ask `matchShortcut`. App.shortcuts.test.jsx
// presses the keys against the app; `pending` marks the ones it does not handle yet.
import { resolveKey } from './constants'

const k = (key, extra) => ({ key, ...extra })
const mod = (key, extra) => k(key, { mod: true, ...extra })
const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9']

export const SHORTCUTS = {
  projects:    { group:'Projects', combo:'⌘O',   label:'Switch project', short:'Projects', match:[mod('o')], pending:true },
  addFolder:   { group:'Projects', combo:'⌘⇧O',  label:'Add folder', match:[mod('o', { shift:true })], pending:true },
  projectN:    { group:'Projects', combo:'⌘1–9', label:'Open project 1 to 9', match:digits.map(d => mod(d)) },

  quickOpen:   { group:'Find', combo:'⌘P', label:'Open file', short:'Open file', match:[mod('p')], pending:true },
  find:        { group:'Find', combo:'⌘F', label:'Search in file', short:'Search', match:[mod('f')] },
  changes:     { group:'Find', combo:'⌘⇧D', label:'Changed files', short:'Changes', match:[mod('d', { shift:true })], pending:true },
  nextChange:  { group:'Find', combo:'⌥⌘↓', label:'Next changed file', match:[mod('ArrowDown', { alt:true })], pending:true },
  prevChange:  { group:'Find', combo:'⌥⌘↑', label:'Previous changed file', match:[mod('ArrowUp', { alt:true })], pending:true },

  closeTab:    { group:'Window', combo:'⌘W', label:'Close tab', match:[mod('w')] },
  reopenTab:   { group:'Window', combo:'⌘⇧T', label:'Reopen closed tab', match:[mod('t', { shift:true })], pending:true },
  nextTab:     { group:'Window', combo:'⌃Tab', label:'Next tab', match:[k('Tab', { ctrl:true })], pending:true },
  prevTab:     { group:'Window', combo:'⌃⇧Tab', label:'Previous tab', match:[k('Tab', { ctrl:true, shift:true })], pending:true },
  back:        { group:'Window', combo:'⌘[', label:'Back', match:[mod('[')] },
  forward:     { group:'Window', combo:'⌘]', label:'Forward', match:[mod(']')] },
  sidebar:     { group:'Window', combo:'⌘B', label:'Show or hide sidebar', short:'Sidebar', match:[mod('b')] },
  focusTree:   { group:'Window', combo:'⌘⇧E', label:'Go to the file tree', match:[mod('e', { shift:true })], pending:true },
  refresh:     { group:'Window', combo:'⌘R', label:'Refresh', match:[mod('r')] },
  theme:       { group:'Window', combo:'⌘⇧L', label:'Light or dark', match:[mod('l', { shift:true })] },
  zoom:        { group:'Window', combo:'⌘+ ⌘− ⌘0', label:'Text size', match:[mod('='), mod('+'), mod('-'), mod('0')] },
  help:        { group:'Window', combo:'?', label:'Shortcuts and appearance', short:'Shortcuts', match:[k('?')] },

  move:        { group:'File tree', combo:'↑↓', label:'Move', match:[k('ArrowUp'), k('ArrowDown')] },
  fold:        { group:'File tree', combo:'←→', label:'Close or open folder', match:[k('ArrowLeft'), k('ArrowRight')], pending:true },
  open:        { group:'File tree', combo:'Enter', label:'Open', short:'Open', match:[k('Enter')] },
  newFile:     { group:'File tree', combo:'A', label:'New file', short:'New file', match:[k('a')] },
  newFolder:   { group:'File tree', combo:'⇧A', label:'New folder', match:[k('a', { shift:true })] },
  rename:      { group:'File tree', combo:'R', label:'Rename', short:'Rename', match:[k('r')] },
  copyPath:    { group:'File tree', combo:'C', label:'Copy path', match:[k('c')] },
  trash:       { group:'File tree', combo:'⌘⌫', label:'Delete', match:[mod('Backspace')], pending:true },

  edit:        { group:'Reading', combo:'E', label:'Edit', short:'Edit', match:[k('e')] },
  diff:        { group:'Reading', combo:'D', label:'Show changes', short:'Diff', match:[k('d')] },
  view:        { group:'Reading', combo:'V', label:'Leave the changes view', short:'View', match:[k('v')] },
  scroll:      { group:'Reading', combo:'Space', label:'Scroll', short:'Scroll', match:[k(' ')] },
  escape:      { group:'Reading', combo:'Esc', label:'Close search, edit or file', short:'Close', match:[k('Escape')] },

  indent:      { group:'Editing', combo:'Tab', label:'Indent', match:[k('Tab')] },
  save:        { group:'Editing', combo:'⌘S', label:'Save', short:'Save', match:[mod('s')] },
  wrap:        { group:'Editing', combo:'⌥Z', label:'Wrap lines', short:'Wrap', match:[k('z', { alt:true })] },
  preview:     { group:'Editing', combo:'⌘⇧V', label:'Edit or preview (markdown)', short:'Preview', match:[mod('v', { shift:true })], pending:true },
  exitEdit:    { group:'Editing', combo:'Esc', label:'Stop editing', short:'Exit edit', match:[k('Escape')] },
}

// What the status bar offers in each situation: at most three, then help.
export const STATUS_KEYS = {
  dashboard: ['quickOpen', 'projects', 'help'],
  explorer:  ['open', 'newFile', 'rename', 'help'],
  view:      ['edit', 'find', 'quickOpen', 'help'],
  viewDirty: ['edit', 'diff', 'find', 'help'],
  diff:      ['view', 'escape', 'help'],
  // "?" types a character while editing.
  edit:      ['save', 'wrap', 'exitEdit'],
  editMd:    ['save', 'preview', 'exitEdit'],
}

// Letters are read through the Korean layout too (ㄷ is e).
export function matchShortcut(e, id) {
  return SHORTCUTS[id].match.some(s => {
    const ctrlOnly = !!s.ctrl
    if (ctrlOnly ? !(e.ctrlKey && !e.metaKey) : !!s.mod !== !!(e.metaKey || e.ctrlKey)) return false
    if (!!s.alt !== !!e.altKey) return false
    if (s.key !== '?' && s.key !== '+' && !!s.shift !== !!e.shiftKey) return false
    if (s.key.length > 1) return e.key === s.key
    // ⌥ changes the character a key types on macOS, so go by the key's place.
    if (s.alt && e.code === `Key${s.key.toUpperCase()}`) return true
    return resolveKey(e.key) === s.key
  })
}
