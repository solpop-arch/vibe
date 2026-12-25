// @vitest-environment jsdom
// Losing text, or showing a state that isn't true. A fake disk stands in for Rust.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import * as api from './api'
import App from './App'

const win = vi.hoisted(() => ({ closeHandler: null, focusHandler: null, destroy: null, close: null }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTitle: vi.fn(),
    close: () => win.close(),
    destroy: () => win.destroy(),
    onCloseRequested: async (fn) => { win.closeHandler = fn; return () => {} },
    onFocusChanged: async (fn) => { win.focusHandler = fn; return () => {} },
  }),
}))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0') }))
vi.mock('./api')
// The real explorer (delete, rename) with its change markers made readable.
vi.mock('./components/FileExplorer', async (importOriginal) => {
  const Real = (await importOriginal()).default
  return { default: (p) => <><div data-testid="pulse">{[...p.changedFiles].join(',')}</div><Real {...p} /></> }
})
vi.mock('./components/Dashboard', () => ({ default: ({ recentChanges }) => <div data-testid="recent">{recentChanges.map(r => r.path).join(',')}</div> }))
vi.mock('./components/TabBar', () => ({
  default: ({ tabs, onSelect, onClose }) => (
    <div>{tabs.map(t => (
      <span key={t.id}>
        <button onClick={() => onSelect(t.id)}>tab {t.file.name}</button>
        <button onClick={() => onClose(t.id)}>x {t.file.name}</button>
      </span>
    ))}</div>
  ),
}))
let typed
vi.mock('./components/FileViewer', () => ({
  default: (p) => (
    <div>
      <div data-testid="shown">{p.selectedFile.path}</div>
      <div data-testid="content">{p.isEditing ? p.editContent : p.content}</div>
      <div data-testid="editing">{String(p.isEditing)}</div>
      <div data-testid="flag">{String(p.externallyChanged)}</div>
      <button onClick={p.onEnterEdit}>edit</button>
      <button onClick={() => p.onEditContentChange(typed)}>type</button>
      <button onClick={p.onSave}>do-save</button>
      <button onClick={p.onExitEdit}>exit-edit</button>
      <button onClick={p.onReload}>reload</button>
      <button onClick={() => p.onLinkOpen({ name: 'b.md', path: '/cur/b.md' })}>link-b</button>
      <button onClick={() => p.onViewTaskToggle?.(p.content.replace('[ ]', '[x]'), 1)}>tick-1</button>
      <button onClick={() => p.onViewTaskToggle?.(p.content.split('\n').map((l, i) => i === 1 ? l.replace('[ ]', '[x]') : l).join('\n'), 2)}>tick-2</button>
    </div>
  ),
}))

let disk, changed, queue, notify
const file = (path) => ({ name: path.split('/').pop(), path })
const A = '/cur/a.md', B = '/cur/b.md'
const DIALOG = /^Save changes to /

beforeEach(() => {
  vi.resetAllMocks()
  typed = 'typed'
  disk = new Map([[A, 'old a'], [B, 'old b']])
  queue = []
  win.closeHandler = null
  win.destroy = vi.fn()
  win.close = vi.fn()
  api.getRoot.mockResolvedValue('/cur')
  api.takeOpenRequest.mockImplementation(async () => queue.shift() ?? null)
  api.onOpenRequested.mockImplementation(async (cb) => { notify = cb; return () => {} })
  api.onFileChanged.mockImplementation(async (cb) => { changed = cb; return () => {} })
  api.onLinkIndexReady.mockResolvedValue(() => {})
  api.readFile.mockImplementation(async (p) => {
    if (!disk.has(p)) throw 'Access denied: path escapes project root'
    if (disk.get(p) === null) throw 'Binary file'
    return { content: disk.get(p) }
  })
  api.writeFile.mockImplementation(async (p, c) => { disk.set(p, c) })
  api.deleteItem.mockImplementation(async (p) => { disk.delete(p) })
  api.renameItem.mockImplementation(async (from, to) => { disk.set(to, disk.get(from)); disk.delete(from) })
  api.listFiles.mockImplementation(async () => ({ currentPath: '/cur', items: [...disk.keys()].sort().map(p => ({ ...file(p), isDirectory: false })) }))
  api.setRoot.mockResolvedValue()
  api.openExternal.mockResolvedValue()
  api.setUnsaved.mockResolvedValue()
  api.listAllFiles.mockResolvedValue({ rootPath: '/cur', files: [] })
  api.gitStatus.mockResolvedValue({ isRepo: false })
  api.getBrokenLinks.mockResolvedValue([])
  api.getOrphanDocs.mockResolvedValue([])
  api.getGraphData.mockResolvedValue(null)
})

const text = (id) => screen.getByTestId(id).textContent
const tick = () => act(async () => { await new Promise(r => setTimeout(r, 20)) })
const click = async (label) => { fireEvent.click(screen.getByText(label)); await tick() }
const emit = async (...paths) => { await act(async () => { changed({ paths }) }); await tick() }
const press = async (key, opts) => { fireEvent.keyDown(document.activeElement || window, { key, ...opts }); await tick() }
const dialog = () => screen.queryByText(DIALOG)
const asked = () => screen.queryByRole('alertdialog')
const button = (name) => screen.getByRole('button', { name })
const clickButton = async (name) => { fireEvent.click(button(name)); await tick() }

async function start(...paths) {
  queue.push({ project: null, files: (paths.length ? paths : [A]).map(file), failed: [] })
  render(<App />)
  await waitFor(() => expect(text('content')).not.toBe(''))
  await tick()
}
const editAndType = async (value = 'typed') => { typed = value; await click('edit'); await click('type') }

describe('S1 own saves are not external changes', () => {
  it('stays quiet when the watcher reports what was just saved', async () => {
    api.listAllFiles.mockResolvedValue({ rootPath: '/cur', files: [{ ...file(A), modifiedMs: 1 }, { ...file(B), modifiedMs: 1 }] })
    await start()
    await editAndType()
    await click('do-save')
    await emit(A, '/cur/.a.md.tmp.1')
    expect(text('flag')).toBe('false')
    expect(text('pulse')).not.toContain(A)
    await click('exit-edit')
    await click('x a.md')
    // The dashboard reloads its own list two seconds after a change.
    await act(async () => { await new Promise(r => setTimeout(r, 2100)) })
    expect(text('recent')).toContain(B)
    expect(text('recent')).not.toContain(A)
  })

  it('flags a real change right after a save', async () => {
    await start()
    await editAndType('mine')
    await click('do-save')
    typed = 'mine again'
    await click('type')
    disk.set(A, 'theirs')
    await emit(A)
    expect(text('flag')).toBe('true')
    expect(text('pulse')).toContain(A)
    expect(text('content')).toBe('mine again')
  })

  it('is not confused by late notifications between quick saves', async () => {
    let release
    await start()
    await editAndType('one')
    await click('do-save')
    // A read of the first version that answers only after the second save.
    api.readFile.mockImplementationOnce(() => new Promise(r => { release = () => r({ content: 'one' }) }))
    await emit(A)
    await editAndType('two')
    await click('do-save')
    await act(async () => { release() })
    await tick()
    await emit(A)
    expect(text('flag')).toBe('false')
    await click('exit-edit')
    expect(text('content')).toBe('two')
  })

  it('keeps both of two quick checkbox saves and stays quiet', async () => {
    disk.set(A, '- [ ] x\n- [ ] y')
    await start()
    fireEvent.click(screen.getByText('tick-1'))
    fireEvent.click(screen.getByText('tick-2'))
    await tick()
    await emit(A)
    expect(disk.get(A)).toBe('- [x] x\n- [x] y')
    expect(text('flag')).toBe('false')
    expect(text('pulse')).not.toContain(A)
  })
})

describe('S2 tabs behind the front one', () => {
  async function editBehind() {
    await start(B, A)
    await editAndType('mine')
    await click('tab b.md')
  }

  it('flags an edited background tab, keeps its text and asks on save', async () => {
    await editBehind()
    disk.set(A, 'theirs')
    await emit(A)
    await click('tab a.md')
    expect(text('flag')).toBe('true')
    expect(text('content')).toBe('mine')
    await click('do-save')
    expect(asked()).not.toBeNull()
    await click('Cancel')
    expect(disk.get(A)).toBe('theirs')
  })

  it('shows new content in a tab that is not being edited', async () => {
    await start(B, A)
    disk.set(B, 'theirs')
    await emit(B)
    await click('tab b.md')
    expect(text('content')).toBe('theirs')
  })

  it('keeps the edit when the file is deleted outside', async () => {
    await editBehind()
    disk.delete(A)
    await emit(A)
    await click('tab a.md')
    expect(text('content')).toBe('mine')
    expect(text('flag')).toBe('true')
  })
})

describe('S3 wait for the overwrite confirmation', () => {
  it('does not write while the answer is pending or after a no', async () => {
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await emit(A)
    await click('do-save')
    expect(api.writeFile).not.toHaveBeenCalled()
    await click('Cancel')
    expect(api.writeFile).not.toHaveBeenCalled()
  })

  it('checks the disk before saving even without a notification', async () => {
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await click('do-save')
    expect(asked()).not.toBeNull()
    expect(disk.get(A)).toBe('theirs')
  })

  it('writes after a yes and clears the badge', async () => {
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await emit(A)
    await click('do-save')
    await click('Overwrite')
    expect(disk.get(A)).toBe('typed')
    expect(text('flag')).toBe('false')
  })
})

describe('S4 a read error is not file content', () => {
  it('cannot be edited, ticked or saved', async () => {
    disk.set(A, null)
    await start()
    await click('edit')
    expect(text('editing')).toBe('false')
    await click('tick-1')
    await click('do-save')
    expect(api.writeFile).not.toHaveBeenCalled()
  })
})

describe('S5 leaving with unsaved tabs', () => {
  beforeEach(() => localStorage.setItem('vibe-projects', JSON.stringify([{ path: '/cur', name: 'cur' }, { path: '/other', name: 'other' }])))

  async function unsavedBehind() {
    await start(B, A)
    await editAndType('mine')
    await click('tab b.md')
  }
  const requestClose = async () => {
    const event = { preventDefault: vi.fn() }
    await act(async () => { await win.closeHandler(event) })
    await tick()
    return event.preventDefault.mock.calls.length > 0
  }

  it('asks before switching projects', async () => {
    await unsavedBehind()
    await press('2', { metaKey: true })
    expect(dialog()).not.toBeNull()
    expect(api.setRoot).not.toHaveBeenCalled()
    await click('Discard')
    expect(api.setRoot).toHaveBeenCalledWith('/other')
  })

  it('asks before closing the window, and closes after saving', async () => {
    await unsavedBehind()
    expect(await requestClose()).toBe(true)
    expect(dialog()).not.toBeNull()
    await clickButton('Save')
    expect(disk.get(A)).toBe('mine')
    expect(win.destroy).toHaveBeenCalled()
  })

  it('closes at once when nothing is unsaved', async () => {
    await start()
    expect(await requestClose()).toBe(false)
  })

  it('keeps a close request that arrives while another dialog is up', async () => {
    await unsavedBehind()
    await press('2', { metaKey: true })
    expect(await requestClose()).toBe(true)
    await click('Cancel')
    expect(api.setRoot).not.toHaveBeenCalled()
    // The close request still gets its own answer.
    expect(dialog()).not.toBeNull()
    expect(win.destroy).not.toHaveBeenCalled()
  })

  it('neither closes nor switches when saving fails', async () => {
    await unsavedBehind()
    api.writeFile.mockRejectedValue('disk full')
    await requestClose()
    await clickButton('Save')
    expect(win.destroy).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('disk full')
  })

  it('keeps the tab when saving from the close-tab dialog fails', async () => {
    await start()
    await editAndType()
    api.writeFile.mockRejectedValue('disk full')
    await click('x a.md')
    await clickButton('Save')
    expect(text('content')).toBe('typed')
  })
})

describe('S6, S7 failures are shown in English', () => {
  it('reports a failed save', async () => {
    await start()
    await editAndType()
    api.writeFile.mockRejectedValue('disk full')
    await click('do-save')
    const alert = screen.getByRole('alert').textContent
    expect(alert).toMatch(/Couldn't save.*disk full/)
    expect(alert).not.toMatch(/[가-힣]/)
  })

  it('reports a failed checkbox save', async () => {
    disk.set(A, '- [ ] x')
    await start()
    api.writeFile.mockRejectedValue('disk full')
    await click('tick-1')
    expect(screen.getByRole('alert').textContent).toContain('disk full')
  })
})

describe('S12 reload and clean editors', () => {
  async function dirtyAndChanged() {
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await emit(A)
  }

  it('asks before a reload throws edits away', async () => {
    await dirtyAndChanged()
    await click('reload')
    expect(asked()).not.toBeNull()
    await click('Cancel')
    expect(text('content')).toBe('typed')
    expect(text('flag')).toBe('true')
  })

  it('replaces the editor text after a yes', async () => {
    await dirtyAndChanged()
    await click('reload')
    await click('Discard edits')
    expect(text('content')).toBe('theirs')
    expect(text('flag')).toBe('false')
  })

  it('carries an outside change into an untouched editor', async () => {
    await start()
    await click('edit')
    disk.set(A, 'theirs')
    await emit(A)
    expect(text('content')).toBe('theirs')
    expect(text('flag')).toBe('false')
  })
})

describe('S13 saving and markers', () => {
  it('writes nothing when nothing was edited', async () => {
    await start()
    await click('edit')
    await click('do-save')
    expect(api.writeFile).not.toHaveBeenCalled()
  })

  it('does not enter edit mode while loading', async () => {
    let release
    await start()
    api.readFile.mockImplementationOnce(() => new Promise(r => { release = r }))
    queue.push({ project: null, files: [file(B)], failed: [] })
    await act(async () => { await notify() })
    await click('edit')
    expect(text('editing')).toBe('false')
    await act(async () => { release({ content: 'old b' }) })
  })

  it('saves with Cmd+S when no text area has the focus (preview)', async () => {
    await start()
    await editAndType()
    await press('s', { metaKey: true })
    expect(disk.get(A)).toBe('typed')
  })

  it('clears the change marker when its tab is shown', async () => {
    await start(B, A)
    disk.set(B, 'theirs')
    await emit(B)
    expect(text('pulse')).toContain(B)
    await click('tab b.md')
    expect(text('pulse')).not.toContain(B)
  })
})

// The explorer selects the file shown in the viewer.
const TRASH = ['Backspace', { metaKey: true }]
const explorerKey = async (key, opts) => {
  const explorer = screen.getByRole('tree', { name: 'Files' }).closest('[tabindex="0"]')
  await act(async () => { explorer.focus() })
  await tick()
  await press(key, opts)
}
const renameTo = async (name) => {
  await explorerKey('r')
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: name } })
  fireEvent.submit(input.closest('form'))
  await tick()
}

describe('S14 deleting and renaming open files', () => {
  it('closes the tab of a deleted file', async () => {
    await start(B, A)
    await explorerKey(...TRASH)
    await click('Move to Trash')
    expect(screen.queryByText('tab a.md')).toBeNull()
    expect(screen.getByText('tab b.md')).not.toBeNull()
  })

  it('moves the tab of a renamed file', async () => {
    await start()
    await renameTo('c.md')
    expect(screen.getByText('tab c.md')).not.toBeNull()
    expect(text('shown')).toBe('/cur/c.md')
    expect(text('content')).toBe('old a')
  })

  it('asks about unsaved text before deleting, and cancel keeps the file', async () => {
    await start()
    await editAndType()
    await explorerKey(...TRASH)
    await click('Move to Trash')
    expect(dialog()).not.toBeNull()
    await click('Cancel')
    expect(api.deleteItem).not.toHaveBeenCalled()
    expect(text('content')).toBe('typed')
  })

  it('asks before renaming; saving carries the text to the new name', async () => {
    await start()
    await editAndType()
    await renameTo('c.md')
    expect(dialog()).not.toBeNull()
    expect(api.renameItem).not.toHaveBeenCalled()
    await clickButton('Save')
    expect(disk.get('/cur/c.md')).toBe('typed')
    expect(text('shown')).toBe('/cur/c.md')
  })
})

describe('S15 the dialog holds the keyboard', () => {
  async function openDialog() {
    await start()
    await editAndType()
    const origin = screen.getByText('x a.md')
    origin.focus()
    await click('x a.md')
    return origin
  }

  it('takes focus, ignores shortcuts and returns focus after Escape', async () => {
    const origin = await openDialog()
    const box = screen.getByRole('dialog')
    expect(box.contains(document.activeElement)).toBe(true)
    const theme = document.documentElement.getAttribute('data-theme')
    await press('l', { metaKey: true, shiftKey: true })
    expect(document.documentElement.getAttribute('data-theme')).toBe(theme)
    await press('w', { metaKey: true })
    await press('Escape')
    expect(dialog()).toBeNull()
    expect(text('content')).toBe('typed')
    expect(document.activeElement).toBe(origin)
  })
})

describe('S16 help link', () => {
  it('opens GitHub through the OS', async () => {
    await start()
    await clickButton('Shortcuts and appearance')
    fireEvent.click(screen.getByRole('link', { name: 'GitHub ↗' }))
    await tick()
    expect(api.openExternal).toHaveBeenCalledWith('https://github.com/solpop-arch/vibe')
  })
})

describe('S5 a second request while one is being saved', () => {
  it('waits instead of replacing it', async () => {
    localStorage.setItem('vibe-projects', JSON.stringify([{ path: '/cur', name: 'cur' }, { path: '/other', name: 'other' }]))
    let release
    await start()
    await editAndType('mine')
    api.writeFile.mockImplementationOnce((p, c) => new Promise(r => { release = () => { disk.set(p, c); r() } }))
    const event = { preventDefault: vi.fn() }
    await press('2', { metaKey: true })
    await clickButton('Save')
    await act(async () => { await win.closeHandler(event) })
    expect(event.preventDefault).toHaveBeenCalled()
    expect(win.destroy).not.toHaveBeenCalled()
    await act(async () => { release() })
    await tick()
    expect(api.setRoot).toHaveBeenCalledWith('/other')
    expect(win.destroy).toHaveBeenCalled()
  })
})

// Holds back the next call of a mocked api function until release() is called.
const hold = (fn) => {
  const gate = {}
  const real = fn.getMockImplementation()
  fn.mockImplementationOnce((...args) => new Promise((resolve, reject) => {
    gate.release = async () => { await act(async () => { await real(...args).then(resolve, reject) }); await tick() }
    gate.fail = async (e) => { await act(async () => { reject(e) }); await tick() }
  }))
  return gate
}
const twoProjects = () => localStorage.setItem('vibe-projects', JSON.stringify([{ path: '/cur', name: 'cur' }, { path: '/other', name: 'other' }]))
const type = async (value) => { typed = value; await click('type') }
const focus = async () => { await act(async () => { win.focusHandler({ payload: true }) }); await tick() }
const closeWindow = async () => { await act(async () => { await win.closeHandler({ preventDefault: vi.fn() }) }); await tick() }

describe('R1 late reads and writes', () => {
  beforeEach(twoProjects)

  it('a: drops a read that arrives after the tab moved to another file', async () => {
    queue.push({ project: null, files: [file(A)], failed: [] })
    const read = hold(api.readFile)
    render(<App />)
    await tick()
    await click('link-b')
    await read.release()
    expect(text('shown')).toBe(B)
    expect(text('content')).toBe('old b')
  })

  it('b: asks again when text was typed while the dialog was saving', async () => {
    await start()
    await editAndType('one')
    const write = hold(api.writeFile)
    await closeWindow()
    await clickButton('Save')
    await type('two')
    await write.release()
    expect(dialog()).not.toBeNull()
    expect(win.destroy).not.toHaveBeenCalled()
  })

  it('c: keeps text typed during a save in the editor', async () => {
    await start()
    await editAndType('one')
    const write = hold(api.writeFile)
    await click('do-save')
    await type('two')
    await write.release()
    expect(disk.get(A)).toBe('one')
    expect(text('content')).toBe('two')
  })

  it('d: writes what is in the editor after the overwrite answer', async () => {
    await start()
    await editAndType('one')
    disk.set(A, 'theirs')
    await click('do-save')
    await type('two')
    await click('Overwrite')
    expect(disk.get(A)).toBe('two')
  })

  it('e: switches projects only after a pending write', async () => {
    disk.set(A, '- [ ] x')
    await start()
    const write = hold(api.writeFile)
    await click('tick-1')
    await press('2', { metaKey: true })
    expect(api.setRoot).not.toHaveBeenCalled()
    await write.release()
    expect(api.setRoot).toHaveBeenCalledWith('/other')
  })

  it('f: deletes only after a pending write', async () => {
    disk.set(A, '- [ ] x')
    await start()
    const write = hold(api.writeFile)
    await click('tick-1')
    await explorerKey(...TRASH)
    await click('Move to Trash')
    expect(api.deleteItem).not.toHaveBeenCalled()
    await write.release()
    expect(api.deleteItem).toHaveBeenCalledWith(A)
    expect(disk.has(A)).toBe(false)
  })
})

describe('R1 open requests around the dialog', () => {
  const request = () => ({ project: null, files: [file(B)], failed: [] })

  it('g: keeps a request that was being fetched when the dialog opened', async () => {
    await start()
    await editAndType()
    const take = hold(api.takeOpenRequest)
    queue.push(request())
    await act(async () => { notify() })
    await click('x a.md')
    await take.release()
    expect(screen.queryByText('tab b.md')).toBeNull()
    await click('Cancel')
    expect(screen.queryByText('tab b.md')).not.toBeNull()
  })

  it('h: picks up a request that arrived while the dialog was up', async () => {
    await start()
    await editAndType()
    await click('x a.md')
    queue.push(request())
    await act(async () => { notify() })
    await tick()
    expect(screen.queryByText('tab b.md')).toBeNull()
    await click('Cancel')
    expect(screen.queryByText('tab b.md')).not.toBeNull()
  })
})

describe('R1 renaming', () => {
  it('i: drops the edits after Discard', async () => {
    await start()
    await editAndType()
    await renameTo('c.md')
    await click('Discard')
    expect(text('editing')).toBe('false')
    expect(text('content')).toBe('old a')
    expect(disk.get('/cur/c.md')).toBe('old a')
  })

  it('j: remembers what a closed file held under its new name', async () => {
    await start(B, A)
    await click('x b.md')
    await explorerKey('ArrowDown')
    await renameTo('c.md')
    const later = vi.spyOn(Date, 'now').mockReturnValue(Date.now() + 60000)
    await emit('/cur/c.md')
    later.mockRestore()
    expect(text('pulse')).not.toContain('/cur/c.md')
  })
})

describe('R3 quit without the window', () => {
  it('tells Rust whether anything is unsaved', async () => {
    await start()
    expect(api.setUnsaved).toHaveBeenLastCalledWith(false)
    await editAndType()
    expect(api.setUnsaved).toHaveBeenLastCalledWith(true)
    await click('do-save')
    expect(api.setUnsaved).toHaveBeenLastCalledWith(false)
  })
})

describe('R4 a tab that changed while save was reading', () => {
  it('writes nothing after the edits were discarded for another file', async () => {
    await start()
    await editAndType('mine')
    const read = hold(api.readFile)
    await click('do-save')
    await click('link-b')
    await click('Discard')
    await read.release()
    expect(api.writeFile).not.toHaveBeenCalled()
    expect(disk.get(A)).toBe('old a')
  })

  it('writes nothing after the editor was closed with Discard', async () => {
    await start()
    await editAndType('mine')
    const read = hold(api.readFile)
    await click('do-save')
    await click('exit-edit')
    await click('Discard')
    await read.release()
    expect(api.writeFile).not.toHaveBeenCalled()
  })
})

describe('R5 coming back to the window', () => {
  it('compares open tabs with the disk and leaves edits alone', async () => {
    await start(B, A)
    await editAndType('mine')
    disk.set(A, 'theirs a')
    disk.set(B, 'theirs b')
    await focus()
    expect(text('content')).toBe('mine')
    expect(text('flag')).toBe('true')
    await click('tab b.md')
    expect(text('content')).toBe('theirs b')
  })

  it('marks nothing when nothing changed, even for an unreadable file', async () => {
    disk.set(B, null)
    await start(B, A)
    await focus()
    expect(text('pulse')).toBe('')
  })
})

describe('R6 slow answers from the previous project', () => {
  it('are not shown in the new one', async () => {
    twoProjects()
    api.listAllFiles.mockResolvedValue({ rootPath: '/cur', files: [{ ...file(B), modifiedMs: 1 }] })
    let late
    api.listAllFiles.mockImplementationOnce(() => new Promise(r => { late = r }))
    await start()
    api.listAllFiles.mockResolvedValue({ rootPath: '/other', files: [] })
    await press('2', { metaKey: true })
    await act(async () => { late({ rootPath: '/cur', files: [{ ...file(B), modifiedMs: 1 }] }) })
    expect(screen.queryByTestId('recent')?.textContent ?? '').not.toContain(B)
  })
})

describe('R7 editing while a checkbox is being saved', () => {
  beforeEach(() => disk.set(A, '- [ ] x'))

  it('keeps the tick in an untouched editor', async () => {
    await start()
    const write = hold(api.writeFile)
    await click('tick-1')
    await click('edit')
    await write.release()
    expect(text('content')).toBe('- [x] x')
    await click('do-save')
    expect(disk.get(A)).toBe('- [x] x')
  })

  it('asks before typed text overwrites the tick', async () => {
    await start()
    const write = hold(api.writeFile)
    await click('tick-1')
    await click('edit')
    await type('- [ ] x\nmore')
    await write.release()
    await click('do-save')
    expect(asked()).not.toBeNull()
    expect(disk.get(A)).toBe('- [x] x')
  })
})

describe('R8 own deletes and renames are not changes', () => {
  it('stays quiet about a deleted file', async () => {
    await start()
    await explorerKey(...TRASH)
    await click('Move to Trash')
    await emit(A)
    expect(text('pulse')).not.toContain(A)
    expect(screen.getByTestId('recent').textContent).not.toContain(A)
  })

  it('stays quiet about both names of a renamed file', async () => {
    await start(B, A)
    await click('x b.md')
    await explorerKey('ArrowDown')
    await renameTo('c.md')
    await emit(B, '/cur/c.md')
    expect(text('pulse')).toBe('')
  })

  it('still reports a file that someone creates again', async () => {
    await start()
    await explorerKey(...TRASH)
    await click('Move to Trash')
    disk.set(A, 'again')
    await emit(A)
    expect(text('pulse')).toContain(A)
  })
})

describe('R9 the confirmed tab is the one replaced', () => {
  it('even when another tab was picked while saving', async () => {
    disk.set('/cur/c.md', 'old c')
    await start('/cur/c.md', A)
    await editAndType('mine')
    const write = hold(api.writeFile)
    await click('link-b')
    await clickButton('Save')
    await click('tab c.md')
    await write.release()
    expect(text('shown')).toBe('/cur/c.md')
    expect(screen.queryByText('tab b.md')).not.toBeNull()
    expect(screen.queryByText('tab a.md')).toBeNull()
  })
})

describe('R10 the file disappears while being edited', () => {
  const gone = (kind) => api.readFile.mockImplementation(async (p) => {
    if (!disk.has(p)) throw kind
    return { content: disk.get(p) }
  })

  it('says so and creates it again after a yes', async () => {
    await start()
    await click('edit')
    gone('File not found')
    disk.delete(A)
    await emit(A)
    expect(screen.getByRole('alert').textContent).toContain('deleted or moved')
    await click('do-save')
    expect(api.writeFile).not.toHaveBeenCalled()
    await click('Create')
    expect(api.writeFile).toHaveBeenCalledWith(A, 'old a', true)
    expect(disk.get(A)).toBe('old a')
    expect(text('flag')).toBe('false')
  })

  it('only reports a missing folder', async () => {
    await start()
    await editAndType('mine')
    gone('Folder not found')
    disk.delete(A)
    await emit('/cur')
    expect(screen.getByRole('alert').textContent).toContain('folder is gone')
    await click('do-save')
    expect(asked()).toBeNull()
    expect(api.writeFile).not.toHaveBeenCalled()
    expect(text('content')).toBe('mine')
  })
})

describe('R11 Cancel is the default answer', () => {
  it('for overwriting', async () => {
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await click('do-save')
    expect(document.activeElement).toBe(button('Cancel'))
  })

  it('for deleting, and the explorer keys are held meanwhile', async () => {
    await start()
    await explorerKey(...TRASH)
    expect(document.activeElement).toBe(button('Cancel'))
    await press('r')
    expect(screen.queryByRole('textbox')).toBeNull()
    await press('Escape')
    expect(asked()).toBeNull()
    expect(api.deleteItem).not.toHaveBeenCalled()
  })

  it('holds a close request until the question is answered', async () => {
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await click('do-save')
    await closeWindow()
    expect(dialog()).toBeNull()
    await click('Cancel')
    expect(dialog()).not.toBeNull()
  })
})

describe('R12 a request that arrives while one is being handled', () => {
  it('is checked once more at the end', async () => {
    await start()
    let empty
    api.takeOpenRequest.mockImplementationOnce(() => new Promise(r => { empty = r }))
    await act(async () => { notify() })
    queue.push({ project: null, files: [file(B)], failed: [] })
    await act(async () => { notify() })
    await act(async () => { empty(null) })
    await tick()
    expect(screen.queryByText('tab b.md')).not.toBeNull()
  })
})

describe('R13 line endings', () => {
  const crlf = () => disk.set(A, 'one\r\ntwo\r\n')

  it('shows a CRLF file as LF and saves it back as CRLF', async () => {
    crlf()
    await start()
    expect(text('content')).toBe('one\ntwo\n')
    await editAndType('one\nmine\ntwo\n')
    await click('do-save')
    expect(disk.get(A)).toBe('one\r\nmine\r\ntwo\r\n')
    expect(api.setUnsaved).toHaveBeenLastCalledWith(false)
    await emit(A)
    expect(text('pulse')).not.toContain(A)
    expect(text('flag')).toBe('false')
  })

  it('does not call a CRLF file unsaved for opening its editor', async () => {
    crlf()
    await start()
    await click('edit')
    expect(api.setUnsaved).not.toHaveBeenCalledWith(true)
    await click('x a.md')
    expect(dialog()).toBeNull()
  })

  it('ticks a box in a CRLF file and changes nothing else', async () => {
    disk.set(A, '- [ ] a\r\n- [ ] b\r\n')
    await start()
    await click('tick-2')
    expect(asked()).toBeNull()
    expect(disk.get(A)).toBe('- [ ] a\r\n- [x] b\r\n')
  })

  it('creates a deleted CRLF file again with its endings', async () => {
    crlf()
    await start()
    await editAndType('one\nmine\n')
    api.readFile.mockImplementation(async (p) => {
      if (!disk.has(p)) throw 'File not found'
      return { content: disk.get(p) }
    })
    disk.delete(A)
    await emit(A)
    await click('do-save')
    await clickButton('Create')
    expect(disk.get(A)).toBe('one\r\nmine\r\n')
  })

  it('keeps the new endings when only they changed outside', async () => {
    crlf()
    await start()
    await editAndType('one\nmine\n')
    disk.set(A, 'one\ntwo\n')
    await click('do-save')
    expect(asked()).toBeNull()
    expect(disk.get(A)).toBe('one\nmine\n')
  })
})

describe('R14 the disk moves while a question is up', () => {
  const vanish = () => {
    api.readFile.mockImplementation(async (p) => {
      if (!disk.has(p)) throw 'File not found'
      return { content: disk.get(p) }
    })
    disk.delete(A)
  }

  it('asks again instead of creating over a file that came back', async () => {
    await start()
    await editAndType('mine')
    vanish()
    await click('do-save')
    disk.set(A, 'restored')
    await clickButton('Create')
    expect(api.writeFile).not.toHaveBeenCalled()
    await clickButton('Cancel')
    expect(disk.get(A)).toBe('restored')
    expect(text('content')).toBe('mine')
  })

  it('asks before overwriting when the write finds the file already there', async () => {
    await start()
    await editAndType('mine')
    vanish()
    api.writeFile.mockImplementationOnce(async () => {
      disk.set(A, 'restored')
      throw 'A file or folder with that name already exists'
    })
    await click('do-save')
    await clickButton('Create')
    expect(disk.get(A)).toBe('restored')
    await clickButton('Overwrite')
    expect(disk.get(A)).toBe('mine')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('asks again when the file changed after the overwrite question', async () => {
    await start()
    await editAndType('mine')
    disk.set(A, 'theirs 1')
    await click('do-save')
    disk.set(A, 'theirs 2')
    await clickButton('Overwrite')
    expect(disk.get(A)).toBe('theirs 2')
    await clickButton('Overwrite')
    expect(disk.get(A)).toBe('mine')
  })

  it('does the same for a ticked box', async () => {
    disk.set(A, '- [ ] a')
    await start()
    disk.set(A, 'theirs 1')
    await click('tick-1')
    disk.set(A, 'theirs 2')
    await clickButton('Overwrite')
    expect(disk.get(A)).toBe('theirs 2')
    await clickButton('Cancel')
    expect(disk.get(A)).toBe('theirs 2')
  })
})

describe('R15 reloading the webview', () => {
  const unload = () => {
    const e = new Event('beforeunload', { cancelable: true })
    window.dispatchEvent(e)
    return e.defaultPrevented
  }

  it('is held while a tab has unsaved text, and only then', async () => {
    await start()
    expect(unload()).toBe(false)
    await editAndType()
    expect(unload()).toBe(true)
    await click('do-save')
    expect(unload()).toBe(false)
  })

  it('cannot be asked for with a key, in a dialog either', async () => {
    await start()
    const held = (key, opts) => !fireEvent.keyDown(document.activeElement || window, { key, ...opts })
    const keys = [['F5'], ['F5', { ctrlKey: true }], ['r', { ctrlKey: true }], ['R', { metaKey: true, shiftKey: true }]]
    for (const k of keys) expect(held(...k)).toBe(true)
    await editAndType()
    await click('x a.md')
    for (const k of keys) expect(held(...k)).toBe(true)
  })

  it('is not offered by the webview menu, which stays for text', async () => {
    await start()
    const held = (el, at = {}) => !fireEvent.contextMenu(el, at)
    const add = (tag, props) => document.body.appendChild(Object.assign(document.createElement(tag), props))
    const field = add('textarea'), check = add('input', { type: 'checkbox' })
    const words = add('p', { textContent: 'some words' }), link = add('a', { href: 'b.md', textContent: 'b' })
    const rects = Range.prototype.getClientRects
    Range.prototype.getClientRects = () => [{ left: 10, right: 90, top: 10, bottom: 30 }]
    try {
      expect(held(document.body)).toBe(true)
      expect(held(field)).toBe(false)
      expect(held(check)).toBe(true)
      expect(held(words, { clientX: 20, clientY: 20 })).toBe(true)
      window.getSelection().selectAllChildren(words)
      expect(held(words, { clientX: 20, clientY: 20 })).toBe(false)
      expect(held(document.body, { clientX: 20, clientY: 200 })).toBe(true)
      // WebKit selects the link under the pointer first.
      window.getSelection().selectAllChildren(link)
      expect(held(link, { clientX: 20, clientY: 20 })).toBe(true)
    } finally {
      window.getSelection().removeAllRanges()
      Range.prototype.getClientRects = rects
      for (const el of [field, check, words, link]) el.remove()
    }
  })
})

describe('R16 typing while the next project is being opened', () => {
  const C = '/other/c.md'
  const openOther = async () => {
    disk.set(C, 'text c')
    queue.push({ project: '/other', files: [file(C)], failed: [] })
    await act(async () => { notify() })
    await tick()
  }

  beforeEach(() => localStorage.clear())

  it('asks about it, keeps the old project on Cancel', async () => {
    await start()
    await click('edit')
    const root = hold(api.setRoot)
    await openOther()
    typed = 'late'
    await click('type')
    await root.release()
    await tick()
    expect(dialog()).not.toBeNull()
    expect(api.setRoot).toHaveBeenLastCalledWith('/cur')
    await clickButton('Cancel')
    expect(text('shown')).toBe(A)
    expect(text('content')).toBe('late')
  })

  it('goes back to the open project when a second switch fails after the first gave way', async () => {
    localStorage.setItem('vibe-projects', JSON.stringify([{ path: '/cur' }, { path: '/other' }, { path: '/gone' }]))
    const toProject = async (n) => { fireEvent.keyDown(document.activeElement || window, { key: n, metaKey: true }); await tick() }
    await start()
    await click('edit')
    const first = hold(api.setRoot)
    await toProject('2')
    typed = 'late'
    await click('type')
    const second = hold(api.setRoot)
    await toProject('3')
    await clickButton('Discard')
    await first.release()
    expect(api.setRoot).toHaveBeenLastCalledWith('/gone')
    await second.fail(new Error('no such folder'))
    expect(api.setRoot).toHaveBeenLastCalledWith('/cur')
    expect(text('content')).toBe('late')
  })

  it('switches and opens the files after the answer', async () => {
    await start()
    await click('edit')
    const root = hold(api.setRoot)
    await openOther()
    typed = 'late'
    await click('type')
    await root.release()
    await tick()
    await clickButton('Save')
    await tick()
    expect(disk.get(A)).toBe('late')
    expect(api.setRoot).toHaveBeenLastCalledWith('/other')
    expect(text('shown')).toBe(C)
  })

  it('asks again about text typed after Discard', async () => {
    await start()
    await editAndType('first')
    const root = hold(api.setRoot)
    await openOther()
    await clickButton('Discard')
    typed = 'second'
    await click('type')
    await root.release()
    await tick()
    expect(dialog()).not.toBeNull()
    expect(text('content')).toBe('second')
  })
})

describe('R17 an open plan made for another project', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('vibe-projects', JSON.stringify([{ path: '/cur' }, { path: '/other' }]))
  })
  const stale = { project: null, files: [file(B)], failed: [] }
  const fresh = { project: '/cur', files: [file(B)], failed: [] }
  const pending = () => {
    let answer
    api.takeOpenRequest.mockImplementation(async (_registered, again) => {
      if (again) return fresh
      return new Promise(r => { answer = r; api.takeOpenRequest.mockImplementation(async (_r, a) => a ? fresh : null) })
    })
    return () => act(async () => { answer(stale) })
  }
  const toOther = async () => { fireEvent.keyDown(document.activeElement || window, { key: '2', metaKey: true }); await tick() }
  const replanned = () => {
    expect(api.takeOpenRequest).toHaveBeenCalledWith(expect.anything(), [B])
    expect(api.setRoot).toHaveBeenLastCalledWith('/cur')
    expect(text('shown')).toBe(B)
  }

  it('is made again when it was held over a project switch', async () => {
    await start()
    await editAndType()
    const answer = pending()
    await act(async () => { notify() })
    await toOther()
    await answer()
    await clickButton('Discard')
    await tick()
    replanned()
  })

  it('is made again when the project changed while it was being fetched', async () => {
    await start()
    const answer = pending()
    await act(async () => { notify() })
    await toOther()
    await answer()
    await tick()
    replanned()
  })
})
