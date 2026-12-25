// @vitest-environment jsdom
// Losing text, or showing a state that isn't true. A fake disk stands in for Rust.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import * as api from './api'
import App from './App'

const win = vi.hoisted(() => ({ closeHandler: null, destroy: null, close: null }))
vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTitle: vi.fn(),
    close: () => win.close(),
    destroy: () => win.destroy(),
    onCloseRequested: async (fn) => { win.closeHandler = fn; return () => {} },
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
      <button onClick={() => p.onViewTaskToggle?.(p.content.replace('[ ]', '[x]'), 1)}>tick-1</button>
      <button onClick={() => p.onViewTaskToggle?.(p.content.split('\n').map((l, i) => i === 1 ? l.replace('[ ]', '[x]') : l).join('\n'), 2)}>tick-2</button>
    </div>
  ),
}))

let disk, changed, queue, notify
const file = (path) => ({ name: path.split('/').pop(), path })
const A = '/cur/a.md', B = '/cur/b.md'
const DIALOG = '저장하지 않은 변경사항이 있습니다.'

beforeEach(() => {
  vi.resetAllMocks()
  typed = 'typed'
  disk = new Map([[A, 'old a'], [B, 'old b']])
  queue = []
  win.closeHandler = null
  win.destroy = vi.fn()
  win.close = vi.fn()
  window.confirm = vi.fn(async () => false)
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
    expect(window.confirm).toHaveBeenCalled()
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
    let answer
    window.confirm = vi.fn(() => new Promise(r => { answer = r }))
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await emit(A)
    await click('do-save')
    expect(api.writeFile).not.toHaveBeenCalled()
    await act(async () => { answer(false) })
    expect(api.writeFile).not.toHaveBeenCalled()
  })

  it('checks the disk before saving even without a notification', async () => {
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await click('do-save')
    expect(window.confirm).toHaveBeenCalled()
    expect(disk.get(A)).toBe('theirs')
  })

  it('writes after a yes and clears the badge', async () => {
    window.confirm = vi.fn(async () => true)
    await start()
    await editAndType()
    disk.set(A, 'theirs')
    await emit(A)
    await click('do-save')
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
    await click('버리기')
    expect(api.setRoot).toHaveBeenCalledWith('/other')
  })

  it('asks before closing the window, and closes after saving', async () => {
    await unsavedBehind()
    expect(await requestClose()).toBe(true)
    expect(dialog()).not.toBeNull()
    await click('저장')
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
    await click('취소')
    expect(api.setRoot).not.toHaveBeenCalled()
    // The close request still gets its own answer.
    expect(dialog()).not.toBeNull()
    expect(win.destroy).not.toHaveBeenCalled()
  })

  it('neither closes nor switches when saving fails', async () => {
    await unsavedBehind()
    api.writeFile.mockRejectedValue('disk full')
    await requestClose()
    await click('저장')
    expect(win.destroy).not.toHaveBeenCalled()
    expect(screen.getByRole('alert').textContent).toContain('disk full')
  })

  it('keeps the tab when saving from the close-tab dialog fails', async () => {
    await start()
    await editAndType()
    api.writeFile.mockRejectedValue('disk full')
    await click('x a.md')
    await click('저장')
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
    expect(window.confirm).toHaveBeenCalled()
    expect(text('content')).toBe('typed')
    expect(text('flag')).toBe('true')
  })

  it('replaces the editor text after a yes', async () => {
    window.confirm = vi.fn(async () => true)
    await dirtyAndChanged()
    await click('reload')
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
const explorerKey = async (key) => {
  const explorer = screen.getByText('Explorer').parentElement.parentElement
  await act(async () => { explorer.focus() })
  await tick()
  await press(key)
}
const renameTo = async (name) => {
  await explorerKey('r')
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target: { value: name } })
  fireEvent.submit(input.closest('form'))
  await tick()
}

describe('S14 deleting and renaming open files', () => {
  beforeEach(() => { window.confirm = vi.fn(async () => true) })

  it('closes the tab of a deleted file', async () => {
    await start(B, A)
    await explorerKey('d')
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
    await explorerKey('d')
    expect(dialog()).not.toBeNull()
    await click('취소')
    expect(api.deleteItem).not.toHaveBeenCalled()
    expect(text('content')).toBe('typed')
  })

  it('asks before renaming; saving carries the text to the new name', async () => {
    await start()
    await editAndType()
    await renameTo('c.md')
    expect(dialog()).not.toBeNull()
    expect(api.renameItem).not.toHaveBeenCalled()
    await click('저장')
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
    await click('?')
    await click('github.com/solpop-arch/vibe ↗')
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
    await click('저장')
    await act(async () => { await win.closeHandler(event) })
    expect(event.preventDefault).toHaveBeenCalled()
    expect(win.destroy).not.toHaveBeenCalled()
    await act(async () => { release() })
    await tick()
    expect(api.setRoot).toHaveBeenCalledWith('/other')
    expect(win.destroy).toHaveBeenCalled()
  })
})
