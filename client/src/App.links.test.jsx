// @vitest-environment jsdom
// Following `other.md#section` links on the real screen. jsdom lays nothing out,
// so scrolling is faked: each section has a fixed place in its scroll container.
import { describe, it, expect, vi, beforeEach, afterAll } from 'vitest'
import { render, screen, fireEvent, act, cleanup } from '@testing-library/react'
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

const PLACES = { a: 10, one: 100, two: 200, '한글-절': 300, 'x-y': 400 }
const offsets = new WeakMap()
const real = Object.getOwnPropertyDescriptor(Element.prototype, 'scrollTop')
Object.defineProperty(Element.prototype, 'scrollTop', {
  configurable: true,
  get() { return offsets.get(this) ?? 0 },
  set(v) { offsets.set(this, v) },
})
Element.prototype.scrollIntoView = function () {
  const box = this.closest('[data-scroll-container]')
  if (box) box.scrollTop = PLACES[this.id]
}
globalThis.ResizeObserver = class { observe() {} unobserve() {} disconnect() {} }
afterAll(() => Object.defineProperty(Element.prototype, 'scrollTop', real))

const R = '/r'
const A = `${R}/a.md`, B = `${R}/b.md`, CODE = `${R}/code.js`
const DOC_A = [
  '# a',
  '[to one](b.md#one)', '[to two](b.md#two)', '[to none](b.md#nowhere)',
  '[hangul](b.md#한글-절)', '[encoded](b.md#%ED%95%9C%EA%B8%80-%EC%A0%88)',
  '[bad percent](b.md#%E0%A4%A)', '<a href="b.md#%zz">raw bad percent</a>', '[capital](b.md#X-Y)',
  '[myself](a.md#two)', '[code line](code.js#L10)',
  '## two',
].join('\n\n')
const DOC_B = '# b\n\n## one\n\n![pic](pic.png)\n\n## two\n\n## 한글 절\n\n## x y'

let disk, queue
const file = (path) => ({ name: path.split('/').pop(), path })

beforeEach(() => {
  vi.resetAllMocks()
  disk = new Map([[A, DOC_A], [B, DOC_B], [CODE, 'const x = 1']])
  queue = []
  api.getRoot.mockResolvedValue(R)
  api.takeOpenRequest.mockImplementation(async () => queue.shift() ?? null)
  api.onOpenRequested.mockResolvedValue(() => {})
  api.onFileChanged.mockResolvedValue(() => {})
  api.onLinkIndexReady.mockResolvedValue(() => {})
  api.readFile.mockImplementation(async (p) => {
    if (!disk.has(p)) throw 'File not found'
    return { content: disk.get(p) }
  })
  api.readImage.mockResolvedValue({ dataUrl: 'data:image/png;base64,AA' })
  api.writeFile.mockImplementation(async (p, c) => { disk.set(p, c) })
  api.listFiles.mockImplementation(async () => ({ currentPath: R, items: [] }))
  api.setRoot.mockResolvedValue()
  api.setUnsaved.mockResolvedValue()
  api.listAllFiles.mockResolvedValue({ rootPath: R, files: [] })
  api.gitStatus.mockResolvedValue({ isRepo: false })
  api.getBrokenLinks.mockResolvedValue([])
  api.getOrphanDocs.mockResolvedValue([])
  api.getGraphData.mockResolvedValue(null)
  api.getOutgoingLinks.mockResolvedValue([])
  api.getBacklinks.mockResolvedValue([])
})

// State set inside `act` renders when it ends, so a read and the frames after it
// need a second round.
const wait = () => act(async () => { await new Promise(r => setTimeout(r, 60)) })
const tick = async () => { await wait(); await wait() }
const click = async (el) => { fireEvent.click(el); await tick() }
const follow = (label) => click(screen.getByText(label))
const press = async (key) => { fireEvent.keyDown(document.activeElement || window, { key, metaKey: true }); await tick() }
const back = () => press('[')
const forward = () => press(']')
const box = () => document.querySelector('[data-scroll-container]')
const shown = () => document.querySelector('.md-body h1')?.textContent
const scrollTo = async (top) => { box().scrollTop = top; fireEvent.scroll(box()); await tick() }
const tab = (path) => click(document.querySelector(`[title="${path}"]`))
const tabs = () => [A, B, CODE].flatMap(p => [...document.querySelectorAll(`[title="${p}"]`)].map(() => p))
const textarea = () => document.querySelector('textarea')
const type = async (value) => { fireEvent.change(textarea(), { target: { value } }); await tick() }
const edit = () => click(screen.getByRole('button', { name: 'E Edit' }))

// The last path is the one in front.
async function open(...paths) {
  queue.push({ project: null, files: paths.map(file), failed: [] })
  render(<App />)
  await tick(); await tick()
}

describe('a document that is not open yet', () => {
  it('opens at the linked section', async () => {
    await open(A)
    await follow('to two')
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(200)
  })

  it('opens at the top when there is no such section', async () => {
    await open(A)
    await scrollTo(55)
    await follow('to none')
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(0)
  })

  it('stays on the section when an image above it loads, until the reader takes over', async () => {
    await open(A)
    await follow('to two')
    box().scrollTop = 150
    fireEvent.load(box().querySelector('img'))
    expect(box().scrollTop).toBe(200)
    fireEvent.wheel(window)
    box().scrollTop = 150
    fireEvent.load(box().querySelector('img'))
    expect(box().scrollTop).toBe(150)
  })
})

describe('section names', () => {
  it.each([
    ['hangul', 300],
    ['encoded', 300],
    ['capital', 400],
  ])('finds the section of the %s link', async (label, top) => {
    await open(A)
    await follow(label)
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(top)
  })

  it.each(['bad percent', 'raw bad percent'])('opens at the top without an error for the %s link', async (label) => {
    const errors = vi.fn()
    window.addEventListener('error', errors)
    await open(A)
    await scrollTo(55)
    await follow(label)
    window.removeEventListener('error', errors)
    expect(errors).not.toHaveBeenCalled()
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(0)
  })
})

describe('a document open in another tab', () => {
  async function bothOpen() {
    await open(A, B)
    await scrollTo(500)
    await tab(A)
    await scrollTo(55)
  }

  it('switches to that tab at the section, not where it was left', async () => {
    await bothOpen()
    await follow('to one')
    expect(tabs()).toEqual([A, B])
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(100)
  })

  it('switches to that tab at the top when there is no such section', async () => {
    await bothOpen()
    await follow('to none')
    expect(tabs()).toEqual([A, B])
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(0)
  })

  it('goes back to the linking document and forward to the section again', async () => {
    await bothOpen()
    await follow('to one')
    await back()
    expect(shown()).toBe('a')
    expect(box().scrollTop).toBe(55)
    await forward()
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(100)
  })

  it('keeps what that tab had before the jump further back', async () => {
    await bothOpen()
    await follow('to one')
    await back()
    await back()
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(500)
  })
})

describe('back and forward', () => {
  it('return to the reading place and to each linked section in turn', async () => {
    await open(A)
    await scrollTo(55)
    await follow('to one')
    await back()
    expect(shown()).toBe('a')
    expect(box().scrollTop).toBe(55)
    await forward()
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(100)
    await back()
    await scrollTo(66)
    await follow('to two')
    expect(box().scrollTop).toBe(200)
    await back()
    expect(shown()).toBe('a')
    expect(box().scrollTop).toBe(66)
    await forward()
    expect(shown()).toBe('b')
    expect(box().scrollTop).toBe(200)
  })

  it('remember a place read after the jump', async () => {
    await open(A)
    await follow('to one')
    await scrollTo(150)
    await back()
    await forward()
    expect(box().scrollTop).toBe(150)
  })
})

describe('an editor with its text', () => {
  async function editingB(value) {
    await open(A, B)
    await edit()
    if (value != null) await type(value)
    await tab(A)
  }

  it.each([
    ['unsaved text', 'typed'],
    ['no change', null],
  ])('is left as it is in another tab with %s', async (_name, value) => {
    await editingB(value)
    await follow('to two')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(textarea().value).toBe(value ?? DOC_B)
    expect(tabs()).toEqual([A, B])
    expect(disk.get(B)).toBe(DOC_B)
    expect(screen.getByRole('button', { name: 'Back' }).disabled).toBe(true)
  })

  it('is left as it is when its own preview links to itself', async () => {
    await open(A)
    await edit()
    await type(`${DOC_A}\n\nunsaved`)
    await click(screen.getByRole('button', { name: 'Preview' }))
    await scrollTo(55)
    await follow('myself')
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(screen.getByText('unsaved')).toBeTruthy()
    expect(box().scrollTop).toBe(55)
    expect(disk.get(A)).toBe(DOC_A)
  })

  it('asks before a link from its preview replaces it', async () => {
    await open(A)
    await edit()
    await type(`${DOC_A}\n\nunsaved`)
    await click(screen.getByRole('button', { name: 'Preview' }))
    await follow('to two')
    expect(screen.getByRole('dialog')).toBeTruthy()
    expect(screen.getByText('unsaved')).toBeTruthy()
    expect(disk.get(A)).toBe(DOC_A)
  })
})

describe('a link to the document itself', () => {
  it('goes to the section and back', async () => {
    await open(A)
    await scrollTo(55)
    await follow('myself')
    expect(shown()).toBe('a')
    expect(box().scrollTop).toBe(200)
    await back()
    expect(box().scrollTop).toBe(55)
  })
})

describe('other links', () => {
  it('only opens a file that is not markdown, in place', async () => {
    await open(CODE, A)
    await follow('code line')
    expect(tabs()).toEqual([CODE, CODE])
  })

  it('are marked broken as the index reports them, not by their section', async () => {
    disk.set(A, '# a\n\n[gone](gone.md#one)\n\n[no section](b.md#nowhere)')
    api.getOutgoingLinks.mockResolvedValue([
      { isExternal: false, target: null, rawHref: 'gone.md#one' },
      { isExternal: false, target: B, rawHref: 'b.md#nowhere' },
    ])
    await open(A)
    expect(screen.getByText('gone').title).toBe('Broken link: gone.md#one')
    expect(screen.getByText('no section').title).toBe('')
  })
})
