// @vitest-environment jsdom
// Palette and brightness: default, picking, remembering, unknown values, keyboard.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, act } from '@testing-library/react'
import { readFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

vi.mock('@tauri-apps/api/window', () => ({ getCurrentWindow: () => ({ setTitle: vi.fn(), close: vi.fn(), onCloseRequested: async () => () => {}, onFocusChanged: async () => () => {} }) }))
vi.mock('@tauri-apps/api/app', () => ({ getVersion: () => Promise.resolve('0') }))
vi.mock('./api', () => {
  const off = () => Promise.resolve(() => {})
  return {
    getRoot: () => Promise.resolve('/r'), listAllFiles: () => Promise.resolve({ rootPath: '/r', files: [] }),
    gitStatus: () => Promise.resolve({ isRepo: false }), getBrokenLinks: () => Promise.resolve([]),
    getOrphanDocs: () => Promise.resolve([]), getGraphData: () => Promise.resolve(null),
    onFileChanged: off, onLinkIndexReady: off, onOpenRequested: off, takeOpenRequest: () => Promise.resolve(null),
    setUnsaved: () => Promise.resolve(), openExternal: () => Promise.resolve(),
  }
})
vi.mock('./components/FileExplorer', () => ({ default: () => null }))
vi.mock('./components/FileViewer', () => ({ default: () => null }))
vi.mock('./components/Dashboard', () => ({ default: () => null }))

import App from './App'

const CLIENT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const root = document.documentElement
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const start = async () => {
  const utils = render(<App />)
  await settle()
  return utils
}
const openHelp = async (utils) => {
  fireEvent.keyDown(document.activeElement || window, { key: '?' })
  await settle()
  return utils.getByRole('dialog', { name: 'Shortcuts and appearance' })
}
const checked = (utils) => utils.getAllByRole('radio').filter(e => e.getAttribute('aria-checked') === 'true').map(e => e.textContent)
const press = (key, extra) => fireEvent.keyDown(document.activeElement, { key, ...extra })
const boot = () => new Function(readFileSync(resolve(CLIENT, 'public/appearance.js'), 'utf8'))()

beforeEach(() => { root.removeAttribute('data-theme'); root.removeAttribute('data-palette') })

describe('before the first paint', () => {
  it('applies the saved brightness and palette; Indigo and light by default', () => {
    boot()
    expect([root.getAttribute('data-theme'), root.getAttribute('data-palette')]).toEqual(['', 'indigo'])
    localStorage.setItem('vibe-theme', 'dark'); localStorage.setItem('vibe-palette', 'rust')
    boot()
    expect([root.getAttribute('data-theme'), root.getAttribute('data-palette')]).toEqual(['dark', 'rust'])
  })
  it('is loaded by the page ahead of the app', () => {
    const html = readFileSync(resolve(CLIENT, 'index.html'), 'utf8')
    expect(html.indexOf('<script src="/appearance.js"></script>')).toBeGreaterThan(-1)
    expect(html.indexOf('/appearance.js')).toBeLessThan(html.indexOf('<body>'))
  })
})

describe('appearance in HelpPanel', () => {
  it('starts as light Indigo and marks both', async () => {
    const utils = await start()
    await openHelp(utils)
    expect(checked(utils)).toEqual(['Light', 'Indigo'])
    expect(root.getAttribute('data-palette')).toBe('indigo')
  })
  it('picks brightness and color and remembers them', async () => {
    const utils = await start()
    await openHelp(utils)
    fireEvent.click(utils.getByRole('radio', { name: 'Rust' }))
    fireEvent.click(utils.getByRole('radio', { name: 'Dark' }))
    expect([root.getAttribute('data-theme'), root.getAttribute('data-palette')]).toEqual(['dark', 'rust'])
    expect([localStorage.getItem('vibe-theme'), localStorage.getItem('vibe-palette')]).toEqual(['dark', 'rust'])
    utils.unmount()
    const again = await start()
    await openHelp(again)
    expect(checked(again)).toEqual(['Dark', 'Rust'])
  })
  it('falls back to Indigo for a value it does not know', async () => {
    localStorage.setItem('vibe-palette', 'teal')
    await start()
    expect(root.getAttribute('data-palette')).toBe('indigo')
    expect(localStorage.getItem('vibe-palette')).toBe('indigo')
  })
  it('works from the keyboard, and Esc closes it without reaching the app', async () => {
    const origin = document.body.appendChild(document.createElement('button'))
    origin.focus()
    const utils = await start()
    const dialog = await openHelp(utils)
    const heard = vi.fn()
    window.addEventListener('keydown', heard)
    expect(document.activeElement).toBe(dialog)
    press('Tab')
    expect(document.activeElement).toBe(utils.getByRole('radio', { name: 'Light' }))
    press('ArrowRight')
    expect(root.getAttribute('data-theme')).toBe('dark')
    press('Tab')
    expect(document.activeElement).toBe(utils.getByRole('radio', { name: 'Indigo' }))
    press('ArrowRight')
    expect(root.getAttribute('data-palette')).toBe('rust')
    press('d')
    press('Escape')
    expect(utils.queryByRole('dialog')).toBeNull()
    expect(document.activeElement).toBe(origin)
    expect(heard).not.toHaveBeenCalled()
    window.removeEventListener('keydown', heard)
    origin.remove()
  })
  it('closes on an outside click, and ⌘⇧L still switches brightness', async () => {
    const utils = await start()
    const dialog = await openHelp(utils)
    fireEvent.keyDown(document.activeElement, { key: 'l', metaKey: true, shiftKey: true })
    expect(root.getAttribute('data-theme')).toBe('dark')
    expect(checked(utils)).toEqual(['Dark', 'Indigo'])
    fireEvent.mouseDown(dialog.parentElement)
    expect(utils.queryByRole('dialog')).toBeNull()
  })
})
