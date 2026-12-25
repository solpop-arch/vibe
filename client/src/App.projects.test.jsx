// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, within } from '@testing-library/react'
import * as api from './api'
import App from './App'
import { addProject, rememberProject, loadProjectState, saveProjectState } from './projectStore'

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTitle: vi.fn(),
    close: vi.fn(),
    destroy: vi.fn(),
    onCloseRequested: async () => () => {},
    onFocusChanged: async () => () => {},
  }),
}))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('1.2.0') }))
vi.mock('./api')
vi.mock('./components/Dashboard', () => ({ default: () => <div data-testid="dashboard">dashboard</div> }))

Element.prototype.scrollIntoView = () => {}
Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn() }, configurable: true })

let dirs, files, currentRoot, openQueue

beforeEach(() => {
  vi.resetAllMocks()
  localStorage.clear()
  currentRoot = '/alpha'
  dirs = new Set(['/alpha', '/beta'])
  files = new Map([
    ['/alpha/a.md', 'alpha a'],
    ['/alpha/b.md', 'alpha b'],
    ['/beta/x.md', 'beta x'],
  ])
  openQueue = []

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
      if (d.startsWith(prefix) && !d.slice(prefix.length).includes('/')) {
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
    const val = files.get(p)
    if (val === null) throw new Error('Binary file')
    return { content: val }
  })
  api.writeFile.mockImplementation(async (p, content) => { files.set(p, content) })
  api.createItem.mockResolvedValue()
  api.deleteItem.mockImplementation(async (p) => { files.delete(p); dirs.delete(p) })
  api.renameItem.mockResolvedValue()
  api.listAllFiles.mockImplementation(async () => ({ rootPath: currentRoot, files: [] }))
  api.gitStatus.mockResolvedValue({ isRepo: false })
  api.getOutgoingLinks.mockResolvedValue([])
  api.getBacklinks.mockResolvedValue([])
  api.getBrokenLinks.mockResolvedValue([])
  api.getOrphanDocs.mockResolvedValue([])
  api.getGraphData.mockResolvedValue(null)
  api.openExternal.mockResolvedValue()
  api.takeOpenRequest.mockImplementation(async () => openQueue.shift() ?? null)
  api.onOpenRequested.mockResolvedValue(() => {})
  api.onFileChanged.mockResolvedValue(() => {})
  api.onLinkIndexReady.mockResolvedValue(() => {})
  api.setUnsaved.mockResolvedValue()
})

const tick = () => act(async () => { await new Promise(r => setTimeout(r, 20)) })
const key = (k, opts = {}) => fireEvent.keyDown(document.activeElement ?? window, { key: k, ...opts })

describe('project navigation and per-project state', () => {
  it('⌘O opens the list, Enter switches, and the list closes', async () => {
    ;['/alpha', '/beta'].forEach(addProject)
    rememberProject('/beta')
    rememberProject('/alpha')
    render(<App />)
    await screen.findByText('a.md')

    key('o', { metaKey: true })
    const switcher = screen.getByRole('dialog', { name: 'Switch project' })
    expect(within(switcher).getByRole('option', { selected: true }).textContent).toContain('beta')

    key('Enter')
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Switch project' })).toBeNull())
    expect(api.setRoot).toHaveBeenCalledWith('/beta')
    await screen.findByText('x.md')
    expect(screen.getByLabelText('Switch project: beta')).toBeTruthy()
  })

  it('a folder that is gone stays in the list as "Folder not found" and no notice appears', async () => {
    ;['/alpha', '/gone'].forEach(addProject)
    rememberProject('/gone')
    rememberProject('/alpha')
    render(<App />)
    await screen.findByText('a.md')

    key('o', { metaKey: true })
    const switcher = screen.getByRole('dialog', { name: 'Switch project' })
    key('Enter')

    await waitFor(() => expect(within(switcher).getByText('Folder not found')).toBeTruthy())
    expect(screen.getByRole('dialog', { name: 'Switch project' })).toBeTruthy()
    expect(within(switcher).getByText('gone')).toBeTruthy()
    expect(switcher.textContent).not.toContain('os error')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('⌘2 to a folder that is gone tells the user and keeps the current tabs', async () => {
    ;['/alpha', '/gone'].forEach(addProject)
    render(<App />)
    await screen.findByText('a.md')
    fireEvent.click(screen.getByText('a.md'))
    await screen.findByText('alpha a')

    key('2', { metaKey: true })
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain("Couldn't open gone: folder not found")
    expect(alert.textContent).not.toContain('os error')
    expect(screen.getByLabelText('Switch project: alpha')).toBeTruthy()
    expect(screen.getByLabelText('Close a.md')).toBeTruthy()
    expect(screen.getByText('alpha a')).toBeTruthy()
  })

  it('switching with unsaved text asks first; Cancel keeps the project, tabs and text', async () => {
    ;['/alpha', '/beta'].forEach(addProject)
    rememberProject('/beta')
    rememberProject('/alpha')
    render(<App />)
    await screen.findByText('a.md')
    fireEvent.click(screen.getByText('a.md'))
    await screen.findByText('alpha a')

    fireEvent.click(screen.getByText('E Edit'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'draft text' } })

    key('o', { metaKey: true })
    key('Enter')
    await screen.findByText('You have unsaved changes.')
    expect(api.setRoot).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByText('You have unsaved changes.')).toBeNull())
    expect(api.setRoot).not.toHaveBeenCalled()
    expect(screen.getByLabelText('Switch project: alpha')).toBeTruthy()
    expect(screen.getByLabelText('Close a.md')).toBeTruthy()
    expect(screen.getByRole('textbox').value).toBe('draft text')
  })

  it('coming back to a project restores its tabs, the active one and the expanded folders', async () => {
    ;['/alpha', '/beta'].forEach(addProject)
    dirs.add('/alpha/docs')
    files.set('/alpha/docs/guide.md', 'guide body')
    render(<App />)
    await screen.findByText('a.md')

    fireEvent.click(screen.getByText('docs/'))
    await screen.findByText('guide.md')
    fireEvent.click(screen.getByText('a.md'))
    await screen.findByText('alpha a')
    fireEvent.click(screen.getByText('b.md'))
    await screen.findByText('alpha b')
    fireEvent.click(screen.getByLabelText('Close a.md').parentElement)
    await screen.findByText('alpha a')

    key('2', { metaKey: true })
    await screen.findByText('x.md')
    expect(screen.queryByLabelText('Close a.md')).toBeNull()
    expect(screen.queryByText('guide.md')).toBeNull()

    key('1', { metaKey: true })
    await screen.findByText('alpha a')
    await screen.findByText('guide.md')
    const closeA = screen.getByLabelText('Close a.md')
    const closeB = screen.getByLabelText('Close b.md')
    expect(closeA.compareDocumentPosition(closeB) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('the empty tab list during a switch does not erase what the old project remembered', async () => {
    ;['/alpha', '/beta'].forEach(addProject)
    render(<App />)
    await screen.findByText('a.md')

    fireEvent.click(screen.getByText('a.md'))
    await screen.findByText('alpha a')
    fireEvent.click(screen.getByText('b.md'))
    await screen.findByText('alpha b')
    expect(loadProjectState('/alpha')).toMatchObject({
      tabs: ['/alpha/a.md', '/alpha/b.md'],
      active: '/alpha/b.md',
    })

    key('2', { metaKey: true })
    await screen.findByText('x.md')
    await tick()

    const raw = JSON.parse(localStorage.getItem('vibe-project-state'))
    expect(raw['/alpha'].tabs).toEqual(['/alpha/a.md', '/alpha/b.md'])
    expect(raw['/alpha'].active).toBe('/alpha/b.md')
  })

  it('a remembered file that no longer exists is skipped, and a neighbour is shown', async () => {
    ;['/alpha', '/beta'].forEach(addProject)
    files.set('/alpha/c.md', 'alpha c')
    saveProjectState('/alpha', {
      tabs: ['/alpha/a.md', '/alpha/b.md', '/alpha/c.md'],
      active: '/alpha/b.md',
    })
    files.delete('/alpha/b.md')
    currentRoot = '/beta'

    render(<App />)
    await screen.findByText('x.md')

    key('1', { metaKey: true })
    await screen.findByText('alpha c')
    expect(screen.getByLabelText('Close a.md')).toBeTruthy()
    expect(screen.getByLabelText('Close c.md')).toBeTruthy()
    expect(screen.queryByLabelText('Close b.md')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a slow restore is dropped when another project was opened meanwhile', async () => {
    ;['/alpha', '/beta', '/gamma'].forEach(addProject)
    dirs.add('/gamma')
    files.set('/gamma/g.md', 'gamma g')
    files.set('/alpha/slow.md', 'slow alpha body')
    saveProjectState('/alpha', { tabs: ['/alpha/slow.md'], active: '/alpha/slow.md' })
    currentRoot = '/gamma'

    let releaseSlow
    const baseRead = api.readFile.getMockImplementation()
    api.readFile.mockImplementation((p) => p === '/alpha/slow.md'
      ? new Promise(r => { releaseSlow = () => r({ content: 'slow alpha body' }) })
      : baseRead(p))

    render(<App />)
    await screen.findByText('g.md')

    key('1', { metaKey: true })
    await waitFor(() => expect(releaseSlow).toBeTypeOf('function'))

    key('2', { metaKey: true })
    await screen.findByText('x.md')
    expect(screen.getByLabelText('Switch project: beta')).toBeTruthy()

    await act(async () => { releaseSlow() })
    await tick()

    expect(screen.queryByLabelText('Close slow.md')).toBeNull()
    expect(screen.queryByText('slow alpha body')).toBeNull()
    expect(screen.getByLabelText('Switch project: beta')).toBeTruthy()
    expect(loadProjectState('/alpha').tabs).toEqual(['/alpha/slow.md'])
  })

  it('starts with the last project; if its folder is gone, shows the first screen without a notice', async () => {
    api.getRoot.mockResolvedValue('')
    addProject('/alpha')
    rememberProject('/alpha')
    saveProjectState('/alpha', { tabs: ['/alpha/a.md'], active: '/alpha/a.md' })

    const first = render(<App />)
    await screen.findByText('alpha a')
    expect(api.setRoot).toHaveBeenCalledWith('/alpha')
    expect(screen.getByLabelText('Switch project: alpha')).toBeTruthy()
    first.unmount()

    dirs.delete('/alpha')
    render(<App />)
    await screen.findByText('Choose a project folder')
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('a file opened from outside wins over the last project and is not opened twice', async () => {
    api.getRoot.mockResolvedValue('')
    ;['/alpha', '/beta'].forEach(addProject)
    rememberProject('/alpha')
    files.set('/beta/y.md', 'beta y')
    saveProjectState('/beta', { tabs: ['/beta/x.md', '/beta/y.md'], active: '/beta/x.md' })
    openQueue.push({ project: '/beta', files: [{ name: 'y.md', path: '/beta/y.md' }], failed: [] })

    render(<App />)
    await screen.findByText('beta y')
    expect(screen.getByLabelText('Switch project: beta')).toBeTruthy()
    expect(screen.getAllByLabelText('Close y.md')).toHaveLength(1)
    expect(screen.getAllByLabelText('Close x.md')).toHaveLength(1)
  })

  it('hiding the sidebar shows the project button in the tab row, even without tabs', async () => {
    addProject('/alpha')
    render(<App />)
    await screen.findByText('a.md')
    expect(screen.queryByLabelText('Show sidebar')).toBeNull()
    expect(screen.getAllByLabelText('Switch project: alpha')).toHaveLength(1)

    key('b', { metaKey: true })
    const showSidebarBtn = screen.getByLabelText('Show sidebar')
    const leadProjectBtn = within(showSidebarBtn.parentElement).getByLabelText('Switch project: alpha')
    expect(leadProjectBtn).toBeTruthy()

    fireEvent.click(leadProjectBtn)
    expect(screen.getByRole('dialog', { name: 'Switch project' })).toBeTruthy()
  })

  it('the bottom line has no buttons', async () => {
    files.set('/alpha/a.md', 'line 1\nline 2\nline 3')
    api.gitStatus.mockResolvedValue({ isRepo: true, branch: 'main', files: {} })
    const { container } = render(<App />)
    await screen.findByText('a.md')
    fireEvent.click(screen.getByText('a.md'))
    await screen.findByText(/line 1/)

    const bottomBar = container.firstElementChild.lastElementChild
    expect(bottomBar.textContent).toContain('a.md · 3 lines')
    expect(bottomBar.querySelectorAll('button, a, input')).toHaveLength(0)

    key('b', { metaKey: true })
    expect(bottomBar.textContent).toContain('⎇ main · a.md · 3 lines')
    expect(bottomBar.querySelectorAll('button, a, input')).toHaveLength(0)
  })

  it('N changed shows the dashboard and keeps the tabs and unsaved text', async () => {
    api.gitStatus.mockResolvedValue({
      isRepo: true,
      branch: 'main',
      files: { 'a.md': 'modified', 'b.md': 'modified' },
    })
    render(<App />)
    await screen.findByText('2 changed')

    fireEvent.click(screen.getByText('a.md'))
    await screen.findByText('alpha a')
    fireEvent.click(screen.getByText('E Edit'))
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'work in progress' } })

    fireEvent.click(screen.getByText('2 changed'))
    expect(screen.getByTestId('dashboard')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByText('a.md *')).toBeTruthy()

    fireEvent.click(screen.getByLabelText('Close a.md').parentElement)
    expect(screen.queryByTestId('dashboard')).toBeNull()
    expect(screen.getByRole('textbox').value).toBe('work in progress')
  })
})
