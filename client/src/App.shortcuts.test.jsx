// @vitest-environment jsdom
// The shortcut list against what the app really does, and the panels that show it.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent, act, cleanup } from '@testing-library/react'

const api = vi.hoisted(() => ({
  setRoot: vi.fn(() => Promise.resolve()),
  listAllFiles: vi.fn(),
  listFiles: vi.fn(),
  closeWindow: vi.fn(),
  pickFolder: vi.fn(() => Promise.resolve(null)),
  openExternal: vi.fn(() => Promise.resolve()),
}))
vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setTitle: vi.fn(), close: api.closeWindow, onCloseRequested: async () => () => {}, onFocusChanged: async () => () => {} }) }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0') }))
vi.mock('./api', () => {
  const off = () => Promise.resolve(() => {})
  return {
    getRoot: () => Promise.resolve('/r'), setRoot: api.setRoot, listAllFiles: api.listAllFiles,
    pickFolder: api.pickFolder, openExternal: api.openExternal,
    listFiles: api.listFiles,
    readFile: () => Promise.resolve({ content: '# hello' }), getBacklinks: () => Promise.resolve([]),
    gitStatus: () => Promise.resolve({ isRepo: false }), getBrokenLinks: () => Promise.resolve([]),
    getOrphanDocs: () => Promise.resolve([]), getGraphData: () => Promise.resolve(null),
    onFileChanged: off, onLinkIndexReady: off, onOpenRequested: off, takeOpenRequest: () => Promise.resolve(null), setUnsaved: () => Promise.resolve(),
    getOutgoingLinks: () => Promise.resolve([]),
  }
})
vi.mock('./components/Dashboard', () => ({ default: () => null }))

import App from './App'
import { SHORTCUTS, STATUS_KEYS, matchShortcut } from './shortcuts'
import StatusBar from './components/StatusBar'
import HelpPanel from './components/HelpPanel'

afterEach(cleanup)
Element.prototype.scrollIntoView = () => {}
Element.prototype.scrollBy = () => {}
Object.defineProperty(navigator, 'clipboard', { value: { writeText: vi.fn() }, configurable: true })
const settle = () => act(() => new Promise(r => setTimeout(r, 20)))
const eventFor = (s) => ({ key: s.key, metaKey: !!s.mod, ctrlKey: !!s.ctrl, shiftKey: !!s.shift, altKey: !!s.alt })
// Presses the key the list gives for `id`, where the app would receive it.
const press = async (id, n = 0) => {
  fireEvent.keyDown(document.activeElement ?? document.body, eventFor(SHORTCUTS[id].match[n]))
  await settle()
}
const keyEvent = (key, opts = {}) => new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...opts })
const openTheFile = async (utils) => {
  const explorer = utils.getByLabelText('Switch project: r').closest('[tabindex="0"]')
  act(() => explorer.focus())
  await press('open')
}

describe('shortcut list', () => {
  it('matches its own key events and no other entry of the same situation', () => {
    for (const [id, s] of Object.entries(SHORTCUTS)) {
      for (const m of s.match) expect(matchShortcut(eventFor(m), id), `${id} ${s.combo}`).toBe(true)
    }
    const combos = Object.values(SHORTCUTS).filter(s => !['Editing'].includes(s.group) && s.combo !== 'Esc').map(s => s.combo)
    expect(new Set(combos).size).toBe(combos.length)
  })
  it('keeps every label short enough for one line of the panel', () => {
    for (const [id, s] of Object.entries(SHORTCUTS)) expect(s.label.length, id).toBeLessThanOrEqual(34)
  })
  it('reads the Korean layout and tells ⌘P from ⌘⇧P', () => {
    expect(matchShortcut({ key: 'ㄷ' }, 'edit')).toBe(true)
    expect(matchShortcut({ key: 'p', metaKey: true, shiftKey: true }, 'quickOpen')).toBe(false)
    expect(matchShortcut({ key: 'Ω', code: 'KeyZ', altKey: true }, 'wrap')).toBe(true)
    expect(matchShortcut({ key: 'Backspace' }, 'trash')).toBe(false)
  })
  it('offers at most three keys and help in the status bar, all from the list', () => {
    for (const [context, ids] of Object.entries(STATUS_KEYS)) {
      expect(ids.filter(id => id !== 'help').length, context).toBeLessThanOrEqual(3)
      for (const id of ids) expect(SHORTCUTS[id]?.short, id).toBeTruthy()
    }
  })
  // Wiring a new key into the app removes its `pending` mark and adds a press below.
  it('names the keys the app does not handle yet', () => {
    expect(Object.keys(SHORTCUTS).filter(id => SHORTCUTS[id].pending)).toEqual([])
  })
})

describe('the listed keys, pressed in the app', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem('vibe-projects', JSON.stringify([{ path: '/r', name: 'r' }, { path: '/s', name: 's' }]))
    // These keys read the platform: the file tree takes ⌘⌫ on a Mac.
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true })
    api.setRoot.mockClear(); api.closeWindow.mockClear(); api.pickFolder.mockClear(); api.openExternal.mockClear()
    api.listAllFiles.mockReset().mockResolvedValue({ rootPath: '/r', files: [] })
    api.listFiles.mockReset().mockResolvedValue({ currentPath: '/r', items: [{ path: '/r/a.md', name: 'a.md', isDirectory: false }] })
    window.confirm = vi.fn(() => false)
  })
  const start = async () => { const utils = render(<App />); await settle(); return utils }

  it('window keys: projects, add folder, theme, sidebar, refresh, help, project number', async () => {
    const utils = await start()
    await press('projects')
    expect(utils.getByRole('dialog', { name: 'Switch project' })).toBeTruthy()
    await press('projects')
    expect(utils.queryByRole('dialog', { name: 'Switch project' })).toBeNull()
    await press('addFolder')
    expect(api.pickFolder).toHaveBeenCalledTimes(1)
    await press('theme')
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark')
    const sidebar = utils.getByText('a.md').closest('[style*="visibility"]')
    await press('sidebar'); expect(sidebar.style.visibility).toBe('hidden')
    await press('sidebar')
    const scans = api.listAllFiles.mock.calls.length
    await press('refresh'); expect(api.listAllFiles.mock.calls.length).toBeGreaterThan(scans)
    await press('help'); expect(utils.getByRole('dialog', { name: 'Shortcuts and appearance' })).toBeTruthy()
    await press('escape')
    expect(utils.queryByRole('dialog', { name: 'Shortcuts and appearance' })).toBeNull()
    await press('projectN', 1)
    expect(api.setRoot).toHaveBeenCalledWith('/s')
  })
  it('opens and closes quick open and focuses the file tree', async () => {
    const utils = await start()
    await press('quickOpen')
    expect(utils.getByRole('dialog', { name: 'Open file' })).toBeTruthy()
    await press('quickOpen')
    expect(utils.queryByRole('dialog', { name: 'Open file' })).toBeNull()
    await press('sidebar')
    await press('focusTree')
    expect(utils.getByLabelText('Switch project: r').closest('[style*=visibility]').style.visibility).toBe('visible')
  })
  it('tree, reading and editing keys, then closing the tab', async () => {
    const utils = await start()
    const explorer = utils.getByLabelText('Switch project: r').closest('[tabindex="0"]')
    act(() => explorer.focus())
    await press('copyPath')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith('/r/a.md')
    await press('trash')
    expect(utils.getByRole('alertdialog').textContent).toContain('Move a.md to Trash?')
    fireEvent.click(utils.getByText('Cancel')); await settle()
    act(() => explorer.focus())
    await press('newFile')
    expect(document.activeElement.tagName).toBe('INPUT')
    fireEvent.keyDown(document.activeElement, { key: 'Escape' }); await settle()
    act(() => explorer.focus())
    await press('open')
    expect(utils.getAllByText('a.md').length).toBeGreaterThan(1)
    await press('edit')
    expect(document.querySelector('textarea')).toBeTruthy()
    await press('exitEdit')
    expect(document.querySelector('textarea')).toBeNull()
    await press('closeTab')
    expect(utils.getAllByText('a.md')).toHaveLength(1)
    await press('closeTab')
    expect(api.closeWindow).toHaveBeenCalled()
  })
  it('closes and opens a folder with the arrow keys', async () => {
    api.listFiles.mockImplementation(async (p) => {
      if (!p) return { currentPath: '/r', items: [
        { path: '/r/src', name: 'src', isDirectory: true },
        { path: '/r/a.md', name: 'a.md', isDirectory: false },
      ] }
      if (p === '/r/src') return { currentPath: '/r/src', items: [{ path: '/r/src/x.md', name: 'x.md', isDirectory: false }] }
      return { currentPath: p, items: [] }
    })
    const utils = await start()
    const explorer = utils.getByLabelText('Switch project: r').closest('[tabindex="0"]')
    act(() => explorer.focus())
    expect(utils.getByRole('treeitem', { name: /src/ }).getAttribute('aria-expanded')).toBe('false')
    await press('fold', 1)   // →
    expect(await utils.findByRole('treeitem', { name: /x\.md/ })).toBeTruthy()
    expect(utils.getByRole('treeitem', { name: /src/ }).getAttribute('aria-expanded')).toBe('true')
    await press('fold')      // ←
    expect(utils.getByRole('treeitem', { name: /src/ }).getAttribute('aria-expanded')).toBe('false')
  })
  it('keeps ⌘W from the tab while the explorer menu is open', async () => {
    const utils = await start()
    const explorer = utils.getByLabelText('Switch project: r').closest('[tabindex="0"]')
    act(() => explorer.focus())
    await press('open')
    expect(utils.getAllByText('a.md').length).toBeGreaterThan(1)
    fireEvent.contextMenu(utils.getByRole('treeitem', { name: /a\.md/ }), { clientX: 80, clientY: 80 })
    expect(utils.getByRole('menu')).toBeTruthy()
    await press('closeTab')
    expect(utils.getAllByText('a.md').length).toBeGreaterThan(1)
    expect(api.closeWindow).not.toHaveBeenCalled()
    fireEvent.keyDown(window, { key: 'Escape' }); await settle()
    expect(utils.queryByRole('menu')).toBeNull()
  })
  it('comes back to the tab on ⌘W from the dashboard, and quits only when no tabs are left', async () => {
    const utils = await start()
    await openTheFile(utils)
    expect(utils.getByRole('button', { name: 'Copy' })).toBeTruthy()
    await press('changes')
    expect(utils.queryByRole('button', { name: 'Copy' })).toBeNull()
    await press('closeTab')
    expect(api.closeWindow).not.toHaveBeenCalled()
    expect(utils.getByRole('button', { name: 'Copy' })).toBeTruthy()
    await press('closeTab')   // the tab that came back
    expect(utils.queryByRole('button', { name: 'Copy' })).toBeNull()
    await press('closeTab')   // no tabs left: the window closes
    expect(api.closeWindow).toHaveBeenCalledTimes(1)
  })
  it('leaves Space to a focused control and scrolls the document with it', async () => {
    const utils = await start()
    await openTheFile(utils)
    const copy = utils.getByRole('button', { name: 'Copy' })
    const onButton = keyEvent(' ')
    fireEvent(copy, onButton)
    expect(onButton.defaultPrevented).toBe(false)
    const onText = keyEvent(' ')
    fireEvent(utils.getByText('hello'), onText)
    expect(onText.defaultPrevented).toBe(true)
  })
  it('prevents the default of ⌘W while the explorer menu is open, keeping menu and tab', async () => {
    const utils = await start()
    await openTheFile(utils)
    fireEvent.contextMenu(utils.getByRole('treeitem', { name: /a\.md/ }), { clientX: 80, clientY: 80 })
    const event = keyEvent('w', { metaKey: true })
    fireEvent(window, event)
    expect(event.defaultPrevented).toBe(true)
    expect(utils.getByRole('menu')).toBeTruthy()
    expect(utils.getAllByText('a.md').length).toBeGreaterThan(1)
    expect(utils.getByRole('button', { name: 'Copy' })).toBeTruthy()
    expect(api.closeWindow).not.toHaveBeenCalled()
  })
})

describe('StatusBar and HelpPanel', () => {
  it('the bar shows only active keys of the situation and where you are, with nothing to press', () => {
    const utils = render(<StatusBar context="view" path="docs/a.md" lineCount={117} branch="main" state="Unsaved" />)
    expect(utils.container.textContent).toBe('EEdit⌘FSearch⌘POpen file?Shortcuts⎇ main · docs/a.md · 117 linesUnsaved')
    expect(utils.container.querySelector('button, a, [tabindex]')).toBeNull()
  })
  const help = (props) => render(<HelpPanel theme="light" palette="indigo" onTheme={() => {}} onPalette={() => {}} onClose={() => {}} version="1.2.0" {...props} />)
  it('lists every active shortcut once, hides pending ones, and picks brightness and color', () => {
    const onTheme = vi.fn(), onPalette = vi.fn()
    const utils = help({ onTheme, onPalette })
    const active = Object.values(SHORTCUTS).filter(s => !s.pending)
    const pending = Object.values(SHORTCUTS).filter(s => s.pending)
    expect(utils.container.querySelectorAll('dd')).toHaveLength(active.length)
    for (const s of pending) expect(utils.container.textContent).not.toContain(s.label)
    fireEvent.click(utils.getByText('Dark')); fireEvent.click(utils.getByText('Rust'))
    fireEvent.keyDown(utils.getByRole('radio', { name: 'Light' }), { key: 'ArrowRight' })
    expect(onTheme.mock.calls).toEqual([['dark'], ['dark']])
    expect(onPalette).toHaveBeenCalledWith('rust')
  })
  it('keeps shortcut rows at least one line tall so a long label cannot overlap', () => {
    const utils = help()
    const rows = [...utils.container.querySelectorAll('dt')].map(dt => dt.parentElement)
    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(row.style.minHeight).toBe('22px')
      expect(row.style.height).toBe('')
    }
  })
  it('scrolls inside when the list is taller than the window', () => {
    const utils = help()
    const dialog = utils.getByRole('dialog')
    const pane = [...dialog.querySelectorAll('div')].find(el => el.style.overflowY === 'auto')
    expect(dialog.style.maxHeight).toContain('100vh')
    expect(dialog.style.overflow).toBe('hidden')
    expect(pane).toBeTruthy()
    expect(pane.style.overflowY).toBe('auto')
    expect(pane.style.minHeight).toBe('0')
  })
  it('opens the GitHub link through onOpenLink without navigating the page', () => {
    const onOpenLink = vi.fn()
    const utils = help({ onOpenLink })
    const link = utils.getByText('GitHub ↗')
    const clicked = fireEvent.click(link)
    expect(clicked).toBe(false)
    expect(onOpenLink).toHaveBeenCalledWith('https://github.com/solpop-arch/vibe')
  })
  it('holds the focus (including the scroll pane), keeps keys from the app and closes on Esc, returning focus', () => {
    const outside = document.body.appendChild(document.createElement('button'))
    outside.focus()
    const onClose = vi.fn(), heard = vi.fn()
    const utils = help({ onClose })
    window.addEventListener('keydown', heard)
    const dialog = utils.getByRole('dialog')
    expect(document.activeElement).toBe(dialog)
    const visited = new Set()
    for (let i = 0; i < 12; i++) {
      fireEvent.keyDown(document.activeElement, { key: 'Tab' })
      visited.add(document.activeElement.tagName)
      expect(dialog.contains(document.activeElement)).toBe(true)
    }
    expect(visited.has('DIV')).toBe(true)
    fireEvent.keyDown(document.activeElement, { key: 'e' })
    fireEvent.keyDown(document.activeElement, { key: 'Escape' })
    expect(onClose).toHaveBeenCalled()
    expect(heard).not.toHaveBeenCalled()
    utils.unmount()
    expect(document.activeElement).toBe(outside)
    window.removeEventListener('keydown', heard)
    outside.remove()
  })
})
