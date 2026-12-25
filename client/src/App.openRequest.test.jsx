// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react'
import * as api from './api'
import App from './App'

vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setTitle: vi.fn(), close: vi.fn(), destroy: vi.fn(), onCloseRequested: async () => () => {}, onFocusChanged: async () => () => {} }) }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0') }))
vi.mock('./api')
// The real panes are covered by their own tests; here they only expose tab state.
vi.mock('./components/FileExplorer', () => ({ default: () => null }))
vi.mock('./components/Dashboard', () => ({ default: () => <div>dashboard</div> }))
vi.mock('./components/TabBar', () => ({ default: ({ tabs }) => <div data-testid="tabs">{tabs.map(t => t.file.name).join(',')}</div> }))
vi.mock('./components/FileViewer', () => ({
  default: (p) => (
    <div>
      <div data-testid="shown">{p.selectedFile.path}</div>
      <div data-testid="content">{p.isEditing ? p.editContent : p.content}</div>
      <button onClick={p.onEnterEdit}>edit</button>
      <button onClick={() => p.onEditContentChange('typed')}>type</button>
    </div>
  ),
}))

const file = (path) => ({ name: path.split('/').pop(), path })
const plan = (project, ...paths) => ({ project, files: paths.map(file), failed: [] })
let queue, notify

beforeEach(() => {
  vi.resetAllMocks()
  queue = []
  api.getRoot.mockResolvedValue('/cur')
  api.takeOpenRequest.mockImplementation(async () => queue.shift() ?? null)
  api.onOpenRequested.mockImplementation(async (cb) => { notify = cb; return () => {} })
  api.onFileChanged.mockResolvedValue(() => {})
  api.onLinkIndexReady.mockResolvedValue(() => {})
  api.readFile.mockImplementation(async (p) => ({ content: `body of ${p}` }))
  api.setRoot.mockResolvedValue()
  api.writeFile.mockResolvedValue()
  api.setUnsaved.mockResolvedValue()
  api.listAllFiles.mockResolvedValue({ rootPath: '/cur', files: [] })
  api.gitStatus.mockResolvedValue({ isRepo: false })
  api.getBrokenLinks.mockResolvedValue([])
  api.getOrphanDocs.mockResolvedValue([])
  api.getGraphData.mockResolvedValue(null)
})

const shown = () => screen.getByTestId('shown').textContent
const send = async (p) => { queue.push(p); await act(async () => { await notify() }) }

async function startWithUnsavedTab() {
  queue.push(plan(null, '/cur/a.md'))
  render(<App />)
  await waitFor(() => expect(screen.getByTestId('content').textContent).toBe('body of /cur/a.md'))
  fireEvent.click(screen.getByText('edit'))
  fireEvent.click(screen.getByText('type'))
  await send(plan('/other', '/other/b.md'))
  await screen.findByText('You have unsaved changes.')
}

describe('open requests', () => {
  it('opens what was queued before the screen was ready', async () => {
    queue.push(plan('/other', '/other/a.md', '/other/b.md'))
    api.getRoot.mockResolvedValue('')
    api.getRoot.mockRejectedValue(new Error('Root not set'))
    render(<App />)
    await waitFor(() => expect(shown()).toBe('/other/b.md'))
    expect(screen.getByTestId('tabs').textContent).toBe('a.md,b.md')
    expect(api.setRoot).toHaveBeenCalledWith('/other')
  })

  it('adds a tab without switching inside the current project', async () => {
    queue.push(plan(null, '/cur/a.md'))
    render(<App />)
    await waitFor(() => expect(shown()).toBe('/cur/a.md'))
    await send(plan(null, '/cur/b.md'))
    expect(screen.getByTestId('tabs').textContent).toBe('a.md,b.md')
    expect(shown()).toBe('/cur/b.md')
    expect(api.setRoot).not.toHaveBeenCalled()
  })

  it('changes nothing when the confirmation is cancelled', async () => {
    await startWithUnsavedTab()
    expect(api.setRoot).not.toHaveBeenCalled()
    fireEvent.click(screen.getByText('Cancel'))
    await act(async () => {})
    expect(api.setRoot).not.toHaveBeenCalled()
    expect(api.writeFile).not.toHaveBeenCalled()
    expect(shown()).toBe('/cur/a.md')
    expect(screen.getByTestId('content').textContent).toBe('typed')
  })

  it('treats Escape as cancel', async () => {
    await startWithUnsavedTab()
    fireEvent.keyDown(window, { key: 'Escape' })
    await act(async () => {})
    expect(screen.queryByText('You have unsaved changes.')).toBeNull()
    expect(api.setRoot).not.toHaveBeenCalled()
    expect(screen.getByTestId('content').textContent).toBe('typed')
  })

  it('switches after discarding', async () => {
    await startWithUnsavedTab()
    fireEvent.click(screen.getByText('Discard'))
    await waitFor(() => expect(shown()).toBe('/other/b.md'))
    expect(api.writeFile).not.toHaveBeenCalled()
    expect(screen.getByTestId('tabs').textContent).toBe('b.md')
  })

  it('saves every unsaved tab before switching', async () => {
    await startWithUnsavedTab()
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await waitFor(() => expect(shown()).toBe('/other/b.md'))
    expect(api.writeFile).toHaveBeenCalledWith('/cur/a.md', 'typed', false)
    expect(api.writeFile.mock.invocationCallOrder[0]).toBeLessThan(api.setRoot.mock.invocationCallOrder[0])
  })

  it('stays put when saving fails', async () => {
    await startWithUnsavedTab()
    api.writeFile.mockRejectedValue('disk full')
    fireEvent.click(screen.getByRole('button', { name: 'Save' }))
    await screen.findByRole('alert')
    expect(api.setRoot).not.toHaveBeenCalled()
    expect(screen.getByTestId('content').textContent).toBe('typed')
  })

  it('reports paths that cannot be opened, with no project open', async () => {
    api.getRoot.mockRejectedValue(new Error('Root not set'))
    queue.push({ project: null, files: [], failed: [{ path: '/gone.md', reason: 'notFound' }] })
    render(<App />)
    expect((await screen.findByRole('alert')).textContent).toContain('/gone.md')
  })
})
