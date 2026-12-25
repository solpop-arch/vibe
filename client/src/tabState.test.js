import { describe, it, expect } from 'vitest'
import { newTab, startEdit, fromDisk, reloaded, saveConflict, renameInTabs, isUnder, toggleTaskAtLine } from './tabState'

const loaded = fromDisk(newTab('1', { path: '/p/a.md', name: 'a.md' }), { content: 'base' })
const editing = { ...startEdit(loaded), editContent: 'mine' }

describe('tab rules', () => {
  it('cannot edit while loading or after a read error', () => {
    expect(startEdit(newTab('1', { path: '/p/a.md' })).isEditing).toBe(false)
    expect(startEdit(fromDisk(newTab('1', { path: '/p/a.md' }), { error: 'x' })).isEditing).toBe(false)
  })

  it('never replaces typed text on its own', () => {
    expect(fromDisk(editing, { content: 'theirs' })).toMatchObject({ content: 'base', editContent: 'mine', externallyChanged: true })
    expect(fromDisk(editing, { error: 'gone' })).toMatchObject({ editContent: 'mine', externallyChanged: true, error: null })
    expect(fromDisk(editing, { content: 'base' }).externallyChanged).toBe(false)
    // Someone wrote exactly what was typed: nothing left to save.
    expect(fromDisk(editing, { content: 'mine' })).toMatchObject({ content: 'mine', externallyChanged: false })
  })

  it('replaces typed text only on an explicit reload', () => {
    expect(reloaded(editing, { content: 'theirs' })).toMatchObject({ content: 'theirs', editContent: 'theirs', isEditing: true })
  })

  it('names the conflict a save would run into', () => {
    expect(saveConflict(editing, { content: 'base' }, 'mine')).toBeNull()
    expect(saveConflict(editing, { content: 'mine' }, 'mine')).toBeNull()
    expect(saveConflict(editing, { content: 'theirs' }, 'mine')).toBe('changed')
    expect(saveConflict(editing, { error: 'x' }, 'mine')).toBe('unreadable')
  })

  it('moves tabs and history under a renamed folder only', () => {
    const tabs = [loaded, newTab('2', { path: '/p-2/a.md', name: 'a.md' })]
    const moved = renameInTabs(tabs, '/p', '/q')
    expect(moved.map(t => t.file.path)).toEqual(['/q/a.md', '/p-2/a.md'])
    expect(moved[0].nav.stack[0].path).toBe('/q/a.md')
    expect(isUnder('/p-2/a.md', '/p')).toBe(false)
  })

  it('toggles one task line', () => {
    expect(toggleTaskAtLine('- [ ] a\n- [x] b', 2)).toBe('- [ ] a\n- [ ] b')
    expect(toggleTaskAtLine('text', 1)).toBeNull()
  })
})
