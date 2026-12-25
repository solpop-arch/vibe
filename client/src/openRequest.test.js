import { describe, it, expect } from 'vitest'
import { needsConfirm, addFileTabs, failureText } from './openRequest'
import { isTabDirty } from './tabState'

const clean = { id: 'a', file: { path: '/p/a.md' }, content: 'x', isEditing: true, editContent: 'x' }
const dirty = { ...clean, editContent: 'y' }
const file = (p) => ({ name: p.split('/').pop(), path: p })
const makeTab = (f) => ({ id: f.path, file: f })

describe('open request decisions', () => {
  it('counts only edited text as unsaved', () => {
    expect(isTabDirty(clean)).toBe(false)
    expect(isTabDirty(dirty)).toBe(true)
    expect(isTabDirty({ ...dirty, isEditing: false })).toBe(false)
  })

  it('asks only when a project switch would drop unsaved text', () => {
    expect(needsConfirm({ project: '/q' }, [clean, dirty])).toBe(true)
    expect(needsConfirm({ project: null }, [dirty])).toBe(false)
    expect(needsConfirm({ project: '/q' }, [clean])).toBe(false)
  })

  it('adds only unopened files and shows the last one', () => {
    const r = addFileTabs([clean], [file('/p/b.md'), file('/p/c.md'), file('/p/a.md')], makeTab)
    expect(r.tabs.map(t => t.file.path)).toEqual(['/p/a.md', '/p/b.md', '/p/c.md'])
    expect(r.added.map(t => t.file.path)).toEqual(['/p/b.md', '/p/c.md'])
    expect(r.activeId).toBe('a')
  })

  it('names the path it could not open', () => {
    expect(failureText({ path: '/x', reason: 'notFound' })).toBe('File not found: /x')
  })
})
