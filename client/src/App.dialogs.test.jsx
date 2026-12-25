// @vitest-environment jsdom
// The moments text or a file can be lost, on the real screen: the save question,
// a file changed under an editor, deleting, and a file that can't be read.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, screen, fireEvent, act, cleanup, within } from '@testing-library/react'
import { computeAccessibleName } from 'dom-accessibility-api'
import * as api from './api'
import App from './App'

const win = vi.hoisted(() => ({ closeHandler: null, destroy: null }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTitle: vi.fn(), close: vi.fn(), destroy: () => win.destroy(),
    onCloseRequested: async (fn) => { win.closeHandler = fn; return () => {} },
    onFocusChanged: async () => () => {},
  }),
}))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0') }))
vi.mock('./api')
vi.mock('./components/Dashboard', () => ({ default: () => null }))

Element.prototype.scrollIntoView = () => {}

let disk, watchers, queue
const file = (path) => ({ name: path.split('/').pop(), path })
const A = '/r/a.md', B = '/r/b.md'

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  disk = new Map([[A, 'old a'], [B, 'old b']])
  queue = []
  watchers = []
  win.destroy = vi.fn()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn(() => Promise.resolve()) }, configurable: true })
  api.getRoot.mockResolvedValue('/r')
  api.takeOpenRequest.mockImplementation(async () => queue.shift() ?? null)
  api.onOpenRequested.mockResolvedValue(() => {})
  api.onFileChanged.mockImplementation(async (cb) => { watchers.push(cb); return () => {} })
  api.onLinkIndexReady.mockResolvedValue(() => {})
  api.readFile.mockImplementation(async (p) => {
    if (!disk.has(p)) throw 'File not found'
    if (disk.get(p) === null) throw 'Binary file'
    return { content: disk.get(p) }
  })
  api.writeFile.mockImplementation(async (p, c) => { disk.set(p, c) })
  api.deleteItem.mockImplementation(async (p) => { disk.delete(p) })
  api.listFiles.mockImplementation(async () => ({ currentPath: '/r', items: [...disk.keys()].sort().map(p => ({ ...file(p), isDirectory: false })) }))
  api.setRoot.mockResolvedValue()
  api.setUnsaved.mockResolvedValue()
  api.listAllFiles.mockResolvedValue({ rootPath: '/r', files: [] })
  api.gitStatus.mockResolvedValue({ isRepo: false })
  api.getBrokenLinks.mockResolvedValue([])
  api.getOrphanDocs.mockResolvedValue([])
  api.getGraphData.mockResolvedValue(null)
  api.getOutgoingLinks.mockResolvedValue([])
  api.getBacklinks.mockResolvedValue([])
})
afterEach(cleanup)

const tick = () => act(async () => { await new Promise(r => setTimeout(r, 40)) })
const press = async (key, opts) => { fireEvent.keyDown(document.activeElement || window, { key, ...opts }); await tick() }
const click = async (el) => { fireEvent.click(el); await tick() }
const button = (name) => screen.getByRole('button', { name })
// A button of the dialog; the header has its own Save.
const inDialog = (name) => within(screen.getByRole('dialog')).getByRole('button', { name })
const textarea = () => document.querySelector('textarea')
const type = async (value) => { fireEvent.change(textarea(), { target: { value } }); await tick() }
const change = async (path, content) => {
  if (content === undefined) disk.delete(path); else disk.set(path, content)
  await act(async () => { watchers.forEach(cb => cb({ paths: [path] })) }); await tick()
}
const open = async (...paths) => {
  queue.push({ project: null, files: (paths.length ? paths : [A]).map(file), failed: [] })
  render(<App />)
  await tick(); await tick()
}
const edit = async (value) => { await click(button('E Edit')); await type(value) }
const closeWindow = async () => { await act(async () => { await win.closeHandler({ preventDefault: vi.fn() }) }); await tick() }
const tab = (path) => click(document.querySelector(`[title="${path}"]`))
const line = () => screen.getAllByRole('status').find(el => el.textContent.startsWith('This file'))
const tree = () => screen.getByRole('tree', { name: 'Files' }).closest('[tabindex="0"]')
const focusTree = async () => { await act(async () => { tree().focus() }); await tick() }
const trash = () => press('Backspace', { metaKey: true })

describe('the save question', () => {
  it('names the one unsaved file and starts on Save', async () => {
    await open()
    await edit('mine')
    await closeWindow()
    expect(screen.getByRole('dialog', { name: 'Save changes to a.md?' })).toBeTruthy()
    expect(document.activeElement).toBe(inDialog('Save'))
  })

  it('lists several files, telling equal names apart by folder', async () => {
    disk = new Map([['/r/x/a.md', 'x'], ['/r/y/a.md', 'y'], [B, 'b']])
    await open('/r/x/a.md', '/r/y/a.md', B)
    for (const p of ['/r/x/a.md', '/r/y/a.md', B]) { await tab(p); await edit('mine') }
    await closeWindow()
    const box = screen.getByRole('dialog', { name: 'Save changes to 3 files?' })
    expect(within(box).getAllByRole('listitem').map(li => li.textContent)).toEqual(['a.mdx', 'a.mdy', 'b.md'])
    expect(within(box).getByRole('list').style.overflowY).toBe('auto')
  })

  it('takes ⌘S as Save and then does what was asked for', async () => {
    await open()
    await edit('mine')
    await closeWindow()
    await press('s', { metaKey: true })
    expect(disk.get(A)).toBe('mine')
    expect(win.destroy).toHaveBeenCalled()
  })

  it('stays in the app with the text when saving fails', async () => {
    await open()
    await edit('mine')
    api.writeFile.mockRejectedValue('disk full')
    await closeWindow()
    await press('s', { metaKey: true })
    expect(win.destroy).not.toHaveBeenCalled()
    expect(textarea().value).toBe('mine')
    expect(screen.getByRole('alert').textContent).toContain('disk full')
    // Back in the editor, not asked the same thing again.
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps Tab and ⇧Tab inside, and returns focus when closed', async () => {
    await open()
    await edit('mine')
    textarea().focus()
    await closeWindow()
    const walk = async (opts) => {
      const seen = []
      for (let i = 0; i < 3; i++) { await press('Tab', opts); seen.push(document.activeElement.textContent) }
      return seen
    }
    expect(await walk()).toEqual(['Discard', 'Cancel', 'Save'])
    expect(await walk({ shiftKey: true })).toEqual(['Cancel', 'Discard', 'Save'])
    document.activeElement.blur()
    await press('Tab')
    expect(document.activeElement).toBe(inDialog('Save'))
    await press('Escape')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(textarea())
  })

  it('keeps Tab inside a yes-or-no question too', async () => {
    await open()
    await focusTree()
    await trash()
    expect(document.activeElement).toBe(button('Cancel'))
    await press('Tab')
    expect(document.activeElement).toBe(button('Move to Trash'))
    await press('Tab', { shiftKey: true })
    expect(document.activeElement).toBe(button('Cancel'))
    await press('s', { metaKey: true })
    expect(screen.getByRole('alertdialog')).toBeTruthy()
  })

  it('is not answered by a key that was already held down', async () => {
    await open()
    await edit('mine')
    await closeWindow()
    // false: the default, which is what presses a focused button, was prevented.
    expect(fireEvent.keyDown(inDialog('Save'), { key: 'Enter', repeat: true })).toBe(false)
    expect(fireEvent.keyDown(inDialog('Save'), { key: ' ', repeat: true })).toBe(false)
    await press('s', { metaKey: true, repeat: true })
    await press('Escape', { repeat: true })
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(disk.get(A)).toBe('old a')
    expect(fireEvent.keyDown(inDialog('Save'), { key: 'Enter' })).toBe(true)
  })
})

describe('a file changed on disk under an editor', () => {
  const editThenChange = async () => {
    await open()
    await edit('mine')
    await change(A, 'theirs')
  }

  it('says so on its own line, and Load from disk asks once before dropping text', async () => {
    await editThenChange()
    expect(line().textContent).toBe('This file changed on disk. Your edits are not saved.Load from disk')
    await click(button('Load from disk'))
    expect(screen.getAllByRole('alertdialog')).toHaveLength(1)
    await click(button('Cancel'))
    expect(textarea().value).toBe('mine')
    await click(button('Load from disk'))
    await click(button('Discard edits'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(textarea().value).toBe('theirs')
    expect(line()).toBeUndefined()
  })

  it('loads at once when the text is as it was', async () => {
    await editThenChange()
    await type('old a')
    expect(line().textContent).toBe('This file changed on disk.Load from disk')
    await click(button('Load from disk'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(textarea().value).toBe('theirs')
  })

  it('no longer answers to L', async () => {
    await editThenChange()
    await act(async () => { textarea().parentElement.closest('[tabindex="0"]').focus() })
    await tick()
    document.activeElement.blur()
    for (const key of ['l', 'ㅣ']) fireEvent.keyDown(window, { key })
    await tick()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(textarea().value).toBe('mine')
  })

  it('says a deleted file is gone and offers nothing to load', async () => {
    await open()
    await edit('mine')
    await change(A)
    expect(line().textContent).toBe('This file was deleted or moved. Your edits are not saved.')
    expect(screen.queryByRole('button', { name: 'Load from disk' })).toBeNull()
  })
})

describe('deleting from the file list', () => {
  it('takes ⌘⌫ and not D', async () => {
    await open()
    await focusTree()
    await press('d'); await press('D'); await press('ㅇ'); await press('Backspace')
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await trash()
    expect(screen.getByRole('alertdialog').textContent).toContain('Move a.md to Trash?')
    await click(button('Move to Trash'))
    expect(api.deleteItem).toHaveBeenCalledWith(A)
  })

  it('does not listen in the name field, under a list or dialog, or to a held key', async () => {
    await open()
    await focusTree()
    await press('r')
    await trash()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await press('Escape')
    await focusTree()
    await press('Backspace', { metaKey: true, repeat: true })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await press('p', { metaKey: true })
    fireEvent.keyDown(window, { key: 'Backspace', metaKey: true })
    await tick()
    expect(screen.queryByRole('alertdialog')).toBeNull()
    await press('p', { metaKey: true })
    await focusTree()
    await trash()
    fireEvent.keyDown(window, { key: 'Backspace', metaKey: true })
    await tick()
    await click(button('Cancel'))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(api.deleteItem).not.toHaveBeenCalled()
  })

  it('leaves ⌘⌫ to a text field', async () => {
    await open()
    await focusTree()
    const field = document.body.appendChild(document.createElement('input'))
    fireEvent.keyDown(field, { key: 'Backspace', metaKey: true })
    await tick()
    field.remove()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })
})

describe('a file that cannot be read', () => {
  beforeEach(() => {
    disk.set(A, null)
    api.gitStatus.mockResolvedValue({ isRepo: true, branch: 'main', files: { 'a.md': 'modified' } })
  })
  const noTextActions = () => {
    for (const name of ['Copy', 'E Edit', 'D Diff', 'Save']) expect(screen.queryByRole('button', { name })).toBeNull()
    // The status bar offers no reading keys and counts no lines.
    expect(document.body.textContent).not.toMatch(/\d+ lines?\b|EEdit|⌘FSearch/)
  }

  it('has its own screen with the name, the reason and two buttons', async () => {
    await open()
    expect(screen.getByText('Binary file — not displayed.')).toBeTruthy()
    expect(button('Try again')).toBeTruthy()
    await click(button('Copy path'))
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(A)
    noTextActions()
    await press('d'); await press('e'); await press('f', { metaKey: true })
    expect(button('Try again')).toBeTruthy()
    expect(textarea()).toBeNull()
    expect(document.querySelector('input')).toBeNull()
  })

  it('shows the text after Try again', async () => {
    await open()
    disk.set(A, 'readable now')
    await click(button('Try again'))
    expect(screen.getByText('readable now')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    expect(button('E Edit')).toBeTruthy()
    expect(document.body.textContent).toContain('1 line')
  })

  it('shows the text by itself when the file becomes readable', async () => {
    await open()
    await change(A, 'readable now')
    expect(screen.getByText('readable now')).toBeTruthy()
  })
})

describe('notices', () => {
  const noticeFor = (text) => screen.getByText(text).closest('[role]')

  it('shows a copy as a quiet status and a failed copy as an alert', async () => {
    await open()
    await focusTree()
    fireEvent.keyDown(window, { key: 'c' })
    await tick()
    const info = noticeFor('Path copied')
    expect(info.getAttribute('role')).toBe('status')
    expect(info.style.border).toContain('var(--border)')
    navigator.clipboard.writeText.mockRejectedValue('denied')
    fireEvent.keyDown(window, { key: 'c' })
    await tick()
    const alert = noticeFor("Couldn't copy the path.")
    expect(alert.getAttribute('role')).toBe('alert')
    expect(alert.style.border).toContain('var(--error)')
  })

  it('starts the copy notice over on a second copy and leaves an error up', async () => {
    await open()
    await focusTree()
    vi.useFakeTimers()
    try {
      fireEvent.keyDown(window, { key: 'c' })
      await act(async () => { await Promise.resolve() })
      expect(screen.getByText('Path copied')).toBeTruthy()
      await act(async () => { vi.advanceTimersByTime(2000) })
      fireEvent.keyDown(window, { key: 'c' })
      await act(async () => { await Promise.resolve() })
      await act(async () => { vi.advanceTimersByTime(1500) })  // 3.5s after the first copy
      expect(screen.getByText('Path copied')).toBeTruthy()
      await act(async () => { vi.advanceTimersByTime(1100) })  // 4.6s after the first copy
      expect(screen.queryByText('Path copied')).toBeNull()
      navigator.clipboard.writeText.mockRejectedValue('denied')
      fireEvent.keyDown(window, { key: 'c' })
      await act(async () => { await Promise.resolve() })
      expect(screen.getByText("Couldn't copy the path.")).toBeTruthy()
      await act(async () => { vi.advanceTimersByTime(4000) })
      expect(screen.getByText("Couldn't copy the path.")).toBeTruthy()
    } finally {
      vi.useRealTimers()
    }
  })
})

describe('pressable controls', () => {
  it('gives every button on the screen a name that can be spoken', async () => {
    await open()
    const check = () => {
      const buttons = screen.getAllByRole('button')
      expect(buttons.length).toBeGreaterThan(0)
      for (const b of buttons) expect(computeAccessibleName(b), b.outerHTML).toMatch(/\p{L}/u)
    }
    check()                                   // sidebar, tab bar and viewer header
    await click(button('E Edit'))
    check()                                   // Save and Exit in the header
    await click(button('Exit'))
    await press('quickOpen'); await tick()
    check()                                   // file finder
    await press('escape'); await tick()
    await press('help'); await tick()
    check()                                   // shortcuts panel
    await press('escape'); await tick()
    fireEvent.contextMenu(screen.getByRole('treeitem', { name: /a\.md/ }), { clientX: 60, clientY: 60 })
    check()                                   // explorer menu
  })
})
