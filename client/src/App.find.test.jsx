// @vitest-environment jsdom
// Opening files fast (⌘P), walking the changed files (⌥⌘↓/↑), and the keys
// around them. The real App with a fake disk, as App.projects/dataSafety do.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'

const win = vi.hoisted(() => ({ close: null, destroy: null }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTitle: vi.fn(),
    close: () => win.close(),
    destroy: () => win.destroy(),
    onCloseRequested: async () => () => {},
    onFocusChanged: async () => () => {},
  }),
}))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('1.2.0') }))
vi.mock('./api')
// react-window sizes by the container, which has no height in jsdom.
vi.mock('react-window', async () => {
  const React = await import('react')
  return {
    List: ({ rowCount, rowComponent: Row, rowProps, listRef }) => {
      if (listRef) listRef.current = { scrollToRow: vi.fn() }
      return <div>{Array.from({ length: rowCount }, (_, i) => <Row key={i} index={i} style={{}} {...rowProps} />)}</div>
    },
    useDynamicRowHeight: () => 'measured',
  }
})

import * as api from './api'
import App from './App'
import { addProject } from './projectStore'

Element.prototype.scrollIntoView = () => {}
Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn() }, configurable: true })

const ROOT = '/cur'
let files, dirs, currentRoot

const CONTENTS = {
  '/cur/a.md': '# alpha body',
  '/cur/b.md': '# bravo body',
  '/cur/c.md': '# charlie body',
  '/cur/d.md': '# delta body',
  '/cur/tmp.md': '# temp body',
  '/cur/b.js': 'const bravo = 1',
  '/cur/c.js': 'const charlie = 1',
  '/cur/e.md': '# echo body',
  '/cur/m.md': 'alpha line\nbravo line',
  '/cur/notes/alpha.md': '# alpha note',
  '/cur/notes/beta.md': '# beta note',
}

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  win.close = vi.fn()
  win.destroy = vi.fn()
  files = new Map(Object.entries(CONTENTS))
  dirs = new Set([ROOT, ROOT + '/notes'])
  currentRoot = ROOT

  api.getRoot.mockImplementation(async () => currentRoot)
  api.setRoot.mockImplementation(async (p) => {
    if (!dirs.has(p)) throw new Error('IO error: No such file or directory (os error 2)')
    currentRoot = p
  })
  api.pickFolder.mockResolvedValue(null)
  api.listFiles.mockImplementation(async (p) => {
    const dir = p || currentRoot
    if (!dirs.has(dir)) throw new Error('Folder not found')
    const prefix = dir + '/'
    const items = []
    for (const d of [...dirs].sort()) {
      if (d !== dir && d.startsWith(prefix) && !d.slice(prefix.length).includes('/')) {
        items.push({ name: d.slice(prefix.length), path: d, isDirectory: true })
      }
    }
    for (const f of [...files.keys()].sort()) {
      if (f.startsWith(prefix) && !f.slice(prefix.length).includes('/')) {
        items.push({ name: f.slice(prefix.length), path: f, isDirectory: false })
      }
    }
    return { currentPath: dir, items }
  })
  api.readFile.mockImplementation(async (p) => {
    if (!files.has(p)) throw new Error('File not found')
    return { content: files.get(p) }
  })
  api.writeFile.mockImplementation(async (p, c) => { files.set(p, c) })
  api.createItem.mockResolvedValue()
  api.deleteItem.mockResolvedValue()
  api.renameItem.mockResolvedValue()
  api.listAllFiles.mockImplementation(async () => ({
    rootPath: currentRoot,
    files: [...files.keys()].filter(p => p.startsWith(currentRoot + '/')).sort()
      .map(p => ({ path: p, name: p.split('/').pop() })),
  }))
  api.gitStatus.mockResolvedValue({ isRepo: false })
  api.gitDiff.mockResolvedValue({ hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [{ kind: 'add', newNum: 1, content: 'x' }] }] })
  api.getOutgoingLinks.mockResolvedValue([])
  api.getBacklinks.mockResolvedValue([])
  api.getBrokenLinks.mockResolvedValue([])
  api.getOrphanDocs.mockResolvedValue([])
  api.getGraphData.mockResolvedValue(null)
  api.onFileChanged.mockResolvedValue(() => {})
  api.onLinkIndexReady.mockResolvedValue(() => {})
  api.onOpenRequested.mockResolvedValue(() => {})
  api.takeOpenRequest.mockResolvedValue(null)
  api.setUnsaved.mockResolvedValue()
  api.openExternal.mockResolvedValue()
})

const tick = () => act(async () => { await new Promise(r => setTimeout(r, 25)) })
const press = async (key, opts = {}) => {
  fireEvent.keyDown(document.activeElement || window, { key, ...opts })
  await tick()
}
const nextChange = () => press('ArrowDown', { metaKey: true, altKey: true })
const prevChange = () => press('ArrowUp', { metaKey: true, altKey: true })
const showChanged = () => press('d', { metaKey: true, shiftKey: true })
const quickOpen = () => press('p', { metaKey: true })
const closeTab = () => press('w', { metaKey: true })

const start = async () => {
  const utils = render(<App />)
  await waitFor(() => expect(api.getRoot).toHaveBeenCalled())
  await waitFor(() => expect(api.listAllFiles).toHaveBeenCalled())
  await tick()
  return utils
}

const explorerRoot = () => screen.getByLabelText('Switch project: cur').closest('[tabindex="0"]')
const openFromTree = async (name) => {
  fireEvent.click(within(explorerRoot()).getByText(name))
  await tick()
}
const closedTabNames = () => screen.queryAllByLabelText(/^Close /).map(b => b.getAttribute('aria-label'))
const closeByLabel = async (name) => { fireEvent.click(screen.getByLabelText(`Close ${name}`)); await tick() }
const changedRows = () => [...document.querySelectorAll('[data-row]')]
const rowNames = (names) => changedRows().map(r => names.find(n => r.textContent.includes(n)))

// What the changed dashboard shows, in order: names, times and states.
const gitChanges = (states, times) => {
  api.gitStatus.mockResolvedValue({ isRepo: true, branch: 'main', files: states })
  api.listAllFiles.mockImplementation(async () => ({
    rootPath: ROOT,
    files: Object.entries(times).map(([name, modifiedMs]) => ({ path: `${ROOT}/${name}`, name, modifiedMs })),
  }))
}

describe('opening files with ⌘P', () => {
  it('⌘P finds a file by part of its path and opens it once', async () => {
    await start()
    await quickOpen()
    const dialog = screen.getByRole('dialog', { name: 'Open file' })
    const box = within(dialog).getByRole('combobox')
    fireEvent.change(box, { target: { value: 'notes/bet' } })
    await tick()
    fireEvent.keyDown(box, { key: 'Enter' })
    await tick()

    await screen.findByText('beta note')
    expect(closedTabNames()).toEqual(['Close beta.md'])

    // Look at another file, then pick the same one again: its own tab comes
    // forward instead of a second beta tab being made.
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    await quickOpen()
    const again = screen.getByRole('dialog', { name: 'Open file' })
    const box2 = within(again).getByRole('combobox')
    fireEvent.change(box2, { target: { value: 'beta' } })
    await tick()
    fireEvent.keyDown(box2, { key: 'Enter' })
    await tick()
    expect(closedTabNames()).toEqual(['Close beta.md', 'Close a.md'])
    expect(screen.getByText('beta note')).toBeTruthy()
  })

  it('⌘P while editing keeps the text and does not switch to the preview; ⌘⇧V does', async () => {
    await start()
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    fireEvent.click(screen.getByText('E Edit'))
    await tick()
    const ta = screen.getByRole('textbox')
    ta.focus()
    fireEvent.change(ta, { target: { value: '# draft alpha' } })
    await tick()

    await quickOpen()
    expect(screen.getByRole('dialog', { name: 'Open file' })).toBeTruthy()
    expect(screen.getByRole('textbox').value).toBe('# draft alpha')
    await quickOpen()
    expect(screen.queryByRole('dialog', { name: 'Open file' })).toBeNull()

    // Still the editor, with the text.
    expect(screen.getByRole('textbox').value).toBe('# draft alpha')
    expect(screen.queryByText('draft alpha')).toBeNull()

    await press('v', { metaKey: true, shiftKey: true })
    // The preview renders the text; the editor is gone.
    expect(screen.getByText('draft alpha')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()

    await press('v', { metaKey: true, shiftKey: true })
    expect(screen.getByRole('textbox').value).toBe('# draft alpha')
  })
})

describe('showing the changed files with ⌘⇧D', () => {
  it('⌘⇧D shows the changed files with the tabs and unsaved text kept, and goes back on a second press', async () => {
    gitChanges({ 'a.md': 'modified', 'b.md': 'modified', 'c.md': 'modified' }, { 'a.md': 200, 'b.md': 100, 'c.md': 300 })
    await start()
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    fireEvent.click(screen.getByText('E Edit'))
    await tick()
    const ta = screen.getByRole('textbox')
    ta.focus()
    fireEvent.change(ta, { target: { value: 'draft alpha' } })
    await tick()
    const tabs = closedTabNames()

    await showChanged()
    await screen.findByText('Changed (3)')
    // Still there, as tabs, with the editor out of the way.
    expect(closedTabNames()).toEqual(tabs)
    expect(screen.queryByRole('textbox')).toBeNull()
    // The first row of the changed list has the focus.
    const first = changedRows()[0]
    expect(first.textContent).toContain('c.md')
    expect(document.activeElement).toBe(first)

    await showChanged()
    expect(screen.queryByText('Changed (3)')).toBeNull()
    expect(screen.getByRole('textbox').value).toBe('draft alpha')
    expect(closedTabNames()).toEqual(tabs)
  })

  it('⌥⌘↓ walks the changed files in the order shown, skips deleted ones and wraps around', async () => {
    gitChanges(
      { 'a.md': 'modified', 'b.md': 'modified', 'c.md': 'modified', 'gone.md': 'deleted' },
      { 'a.md': 200, 'b.md': 100, 'c.md': 300 },
    )
    await start()
    await screen.findByText('Changed (4)')

    // Times put c first even though its name is last.
    expect(rowNames(['a.md', 'b.md', 'c.md'])).toEqual(['c.md', 'a.md', 'b.md'])
    // The deleted file is shown, struck through, and never a stop.
    expect(screen.getByText('gone.md').style.textDecoration).toBe('line-through')

    await nextChange()
    await screen.findByText('charlie body')
    await nextChange()
    await screen.findByText('alpha body')
    await nextChange()
    await screen.findByText('bravo body')
    await nextChange()
    await screen.findByText('charlie body')
    expect(closedTabNames()).toHaveLength(3)
    expect(new Set(closedTabNames()).size).toBe(3)

    // Backwards wraps past the deleted one to the last shown.
    await prevChange()
    await screen.findByText('bravo body')
  })

  it('⌥⌘↓ from a diff opens the next file as a diff; from an editor it leaves the edits alone', async () => {
    gitChanges(
      { 'a.md': 'modified', 'b.js': 'modified', 'm.md': 'modified', 'd.md': 'modified' },
      { 'a.md': 400, 'b.js': 300, 'm.md': 200, 'd.md': 100 },
    )
    await start()
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    await screen.findByText('D Diff')
    fireEvent.click(screen.getByText('D Diff'))
    await tick()
    expect(screen.getByRole('button', { name: 'Inline' })).toBeTruthy()

    await nextChange()
    // The next changed file, still as a diff, after its content arrives.
    await waitFor(() => expect(api.gitDiff).toHaveBeenLastCalledWith('/cur/b.js'))
    await tick()
    expect(screen.getByRole('button', { name: 'Inline' })).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(closedTabNames()).toEqual(['Close a.md', 'Close b.js'])

    // A tab in the editor keeps its text while the walk moves on. The editor
    // also has its own ⌘↑/⌘↓ line moves on the same key: walking must not touch
    // the text.
    await openFromTree('m.md')
    await waitFor(() => expect(api.readFile).toHaveBeenCalledWith('/cur/m.md'))
    await tick()
    fireEvent.click(screen.getByText('E Edit'))
    await tick()
    const ta = screen.getByRole('textbox')
    ta.focus()
    ta.setSelectionRange(0, 0)
    await tick()
    expect(ta.value).toBe('alpha line\nbravo line')

    // The next changed file after m.md.
    await nextChange()
    await screen.findByText('delta body')

    fireEvent.click(within(explorerRoot()).getByText('m.md'))
    await tick()
    expect(screen.getByRole('textbox').value).toBe('alpha line\nbravo line')
  })

  it('⌘⇧D in a diff does not also toggle the split view', async () => {
    gitChanges({ 'a.md': 'modified' }, { 'a.md': 300 })
    await start()
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    await screen.findByText('D Diff')
    fireEvent.click(screen.getByText('D Diff'))
    await tick()
    const split = () => screen.queryByRole('button', { name: 'Split' })

    // The file finder owns the keys: ⌘⇧D behind it changes neither the panel
    // nor the diff's layout.
    await quickOpen()
    expect(screen.getByRole('dialog', { name: 'Open file' })).toBeTruthy()
    await showChanged()
    expect(screen.getByRole('dialog', { name: 'Open file' })).toBeTruthy()
    await quickOpen()
    expect(screen.queryByRole('dialog', { name: 'Open file' })).toBeNull()
    expect(screen.getByRole('button', { name: 'Inline' })).toBeTruthy()
    expect(split()).toBeNull()

    // Plain ⇧D is the toggle that does change it.
    await press('d', { shiftKey: true })
    expect(split()).toBeTruthy()
  })
})

describe('Esc, reopening and tab switching', () => {
  it('Esc goes search, edit, diff, then the file list, and never closes a tab', async () => {
    gitChanges({ 'a.md': 'modified' }, { 'a.md': 300 })
    await start()
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    const tabs = closedTabNames()

    await press('f', { metaKey: true })
    expect(screen.getByPlaceholderText('Search…')).toBeTruthy()
    await press('Escape')
    expect(screen.queryByPlaceholderText('Search…')).toBeNull()
    expect(closedTabNames()).toEqual(tabs)

    await press('e')
    expect(screen.getByRole('textbox')).toBeTruthy()
    await press('Escape')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByText('alpha body')).toBeTruthy()
    expect(closedTabNames()).toEqual(tabs)

    fireEvent.click(screen.getByText('D Diff'))
    await tick()
    expect(screen.getByRole('button', { name: 'Inline' })).toBeTruthy()
    await press('Escape')
    expect(screen.queryByRole('button', { name: 'Inline' })).toBeNull()
    expect(screen.getByText('alpha body')).toBeTruthy()
    expect(closedTabNames()).toEqual(tabs)

    await press('Escape')
    expect(explorerRoot().contains(document.activeElement)).toBe(true)
    expect(closedTabNames()).toEqual(tabs)

    // With the file list hidden, Esc leaves the focus where it is.
    const list = explorerRoot()
    await press('b', { metaKey: true })
    expect(list.closest('[style*="visibility"]').style.visibility).toBe('hidden')
    const before = document.activeElement
    await press('Escape')
    expect(document.activeElement).toBe(before)
  })

  it('⌘⇧T brings back closed tabs, newest first, skipping open and missing files', async () => {
    await start()
    // Closed oldest first: d, a, tmp — and a is open again, tmp is gone.
    await openFromTree('d.md'); await screen.findByText('delta body')
    await closeByLabel('d.md')
    await openFromTree('a.md'); await screen.findByText('alpha body')
    await closeByLabel('a.md')
    await openFromTree('a.md'); await screen.findByText('alpha body')
    await openFromTree('tmp.md'); await screen.findByText('temp body')
    await closeByLabel('tmp.md')
    files.delete('/cur/tmp.md')

    // tmp is gone from the disk and a is already open, so d comes back.
    await press('t', { metaKey: true, shiftKey: true })
    await screen.findByText('delta body')
    expect(closedTabNames()).toEqual(['Close a.md', 'Close d.md'])

    await closeByLabel('d.md')
    await closeByLabel('a.md')
    expect(closedTabNames()).toEqual([])

    // Newest first: a was closed before d, so d comes back first.
    await openFromTree('a.md'); await screen.findByText('alpha body')
    await closeByLabel('a.md')
    await openFromTree('d.md'); await screen.findByText('delta body')
    await closeByLabel('d.md')
    await press('t', { metaKey: true, shiftKey: true })
    await screen.findByText('delta body')
    expect(closedTabNames()).toEqual(['Close d.md'])
    await press('t', { metaKey: true, shiftKey: true })
    await screen.findByText('alpha body')
    expect(closedTabNames()).toEqual(['Close d.md', 'Close a.md'])
  })

  it('⌘⇧T keeps the closed tabs of each project apart', async () => {
    addProject('/cur')
    addProject('/other')
    dirs.add('/other')
    files.set('/other/x.md', '# ex body')
    await start()

    await openFromTree('a.md'); await screen.findByText('alpha body')
    await closeByLabel('a.md')
    expect(closedTabNames()).toEqual([])

    await press('2', { metaKey: true })
    await screen.findByLabelText('Switch project: other')
    await press('t', { metaKey: true, shiftKey: true })
    expect(closedTabNames()).toEqual([])
    expect(screen.queryByText('alpha body')).toBeNull()

    await press('1', { metaKey: true })
    await screen.findByLabelText('Switch project: cur')
    await press('t', { metaKey: true, shiftKey: true })
    await screen.findByText('alpha body')
    expect(closedTabNames()).toEqual(['Close a.md'])
  })

  it('⌃Tab moves between tabs, also from the editor', async () => {
    await start()
    await openFromTree('a.md'); await screen.findByText('alpha body')
    await openFromTree('b.md'); await screen.findByText('bravo body')

    await press('Tab', { ctrlKey: true })
    await screen.findByText('alpha body')
    await press('Tab', { ctrlKey: true, shiftKey: true })
    await screen.findByText('bravo body')

    fireEvent.click(screen.getByText('E Edit'))
    await tick()
    const ta = screen.getByRole('textbox')
    ta.focus()
    fireEvent.change(ta, { target: { value: 'line one' } })
    await tick()

    // The tab keys win over the editor's indent: no text is inserted.
    await press('Tab', { ctrlKey: true })
    await screen.findByText('alpha body')
    await press('Tab', { ctrlKey: true, shiftKey: true })
    expect(screen.getByRole('textbox').value).toBe('line one')
  })

  it('⌘F opens the search while the file list has the focus', async () => {
    await start()
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    const explorer = explorerRoot()
    act(() => explorer.focus())
    await tick()
    expect(explorer.contains(document.activeElement)).toBe(true)

    await press('f', { metaKey: true })
    const box = screen.getByPlaceholderText('Search…')
    expect(box).toBeTruthy()
    await tick()
    expect(document.activeElement).toBe(box)
  })
})

describe('keys that must stay quiet', () => {
  it('tree keys do nothing while the sidebar is hidden', async () => {
    await start()
    await openFromTree('a.md')
    await screen.findByText('alpha body')
    const explorer = explorerRoot()
    act(() => explorer.focus())
    await tick()
    await press('ArrowDown')

    await press('b', { metaKey: true })
    expect(explorer.closest('[style*="visibility"]').style.visibility).toBe('hidden')
    // The focus left the list for the file on screen.
    const viewer = screen.getByText('E Edit').closest('[tabindex="0"]')
    expect(viewer.contains(document.activeElement)).toBe(true)

    await press('Enter')
    expect(screen.queryByText('bravo body')).toBeNull()
    expect(closedTabNames()).toEqual(['Close a.md'])

    await press('a')
    expect(document.querySelector('input')).toBeNull()
    await press('r')
    expect(document.querySelector('input')).toBeNull()
    await press('d')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.deleteItem).not.toHaveBeenCalled()
    expect(closedTabNames()).toEqual(['Close a.md'])
  })

  it('⌘W does nothing to tabs or the window while a panel is open', async () => {
    await start()
    await openFromTree('a.md'); await screen.findByText('alpha body')
    await openFromTree('b.md'); await screen.findByText('bravo body')
    await openFromTree('c.md'); await screen.findByText('charlie body')
    await closeByLabel('c.md')
    const open = ['Close a.md', 'Close b.md']
    expect(closedTabNames()).toEqual(open)
    win.close.mockClear()
    win.destroy.mockClear()

    const panels = [
      ['o', { metaKey: true }, 'Switch project'],
      ['p', { metaKey: true }, 'Open file'],
      ['?', {}, 'Shortcuts and appearance'],
    ]
    for (const [key, opts, name] of panels) {
      await press(key, opts)
      expect(screen.getByRole('dialog', { name })).toBeTruthy()
      await closeTab()
      expect(screen.getByRole('dialog', { name })).toBeTruthy()
      expect(closedTabNames()).toEqual(open)
      // Tab keys stay with the panel, and no closed tab comes back.
      await press('Tab', { ctrlKey: true })
      expect(screen.getByText('bravo body')).toBeTruthy()
      expect(closedTabNames()).toEqual(open)
      await press('t', { metaKey: true, shiftKey: true })
      expect(closedTabNames()).toEqual(open)
      await press('Escape')
      expect(screen.queryByRole('dialog', { name })).toBeNull()
    }

    expect(win.close).not.toHaveBeenCalled()
    expect(win.destroy).not.toHaveBeenCalled()
  })
})
