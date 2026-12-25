// @vitest-environment jsdom
// A CRLF file in the real editor: the caret, the text shown and what is written.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, act } from '@testing-library/react'
import * as api from './api'
import App from './App'

vi.mock('@tauri-apps/api/window', () => ({
  getCurrentWindow: () => ({
    setTitle: vi.fn(), close: vi.fn(), destroy: vi.fn(),
    onCloseRequested: async () => () => {},
    onFocusChanged: async () => () => {},
  }),
}))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0') }))
vi.mock('./api')
vi.mock('./components/Dashboard', () => ({ default: () => null }))
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
Element.prototype.scrollIntoView = () => {}

const A = '/r/a.txt'
let disk

beforeEach(() => {
  vi.resetAllMocks()
  disk = new Map([[A, 'aaaa\r\nbbbb\r\ncccc\r\ndddd\r\n']])
  api.getRoot.mockResolvedValue('/r')
  api.takeOpenRequest.mockResolvedValueOnce({ project: null, files: [{ name: 'a.txt', path: A }], failed: [] }).mockResolvedValue(null)
  api.onOpenRequested.mockResolvedValue(() => {})
  api.onFileChanged.mockResolvedValue(() => {})
  api.onLinkIndexReady.mockResolvedValue(() => {})
  api.readFile.mockImplementation(async (p) => ({ content: disk.get(p) }))
  api.writeFile.mockImplementation(async (p, c) => { disk.set(p, c) })
  api.listFiles.mockResolvedValue({ currentPath: '/r', items: [] })
  api.setRoot.mockResolvedValue()
  api.setUnsaved.mockResolvedValue()
  api.listAllFiles.mockResolvedValue({ rootPath: '/r', files: [] })
  api.gitStatus.mockResolvedValue({ isRepo: false })
  api.getBrokenLinks.mockResolvedValue([])
  api.getOrphanDocs.mockResolvedValue([])
  api.getGraphData.mockResolvedValue(null)
})

const tick = () => act(async () => { await new Promise(r => setTimeout(r, 60)) })

describe('a CRLF file in the editor', () => {
  it('indents at the caret and saves with CRLF', async () => {
    render(<App />)
    await tick(); await tick()
    fireEvent.keyDown(document.activeElement, { key: 'e' })
    await tick()
    const box = document.querySelector('textarea')
    const at = box.value.indexOf('dddd')
    box.setSelectionRange(at, at)
    fireEvent.keyDown(box, { key: 'Tab' })
    await tick()
    fireEvent.keyDown(box, { key: 's', metaKey: true })
    await tick()
    expect(disk.get(A)).toBe('aaaa\r\nbbbb\r\ncccc\r\n  dddd\r\n')
  })
})
