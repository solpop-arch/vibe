// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import * as store from './projectStore'
import * as constants from './constants'

const put = (k, v) => localStorage.setItem(k, typeof v === 'string' ? v : JSON.stringify(v))
beforeEach(() => localStorage.clear())

describe('project list', () => {
  it('reads the list saved by earlier versions', () => {
    put('vibe-projects', [{ path: '/a/one', name: 'one' }, { path: '/a/two', name: 'two' }])
    expect(store.loadProjects().map(p => p.name)).toEqual(['one', 'two'])
    expect(constants.loadProjects).toBe(store.loadProjects)
  })
  it('keeps every project: no cap, no duplicates', () => {
    for (let i = 0; i < 25; i++) store.addProject(`/p/${i}`)
    store.addProject('/p/0')
    expect(store.loadProjects()).toHaveLength(25)
    expect(store.loadProjects()[0]).toEqual({ path: '/p/0', name: '0' })
  })
  it('starts from damaged values', () => {
    for (const bad of ['{', 'null', '"x"', '{"a":1}', '[1,null,{"name":"x"},{"path":""}]']) {
      put('vibe-projects', bad); put('vibe-project-state', bad); put('vibe-project-nav', bad)
      expect(store.loadProjects()).toEqual([])
      expect(store.loadProjectState('/a')).toEqual({ tabs: [], active: null, expanded: [] })
      expect([store.lastProject(), store.previousProject()]).toEqual([null, null])
      store.saveProjectState('/a', { tabs: ['/a/x'] })
      expect(store.loadProjectState('/a').tabs).toEqual(['/a/x'])
    }
    put('vibe-projects', [{ path: '/a/한글' }, { path: '/a/한글', name: 'again' }])
    expect(store.loadProjects()).toEqual([{ path: '/a/한글', name: '한글' }])
  })
  it('removes and undoes, back in place with its tabs', () => {
    ;['/p/a', '/p/b', '/p/c'].forEach(store.addProject)
    store.saveProjectState('/p/b', { tabs: ['/p/b/x.md'], expanded: ['/p/b/docs'] })
    const { projects, removed } = store.removeProject('/p/b')
    expect(projects.map(p => p.name)).toEqual(['a', 'c'])
    expect(store.loadProjectState('/p/b').tabs).toEqual([])
    expect(store.restoreProject(removed).map(p => p.name)).toEqual(['a', 'b', 'c'])
    expect(store.loadProjectState('/p/b')).toEqual({ tabs: ['/p/b/x.md'], active: '/p/b/x.md', expanded: ['/p/b/docs'] })
    expect(store.restoreProject(removed)).toHaveLength(3)
    expect(store.removeProject('/nope').removed).toBeNull()
  })
  it('reorders', () => {
    ;['/p/a', '/p/b', '/p/c'].forEach(store.addProject)
    expect(store.reorderProjects(0, 3).map(p => p.name)).toEqual(['b', 'c', 'a'])
  })
  it('does not throw when storage is full', () => {
    const set = vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota') })
    const log = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(() => { store.addProject('/p/a'); store.saveProjectState('/p/a', { tabs: [] }); store.rememberProject('/p/a') }).not.toThrow()
    set.mockRestore(); log.mockRestore()
  })
})

describe('per project state', () => {
  it('saves parts separately, per project, and keeps the active tab among the tabs', () => {
    store.saveProjectState('/a', { tabs: ['/a/1', '/a/2'], active: '/a/2' })
    store.saveProjectState('/a', { expanded: ['/a/docs'] })
    store.saveProjectState('/b', { tabs: ['/b/1'] })
    expect(store.loadProjectState('/a')).toEqual({ tabs: ['/a/1', '/a/2'], active: '/a/2', expanded: ['/a/docs'] })
    store.saveProjectState('/a', { tabs: ['/a/1'] })
    expect(store.loadProjectState('/a').active).toBe('/a/1')
    expect(store.loadProjectState('/b').tabs).toEqual(['/b/1'])
  })
  it('remembers the last and the previous project while they are listed', () => {
    ;['/a', '/b', '/c'].forEach(store.addProject)
    store.rememberProject('/a'); store.rememberProject('/b'); store.rememberProject('/b')
    expect([store.lastProject(), store.previousProject()]).toEqual(['/b', '/a'])
    store.rememberProject('/a')
    expect([store.lastProject(), store.previousProject()]).toEqual(['/a', '/b'])
    store.removeProject('/b')
    expect(store.previousProject()).toBeNull()
  })
})
