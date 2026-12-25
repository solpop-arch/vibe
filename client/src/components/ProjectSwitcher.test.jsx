// @vitest-environment jsdom
// The shared list, the project switcher, the file finder and the first screen.
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { render, fireEvent, cleanup, act } from '@testing-library/react'
import { useState } from 'react'

import ListPanel from './ListPanel'
import ProjectSwitcher, { ProjectButton, SidebarHeader, CollapsedLead } from './ProjectSwitcher'
import QuickOpen, { quickOpenItems } from './QuickOpen'
import NoRootScreen from './NoRootScreen'
import * as store from '../projectStore'

afterEach(cleanup)
beforeEach(() => localStorage.clear())

const press = (key, extra) => fireEvent.keyDown(document.activeElement, { key, ...extra })
const type = (utils, text) => fireEvent.change(utils.getByRole('combobox'), { target: { value: text } })
const options = (utils) => utils.queryAllByRole('option')
const selected = (utils) => options(utils).find(o => o.getAttribute('aria-selected') === 'true')?.textContent
const settle = () => act(() => new Promise(r => setTimeout(r, 0)))
const list = ['alpha', 'beta', 'gamma'].map(n => ({ id: n, name: n }))
const panel = (props) => render(<ListPanel label="L" placeholder="Find" items={list} onSelect={() => {}} onClose={() => {}} {...props} />)

const listen = () => {
  const heard = vi.fn()
  window.addEventListener('keydown', heard)
  return { heard, stop: () => window.removeEventListener('keydown', heard) }
}

describe('ListPanel', () => {
  it('is a combobox over a listbox and points at the selected row', () => {
    const utils = panel()
    const box = utils.getByRole('combobox')
    expect(document.activeElement).toBe(box)
    expect(box.getAttribute('aria-controls')).toBe(utils.getByRole('listbox').id)
    expect(box.getAttribute('aria-activedescendant')).toBe(options(utils)[0].id)
  })
  it('↑↓ go around, Enter picks, and none of it reaches the app', () => {
    const onSelect = vi.fn()
    const utils = panel({ onSelect })
    const { heard, stop } = listen()
    press('ArrowUp'); expect(selected(utils)).toBe('gamma')
    press('ArrowDown'); expect(selected(utils)).toBe('alpha')
    press('ArrowDown'); press('Enter'); press('d'); press(' ')
    expect(onSelect.mock.calls.map(c => c[0].id)).toEqual(['beta'])
    expect(heard).not.toHaveBeenCalled()
    stop()
  })
  it('does not act on Enter or arrows while Hangul is being composed', () => {
    const onSelect = vi.fn()
    const utils = panel({ onSelect })
    press('Enter', { isComposing: true })
    press('Enter', { keyCode: 229 })
    press('ArrowDown', { isComposing: true })
    expect(onSelect).not.toHaveBeenCalled()
    expect(selected(utils)).toBe('alpha')
  })
  it('Esc closes without reaching the app; command keys pass through', () => {
    const onClose = vi.fn()
    panel({ onClose })
    const { heard, stop } = listen()
    press('Escape')
    expect(onClose).toHaveBeenCalledTimes(1)
    expect(heard).not.toHaveBeenCalled()
    press('o', { metaKey: true })
    expect(heard).toHaveBeenCalledTimes(1)
    stop()
  })
  it('gives the focus back to where it was', () => {
    const Host = () => {
      const [open, setOpen] = useState(false)
      return <>
        <button onClick={() => setOpen(true)}>trigger</button>
        {open && <ListPanel label="L" placeholder="Find" items={list} onSelect={() => {}} onClose={() => setOpen(false)} />}
      </>
    }
    const utils = render(<Host />)
    const trigger = utils.getByText('trigger')
    trigger.focus(); fireEvent.click(trigger)
    press('Escape')
    expect(document.activeElement).toBe(trigger)
  })
  it('selects by the mouse and closes on a press outside', () => {
    const onSelect = vi.fn(), onClose = vi.fn()
    const utils = panel({ onSelect, onClose })
    fireEvent.mouseMove(utils.getByText('gamma'))
    expect(selected(utils)).toBe('gamma')
    fireEvent.click(utils.getByText('gamma'))
    expect(onSelect.mock.calls[0][0].id).toBe('gamma')
    fireEvent.mouseDown(utils.getByText('gamma'))
    expect(onClose).not.toHaveBeenCalled()
    fireEvent.mouseDown(document.body)
    expect(onClose).toHaveBeenCalled()
  })
  it('draws only the rows in view, however many there are', () => {
    const many = Array.from({ length: 5000 }, (_, i) => ({ id: `${i}`, name: `item ${i}` }))
    const utils = panel({ items: many })
    expect(options(utils).length).toBeLessThan(40)
    expect(options(utils)[0].getAttribute('aria-setsize')).toBe('5000')
    press('ArrowUp')
    expect(selected(utils)).toBe('item 4999')
    expect(options(utils).length).toBeLessThan(40)
  })
  it('⌘⌫ removes only when the search box is empty, and never leaks out', () => {
    const onRemove = vi.fn()
    const utils = panel({ onRemove })
    const { heard, stop } = listen()
    type(utils, 'be')
    const typedBackspace = fireEvent.keyDown(document.activeElement, { key: 'Backspace', metaKey: true })
    expect(typedBackspace).toBe(true)
    expect(onRemove).not.toHaveBeenCalled()
    expect(heard).not.toHaveBeenCalled()
    type(utils, '')
    const emptyBackspace = fireEvent.keyDown(document.activeElement, { key: 'Backspace', metaKey: true })
    expect(emptyBackspace).toBe(false)
    expect(onRemove).toHaveBeenCalledWith(expect.objectContaining({ id: 'alpha' }))
    expect(heard).not.toHaveBeenCalled()
    stop()
  })
})

const projects = ['orbit', 'pitfact', 'market-briefing-kr', 'market-briefing-us'].map(n => ({ path: `/Users/demo/code/${n}`, name: n }))
const [orbit, pitfact, kr] = projects.map(p => p.path)
const switcher = (props) => {
  const fns = { onSwitch: vi.fn(), onAddFolder: vi.fn(), onRemove: vi.fn(() => 'token'), onUndo: vi.fn(), onClose: vi.fn() }
  const utils = render(<ProjectSwitcher projects={projects} currentPath={orbit} previousPath={kr} {...fns} {...props} />)
  return { ...utils, ...fns }
}

describe('ProjectSwitcher', () => {
  it('opens on the previous project, in a fixed order, with ⌘ numbers and the current one marked', async () => {
    const utils = switcher()
    expect(options(utils).map(o => o.textContent)).toEqual(['orbit', 'pitfact', 'market-briefing-kr', 'market-briefing-us'])
    expect(selected(utils)).toBe('market-briefing-kr')
    expect(utils.getByRole('listbox').textContent).toBe('orbit✓pitfact⌘2market-briefing-kr×⌘3market-briefing-us⌘4')
    press('Enter'); await settle()
    expect(utils.onSwitch).toHaveBeenCalledWith(kr)
    expect(utils.onClose).toHaveBeenCalled()
  })
  it('only closes when the current project is picked', async () => {
    const utils = switcher()
    press('ArrowUp'); press('ArrowUp'); press('Enter'); await settle()
    expect(utils.onSwitch).not.toHaveBeenCalled()
    expect(utils.onClose).toHaveBeenCalled()
  })
  it('filters by name and shows the path where two names are alike', () => {
    const utils = switcher()
    type(utils, 'mbk')
    expect(options(utils).map(o => o.textContent)).toEqual(['market-briefing-kr'])
    const twins = [{ path: '/Users/demo/a/app', name: 'app' }, { path: '/Users/demo/b/app', name: 'app' }]
    cleanup()
    expect(options(switcher({ projects: twins }))[0].textContent).toBe('app~/a/app')
  })
  it('⌘⌫ with a query clears the query and removes nothing', () => {
    const utils = switcher()
    type(utils, 'mbk')
    expect(utils.getByRole('combobox').value).toBe('mbk')
    press('Backspace', { metaKey: true })
    expect(utils.getByRole('combobox').value).toBe('')
    expect(utils.onRemove).not.toHaveBeenCalled()
    press('Backspace', { metaKey: true })
    expect(utils.onRemove).toHaveBeenCalledTimes(1)
  })
  it('removes with ⌘⌫ or × at once and can undo it', () => {
    const utils = switcher()
    press('Backspace', { metaKey: true })
    expect(utils.onRemove).toHaveBeenLastCalledWith(kr)
    expect(utils.getByRole('status').textContent).toContain('Removed market-briefing-kr')
    fireEvent.click(utils.getByText('Undo'))
    expect(utils.onUndo).toHaveBeenCalledWith('token')
    expect(utils.queryByRole('status')).toBeNull()
    fireEvent.mouseMove(utils.getByText('pitfact'))
    fireEvent.click(utils.getByLabelText('Remove pitfact from the list'))
    expect(utils.onRemove).toHaveBeenLastCalledWith(pitfact)
    press('z', { metaKey: true })
    expect(utils.onUndo).toHaveBeenCalledTimes(2)
  })
  it('says a folder is gone without showing the system error', async () => {
    const utils = switcher({ onSwitch: vi.fn(() => Promise.reject(new Error('IO error: No such file (os error 2)'))) })
    press('Enter'); await settle()
    expect(utils.getByRole('listbox').textContent).toContain('Folder not found')
    expect(utils.container.textContent).not.toContain('os error')
    expect(utils.onClose).not.toHaveBeenCalled()
    expect(utils.getByLabelText('Remove market-briefing-kr from the list')).toBeTruthy()
  })
  it('has Add folder pinned under the list', () => {
    const utils = switcher()
    fireEvent.click(utils.getByText('Add folder…'))
    expect(utils.onAddFolder).toHaveBeenCalled()
  })
  it('the header button, the sidebar line and the collapsed lead report presses', () => {
    const f = { toggle: vi.fn(), changes: vi.fn(), file: vi.fn(), help: vi.fn(), expand: vi.fn() }
    const utils = render(<>
      <SidebarHeader name="market-briefing-kr" branch="main" changedCount={3} onToggle={f.toggle} onShowChanged={f.changes} onNewFile={f.file} onHelp={f.help} />
      <CollapsedLead name="orbit" onToggle={f.toggle} onExpand={f.expand} />
    </>)
    fireEvent.click(utils.getByLabelText('Switch project: market-briefing-kr'))
    fireEvent.click(utils.getByText('3 changed'))
    fireEvent.click(utils.getByLabelText('New file'))
    fireEvent.click(utils.getByLabelText('Shortcuts and appearance'))
    fireEvent.click(utils.getByLabelText('Show sidebar'))
    expect([f.toggle, f.changes, f.file, f.help, f.expand].map(m => m.mock.calls.length)).toEqual([1, 1, 1, 1, 1])
    expect(utils.getByLabelText('Switch project: market-briefing-kr').textContent).toBe('market-briefing-kr▾')
  })
  it('a press on its own button does not count as outside', () => {
    const onClose = vi.fn()
    const utils = render(<><ProjectButton name="orbit" open /><ListPanel label="L" placeholder="Find" items={list} onSelect={() => {}} onClose={onClose} /></>)
    fireEvent.mouseDown(utils.getByLabelText('Switch project: orbit'))
    expect(onClose).not.toHaveBeenCalled()
  })
})

const root = '/r'
const files = [
  { path: '/r/a.md', name: 'a.md', modifiedMs: 9 },
  { path: '/r/docs/b.md', name: 'b.md', modifiedMs: 1 },
  { path: '/r/src/c.js', name: 'c.js', modifiedMs: 5 },
]
const gitFiles = new Map([['/r/docs/b.md', 'modified'], ['/r/src/c.js', 'untracked']])

describe('QuickOpen', () => {
  it('lists changed files first, newest on top, then the rest by path', () => {
    const items = quickOpenItems({ files, rootPath: root, gitFiles, openPaths: new Set(['/r/a.md']) })
    expect(items.map(i => [i.path, i.hint, i.detail])).toEqual([['src/c.js', '', 'src/'], ['docs/b.md', '', 'docs/'], ['a.md', 'open', '']])
  })
  it('opens with Enter, skipping the file already on screen', () => {
    const onOpen = vi.fn(), onClose = vi.fn()
    const utils = render(<QuickOpen files={files} rootPath={root} gitFiles={gitFiles} currentPath="/r/src/c.js" onOpen={onOpen} onClose={onClose} />)
    press('Enter')
    expect(onOpen).toHaveBeenCalledWith({ path: '/r/docs/b.md', name: 'b.md', isDirectory: false })
    expect(onClose).toHaveBeenCalled()
    type(utils, 'docs')
    expect(options(utils).map(o => o.textContent)).toEqual(['●b.mddocs/'])
  })
  it('says when it is loading or only partly listed', () => {
    const utils = render(<QuickOpen files={[]} rootPath={root} loading partial onOpen={() => {}} onClose={() => {}} />)
    expect(utils.container.textContent).toContain('Loading files…')
    expect(utils.container.textContent).toContain('only part of it is listed')
  })
})

describe('first screen', () => {
  const Host = ({ onOpen = () => {} }) => {
    const [list_, setList] = useState(() => store.loadProjects())
    return <NoRootScreen projects={list_} onOpen={onOpen} onPick={() => {}} onProjectsChange={setList} />
  }
  beforeEach(() => { for (let i = 1; i <= 12; i++) store.addProject(`/Users/demo/p${i}`) })

  it('uses the same list, with numbers only up to ⌘9', () => {
    const onOpen = vi.fn()
    const utils = render(<Host onOpen={onOpen} />)
    expect(utils.container.textContent).toContain('⌘9')
    expect(utils.container.textContent).not.toContain('⌘10')
    type(utils, 'p12'); press('Enter')
    expect(onOpen).toHaveBeenCalledWith('/Users/demo/p12')
  })
  it('removes without a question and undoes', () => {
    const utils = render(<Host />)
    press('Backspace', { metaKey: true })
    expect(store.loadProjects()).toHaveLength(11)
    expect(utils.queryByRole('alertdialog')).toBeNull()
    fireEvent.click(utils.getByText('Undo'))
    expect(store.loadProjects().map(p => p.name)[0]).toBe('p1')
  })
  it('reorders by dragging a row', () => {
    const utils = render(<Host />)
    fireEvent(utils.getByText('p1'), new MouseEvent('pointerdown', { button: 0, clientY: 10, bubbles: true }))
    fireEvent(window, new MouseEvent('pointermove', { clientY: 100, bubbles: true }))
    fireEvent(window, new MouseEvent('pointerup', { bubbles: true }))
    expect(store.loadProjects().map(p => p.name).slice(0, 3)).toEqual(['p2', 'p3', 'p1'])
  })
})
