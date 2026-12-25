// @vitest-environment jsdom
// Characterization tests: pin FileExplorer's current behavior before splitting it up.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor, act, cleanup } from '@testing-library/react'

vi.mock('../api', () => ({
  listFiles: vi.fn(),
  createItem: vi.fn(() => Promise.resolve()),
  renameItem: vi.fn(() => Promise.resolve()),
  deleteItem: vi.fn(() => Promise.resolve()),
}))

import * as api from '../api'
import FileExplorer from './FileExplorer'

const ROOT = '/r'
const f = (name, dir = ROOT) => ({ name, path: `${dir}/${name}`, isDirectory: false })
const d = (name, dir = ROOT) => ({ name, path: `${dir}/${name}`, isDirectory: true })

let tree
const setTree = () => {
  tree = {
    [ROOT]: [d('src'), d('docs'), f('a.md'), f('b.js')],
    [`${ROOT}/src`]: [d('deep', `${ROOT}/src`), f('main.js', `${ROOT}/src`)],
    [`${ROOT}/src/deep`]: [f('x.js', `${ROOT}/src/deep`)],
    [`${ROOT}/docs`]: [],
  }
  api.listFiles.mockImplementation(async (p) => {
    const path = p || ROOT
    return { currentPath: path, items: tree[path] || [] }
  })
}

const mount = async (over = {}) => {
  const props = {
    onFileSelect: vi.fn(), isFocused: true, onFocus: vi.fn(), innerRef: null,
    refreshKey: 0, activeFilePath: null,
    changedFiles: new Set(), gitFiles: new Map(), gitInfo: null, ...over,
  }
  const utils = render(<FileExplorer {...props} />)
  await screen.findByText('a.md')
  return { props, ...utils }
}
const key = (k, opts = {}) => fireEvent.keyDown(window, { key: k, ...opts })
const names = () => [...document.querySelectorAll('[draggable], span')].map(e => e.textContent)

beforeEach(() => {
  vi.clearAllMocks()
  setTree()
  // The delete key reads the platform; the Mac one is ⌘⌫.
  Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true })
  Object.assign(navigator, { clipboard: { writeText: vi.fn(() => Promise.resolve()) } })
  window.confirm = vi.fn(() => Promise.resolve(true))
})

describe('FileExplorer listing', () => {
  it('lists root items with a dir slash', async () => {
    await mount()
    expect(screen.getByText('src/')).toBeTruthy()
    expect(screen.getByText('docs/')).toBeTruthy()
    expect(screen.getByText('b.js')).toBeTruthy()
    expect(api.listFiles).toHaveBeenCalledWith('')
  })
  it('click on a directory expands it (fetching once) and collapses on second click', async () => {
    await mount()
    fireEvent.click(screen.getByText('src/'))
    await screen.findByText('main.js')
    expect(api.listFiles).toHaveBeenCalledWith(`${ROOT}/src`)
    fireEvent.click(screen.getByText('src/'))
    await waitFor(() => expect(screen.queryByText('main.js')).toBeNull())
    fireEvent.click(screen.getByText('src/'))
    await screen.findByText('main.js')
    expect(api.listFiles.mock.calls.filter(c => c[0] === `${ROOT}/src`)).toHaveLength(1)
  })
  it('click on a file selects it', async () => {
    const { props } = await mount()
    fireEvent.click(screen.getByText('a.md'))
    expect(props.onFileSelect).toHaveBeenCalledWith(expect.objectContaining({ path: `${ROOT}/a.md` }))
  })
  it('children render in tree order under their parent', async () => {
    await mount()
    fireEvent.click(screen.getByText('src/'))
    await screen.findByText('main.js')
    const order = ['src/', 'deep/', 'main.js', 'docs/', 'a.md', 'b.js'].map(t => screen.getByText(t))
    for (let i = 0; i < order.length - 1; i++) {
      expect(order[i].compareDocumentPosition(order[i + 1]) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    }
  })
  it('sets file rows draggable with the path as drag data', async () => {
    await mount()
    const row = screen.getByText('a.md').closest('[draggable]')
    expect(row.getAttribute('draggable')).toBe('true')
    expect(screen.getByText('src/').closest('[draggable]').getAttribute('draggable')).toBe('false')
    const setData = vi.fn()
    fireEvent.dragStart(row, { dataTransfer: { setData, effectAllowed: '' } })
    expect(setData).toHaveBeenCalledWith('text/plain', `${ROOT}/a.md`)
  })
})

describe('FileExplorer keyboard navigation', () => {
  const isSel = (text) => screen.getByText(text).closest('[draggable]').style.borderLeft.includes('var(--accent)')
  it('ArrowDown/ArrowUp move the selection and clamp at the ends', async () => {
    await mount()
    expect(isSel('src/')).toBe(true)
    key('ArrowDown'); expect(isSel('docs/')).toBe(true)
    key('ArrowUp'); key('ArrowUp'); expect(isSel('src/')).toBe(true)
    for (let i = 0; i < 10; i++) key('ArrowDown')
    expect(isSel('b.js')).toBe(true)
  })
  it('Enter toggles a directory and opens a file', async () => {
    const { props } = await mount()
    key('Enter')
    await screen.findByText('main.js')
    key('ArrowDown'); key('ArrowDown')   // deep/, main.js
    key('Enter')
    expect(props.onFileSelect).toHaveBeenCalledWith(expect.objectContaining({ name: 'main.js' }))
  })
  it('Backspace collapses the parent directory and selects it', async () => {
    await mount()
    key('Enter')
    await screen.findByText('main.js')
    key('ArrowDown'); key('ArrowDown')
    key('Backspace')
    await waitFor(() => expect(screen.queryByText('main.js')).toBeNull())
    expect(isSel('src/')).toBe(true)
  })
  it('ignores keys when not focused', async () => {
    const { props } = await mount({ isFocused: false })
    key('Enter'); key('a')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(props.onFileSelect).not.toHaveBeenCalled()
  })
  it('c copies the selected path', async () => {
    await mount()
    key('ArrowDown'); key('ArrowDown')
    key('c')
    expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${ROOT}/a.md`)
  })
})

describe('FileExplorer create / rename / delete', () => {
  it('a on a file creates a sibling in its parent; Enter submits', async () => {
    await mount()
    key('ArrowDown'); key('ArrowDown')   // a.md (root level)
    key('a')
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'new.md' } })
    fireEvent.submit(input.closest('form'))
    await waitFor(() => expect(api.createItem).toHaveBeenCalledWith(`${ROOT}/new.md`, false))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })
  it('Shift+A on a directory creates a folder inside it and expands it', async () => {
    await mount()
    key('a', { shiftKey: true })
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'sub' } })
    fireEvent.submit(input.closest('form'))
    await waitFor(() => expect(api.createItem).toHaveBeenCalledWith(`${ROOT}/src/sub`, true))
    await screen.findByText('main.js')   // directory got expanded
  })
  it('empty name cancels without calling the API; Escape cancels too', async () => {
    await mount()
    key('a')
    let input = await screen.findByRole('textbox')
    fireEvent.submit(input.closest('form'))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
    expect(api.createItem).not.toHaveBeenCalled()
    key('a')
    input = await screen.findByRole('textbox')
    fireEvent.keyDown(input, { key: 'Escape' })
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })
  it('header + button starts a root-level file creation; without header nothing is drawn', async () => {
    await mount()
    expect(screen.queryByLabelText('New file')).toBeNull()
    cleanup()
    await mount({ header: { name: 'r', open: false, onToggle: vi.fn(), onShowChanged: vi.fn(), onHelp: vi.fn() } })
    fireEvent.click(screen.getByLabelText('New file'))
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'z.txt' } })
    fireEvent.submit(input.closest('form'))
    await waitFor(() => expect(api.createItem).toHaveBeenCalledWith(`${ROOT}/z.txt`, false))
    await waitFor(() => expect(screen.queryByRole('textbox')).toBeNull())
  })
  it('r renames the selected item with the name prefilled', async () => {
    await mount()
    key('ArrowDown'); key('ArrowDown')
    key('r')
    const input = await screen.findByRole('textbox')
    expect(input.value).toBe('a.md')
    fireEvent.change(input, { target: { value: 'c.md' } })
    fireEvent.submit(input.closest('form'))
    await waitFor(() => expect(api.renameItem).toHaveBeenCalledWith(`${ROOT}/a.md`, `${ROOT}/c.md`))
  })
  it('rename inside a subfolder refreshes that folder', async () => {
    await mount()
    key('Enter'); await screen.findByText('main.js')
    key('ArrowDown'); key('ArrowDown'); key('r')
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'm2.js' } })
    api.listFiles.mockClear()
    fireEvent.submit(input.closest('form'))
    await waitFor(() => expect(api.renameItem).toHaveBeenCalledWith(`${ROOT}/src/main.js`, `${ROOT}/src/m2.js`))
    await waitFor(() => expect(api.listFiles).toHaveBeenCalledWith(`${ROOT}/src`))
  })
  it('⌘⌫ asks for confirmation; declining does nothing', async () => {
    await mount()
    window.confirm = vi.fn(() => Promise.resolve(false))
    key('Backspace', { metaKey: true })
    expect(window.confirm).toHaveBeenCalledWith('Move src to Trash?')
    expect(api.deleteItem).not.toHaveBeenCalled()
  })
  it('⌘⌫ deletes the selected item, closes the viewer if it was open, moves selection up at the end', async () => {
    const { props } = await mount({ activeFilePath: `${ROOT}/b.js` })
    // activeFilePath selects b.js (last)
    await waitFor(() => expect(screen.getByText('b.js').closest('[draggable]').style.borderLeft).toContain('accent'))
    key('Backspace', { metaKey: true })
    await waitFor(() => expect(api.deleteItem).toHaveBeenCalledWith(`${ROOT}/b.js`))
    await waitFor(() => expect(props.onFileSelect).toHaveBeenCalledWith(null))
  })
  it('deleting a file other than the viewed one leaves the viewer alone', async () => {
    const { props } = await mount({ activeFilePath: `${ROOT}/b.js` })
    key('ArrowUp'); key('ArrowUp')   // a.md ... after reveal effect selection is b.js
    await waitFor(() => expect(api.listFiles).toHaveBeenCalled())
    key('Backspace', { metaKey: true })
    await waitFor(() => expect(api.deleteItem).toHaveBeenCalled())
    expect(props.onFileSelect).not.toHaveBeenCalledWith(null)
  })
})

describe('FileExplorer reveal / refresh', () => {
  it('expands parent dirs when the active file changes after the root loaded', async () => {
    const { props, rerender } = await mount()
    rerender(<FileExplorer {...props} activeFilePath={`${ROOT}/src/deep/x.js`} />)
    await screen.findByText('x.js')
    expect(screen.getByText('deep/')).toBeTruthy()
    expect(api.listFiles).toHaveBeenCalledWith(`${ROOT}/src`)
    expect(api.listFiles).toHaveBeenCalledWith(`${ROOT}/src/deep`)
  })
  it('known quirk: an active file set before the root loads is not revealed', async () => {
    await mount({ activeFilePath: `${ROOT}/src/deep/x.js` })
    expect(screen.queryByText('x.js')).toBeNull()
  })
  it('does nothing special for a root-level active file', async () => {
    await mount({ activeFilePath: `${ROOT}/a.md` })
    expect(api.listFiles.mock.calls.map(c => c[0])).toEqual([''])
  })
  it('refreshKey bump re-fetches root and expanded dirs', async () => {
    const { props, rerender } = await mount()
    key('Enter'); await screen.findByText('main.js')
    tree[ROOT] = [...tree[ROOT], f('late.md')]
    tree[`${ROOT}/src`] = [...tree[`${ROOT}/src`], f('fresh.js', `${ROOT}/src`)]
    rerender(<FileExplorer {...props} refreshKey={1} />)
    await screen.findByText('late.md')
    await screen.findByText('fresh.js')
  })
  it('refreshKey 0 does not trigger an extra refresh', async () => {
    await mount()
    expect(api.listFiles).toHaveBeenCalledTimes(1)
  })
})

describe('FileExplorer git decorations', () => {
  it('shows branch and changed count in SidebarHeader when a repo, and nothing when not', async () => {
    const onShowChanged = vi.fn()
    const header = { name: 'r', open: false, onToggle: vi.fn(), onShowChanged, onHelp: vi.fn() }
    const { props, rerender } = await mount({ header, gitInfo: { isRepo: false } })
    expect(screen.queryByText(/⎇/)).toBeNull()
    expect(screen.queryByText(/changed$/)).toBeNull()
    rerender(<FileExplorer {...props} gitInfo={{ isRepo: true, branch: 'main', dirtyCount: 3 }} />)
    expect(screen.getByText('⎇ main')).toBeTruthy()
    fireEvent.click(screen.getByText('3 changed'))
    expect(onShowChanged).toHaveBeenCalledTimes(1)
    rerender(<FileExplorer {...props} gitInfo={{ isRepo: true, branch: null, dirtyCount: 0 }} />)
    expect(screen.getByText('⎇ (detached)')).toBeTruthy()
    expect(screen.queryByText(/changed$/)).toBeNull()
  })
  it('badges files by git state', async () => {
    await mount({ gitFiles: new Map([[`${ROOT}/a.md`, 'modified']]) })
    expect(screen.getByTitle('modified')).toBeTruthy()
  })
  it('collapsed directories show a bubbled badge; expanded ones do not', async () => {
    const gitFiles = new Map([[`${ROOT}/src/deep/x.js`, 'modified']])
    await mount({ gitFiles })
    expect(screen.getAllByTitle('contains changes')).toHaveLength(1)
    key('Enter'); await screen.findByText('main.js')
    // src is expanded now: badge moves down to the collapsed deep/
    expect(screen.getAllByTitle('contains changes')).toHaveLength(1)
    expect(screen.getByText('deep/').closest('[draggable]').querySelector('[title="contains changes"]')).toBeTruthy()
  })
  it('stronger git state wins when bubbling to a directory', async () => {
    const gitFiles = new Map([
      [`${ROOT}/src/main.js`, 'modified'],
      [`${ROOT}/src/deep/x.js`, 'deleted'],
    ])
    await mount({ gitFiles })
    const badge = screen.getByText('src/').closest('[draggable]').querySelector('[title="contains changes"]')
    expect(badge).toBeTruthy()
    const { gitBadgeFor } = await import('../constants')
    expect(badge.textContent).toBe(gitBadgeFor('deleted').glyph)
  })
  it('marks externally changed files', async () => {
    await mount({ changedFiles: new Set([`${ROOT}/a.md`]) })
    const row = screen.getByText('a.md').closest('[draggable]')
    expect(row.querySelector('[role="img"][aria-label="Changed"]')).toBeTruthy()
    expect(screen.getByText('b.js').closest('[draggable]').querySelector('[role="img"][aria-label="Changed"]')).toBeNull()
  })
  it('marks the active file', async () => {
    await mount({ activeFilePath: `${ROOT}/a.md` })
    const dot = screen.getByText('a.md').closest('[draggable]').querySelector('span[style*="border-radius: 50%"]')
    expect(dot).toBeTruthy()
  })
})

describe('FileExplorer asynchronous delete confirm', () => {
  it('does not delete before the answer, nor after a no', async () => {
    let answer
    window.confirm = vi.fn(() => new Promise(r => { answer = r }))
    await mount()
    key('Backspace', { metaKey: true })
    await act(async () => {})
    expect(api.deleteItem).not.toHaveBeenCalled()
    await act(async () => { answer(false) })
    expect(api.deleteItem).not.toHaveBeenCalled()
  })
  it('reports a delete that fails', async () => {
    api.deleteItem.mockImplementationOnce(() => Promise.reject('Couldn\'t move to Trash'))
    const onError = vi.fn()
    await mount({ onError })
    key('Backspace', { metaKey: true })
    await waitFor(() => expect(onError).toHaveBeenCalledWith(expect.stringContaining('Trash')))
  })
})

describe('FileExplorer name errors', () => {
  it('keeps the input and shows why the name was refused', async () => {
    api.createItem.mockImplementationOnce(() => Promise.reject('A file or folder with that name already exists'))
    await mount()
    key('a')
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'a.md' } })
    fireEvent.submit(input.closest('form'))
    expect(await screen.findByText(/already exists/)).toBeTruthy()
    expect(screen.getByRole('textbox').value).toBe('a.md')
  })
})

describe('FileExplorer initialExpanded and onExpandedChange', () => {
  it('restores readable folders, drops unreadable ones, and does not emit empty on first render', async () => {
    api.listFiles.mockImplementation(async (p) => {
      const path = p || ROOT
      if (!(path in tree)) throw new Error('Folder not found')
      return { currentPath: path, items: tree[path] }
    })
    const onExpandedChange = vi.fn()
    await mount({ initialExpanded: [`${ROOT}/src`, `${ROOT}/gone`], onExpandedChange })
    await screen.findByText('main.js')
    expect(onExpandedChange.mock.calls[0]?.[0]).not.toEqual([])
    expect(onExpandedChange).toHaveBeenLastCalledWith([`${ROOT}/src`])
    fireEvent.click(screen.getByText('docs/'))
    await waitFor(() => expect(onExpandedChange).toHaveBeenLastCalledWith([`${ROOT}/src`, `${ROOT}/docs`]))
    fireEvent.click(screen.getByText('src/'))
    await waitFor(() => expect(onExpandedChange).toHaveBeenLastCalledWith([`${ROOT}/docs`]))
  })
})

describe('Explorer tree interactions', () => {
  it('opens folders and moves between children and parents with arrow keys', async () => {
    await mount()
    key('ArrowRight')
    await screen.findByText('main.js')
    expect(screen.getByRole('treeitem', { name: /src/ }).getAttribute('aria-expanded')).toBe('true')
    key('ArrowRight')
    expect(screen.getByRole('treeitem', { name: /deep/ }).getAttribute('aria-selected')).toBe('true')
    key('ArrowLeft')
    expect(screen.getByRole('treeitem', { name: /src/ }).getAttribute('aria-selected')).toBe('true')
    key('ArrowLeft')
    expect(screen.getByRole('treeitem', { name: /src/ }).getAttribute('aria-expanded')).toBe('false')
  })
  it('shows a changed descendant on its collapsed folder', async () => {
    await mount({ changedFiles:new Set(['/r/src/main.js']) })
    expect(screen.getByRole('treeitem', { name:/src/ }).querySelector('[aria-label="Changed"]')).toBeTruthy()
    key('ArrowRight')
    await screen.findByText('main.js')
    expect(screen.getByRole('treeitem', { name:/src/ }).querySelector('[aria-label="Changed"]')).toBeNull()
    expect(screen.getByRole('treeitem', { name:/main.js/ }).querySelector('[aria-label="Changed"]')).toBeTruthy()
  })
  it('inserts a new file input under the selected file parent', async () => {
    await mount()
    key('ArrowRight')
    await screen.findByText('main.js')
    fireEvent.click(screen.getByText('main.js'))
    key('a')
    const input = screen.getByRole('textbox')
    expect(screen.getByText('src/').compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(input.compareDocumentPosition(screen.getByText('deep/')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })
})

it('scrolls keyboard selection into view without scrolling on hover', async () => {
  const scroll = vi.fn()
  const original = Element.prototype.scrollIntoView
  Element.prototype.scrollIntoView = scroll
  try {
    await mount()
    fireEvent.mouseEnter(screen.getByText('docs/'))
    expect(scroll).not.toHaveBeenCalled()
    key('ArrowDown')
    expect(scroll).toHaveBeenCalledWith({ block:'nearest' })
  } finally { Element.prototype.scrollIntoView = original }
})

it('opens a newly created file', async () => {
  const { props } = await mount()
  key('a')
  fireEvent.change(screen.getByRole('textbox'), { target:{ value:'new.md' } })
  fireEvent.submit(screen.getByRole('textbox').closest('form'))
  await waitFor(() => expect(props.onFileSelect).toHaveBeenCalledWith({ path:'/r/src/new.md', name:'new.md', isDirectory:false }))
})

it('does not submit a name while an input method is composing', async () => {
  await mount()
  key('a')
  const input = screen.getByRole('textbox')
  fireEvent.change(input, { target:{ value:'문서' } })
  const event = new KeyboardEvent('keydown', { key:'Enter', bubbles:true, cancelable:true, isComposing:true })
  fireEvent(input, event)
  expect(event.defaultPrevented).toBe(true)
  expect(api.createItem).not.toHaveBeenCalled()
})

it('exposes tree levels and selection on file rows', async () => {
  await mount()
  key('ArrowRight')
  await screen.findByText('main.js')
  const folder = screen.getByRole('treeitem', { name:/src/ })
  const file = screen.getByRole('treeitem', { name:/main.js/ })
  expect(folder.getAttribute('aria-level')).toBe('1')
  expect(folder.getAttribute('aria-selected')).toBe('true')
  expect(file.getAttribute('aria-level')).toBe('2')
  expect(file.hasAttribute('aria-expanded')).toBe(false)
})

const openMenu = (el) => fireEvent.contextMenu(el, { clientX: 120, clientY: 120 })
const menuLabels = () => screen.getAllByRole('menuitem').map(m => m.firstChild.textContent)

describe('Explorer context menu', () => {
  it('selects the row it was opened on', async () => {
    await mount()
    openMenu(screen.getByText('b.js'))
    expect(screen.getByRole('treeitem', { name:/b\.js/ }).getAttribute('aria-selected')).toBe('true')
  })

  it('offers only the two new items on empty space and creates at the top folder', async () => {
    await mount()
    openMenu(screen.getByRole('tree', { name: 'Files' }))
    expect(menuLabels()).toEqual(['New file', 'New folder'])
    fireEvent.click(screen.getByRole('menuitem', { name:/New file/ }))
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'root.md' } })
    fireEvent.submit(input.closest('form'))
    await waitFor(() => expect(api.createItem).toHaveBeenCalledWith(`${ROOT}/root.md`, false))
  })

  it('closes on Escape and on an outside pointer, returning focus to the tree', async () => {
    await mount()
    const tree = screen.getByRole('tree', { name: 'Files' })
    openMenu(screen.getByText('a.md'))
    expect(screen.getByRole('menu')).toBeTruthy()
    key('Escape')
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(document.activeElement).toBe(tree)
    openMenu(screen.getByText('a.md'))
    fireEvent.pointerDown(document.body)
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(document.activeElement).toBe(tree)
  })

  it('does not rename with R while it is open', async () => {
    await mount()
    openMenu(screen.getByText('a.md'))
    key('r')
    expect(screen.queryByRole('textbox')).toBeNull()
    expect(screen.getByRole('menu')).toBeTruthy()
  })

  it('does not act on a held Enter', async () => {
    await mount()
    openMenu(screen.getByText('a.md'))
    fireEvent.keyDown(window, { key: 'Enter', repeat: true })
    expect(screen.getByRole('menu')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    fireEvent.keyDown(window, { key: 'Enter' })
    await waitFor(() => expect(screen.queryByRole('menu')).toBeNull())
    expect(await screen.findByRole('textbox')).toBeTruthy()
  })

  it('asks before moving to the Trash', async () => {
    window.confirm = vi.fn(() => Promise.resolve(false))
    await mount()
    openMenu(screen.getByText('a.md'))
    fireEvent.click(screen.getByRole('menuitem', { name:/Move to Trash/ }))
    await waitFor(() => expect(window.confirm).toHaveBeenCalledWith('Move a.md to Trash?'))
    expect(api.deleteItem).not.toHaveBeenCalled()
    window.confirm = vi.fn(() => Promise.resolve(true))
    openMenu(screen.getByText('a.md'))
    fireEvent.click(screen.getByRole('menuitem', { name:/Move to Trash/ }))
    await waitFor(() => expect(api.deleteItem).toHaveBeenCalledWith(`${ROOT}/a.md`))
  })

  it('opens a focused rename field from the menu', async () => {
    await mount()
    openMenu(screen.getByText('a.md'))
    fireEvent.click(screen.getByRole('menuitem', { name:/Rename/ }))
    const input = await screen.findByRole('textbox')
    expect(input.value).toBe('a.md')
    await waitFor(() => expect(document.activeElement).toBe(input))
  })

  it('opens a focused new-file field from the menu and leaves it open', async () => {
    await mount()
    openMenu(screen.getByText('src/'))
    fireEvent.click(screen.getByRole('menuitem', { name:/New file/ }))
    const input = await screen.findByRole('textbox')
    await waitFor(() => expect(document.activeElement).toBe(input))
    fireEvent.change(input, { target: { value: 'note.md' } })
    expect(screen.getByRole('textbox')).toBeTruthy()
  })
})

describe('FileExplorer platform delete key', () => {
  it('takes Ctrl+⌫ off a Mac and only ⌘⌫ on one', async () => {
    await mount()
    window.confirm = vi.fn(() => Promise.resolve(false))
    Object.defineProperty(navigator, 'platform', { value: 'Win32', configurable: true })
    key('Backspace', { ctrlKey: true })
    expect(window.confirm).toHaveBeenCalledWith('Move src to Trash?')
    window.confirm.mockClear()
    Object.defineProperty(navigator, 'platform', { value: 'MacIntel', configurable: true })
    key('Backspace', { ctrlKey: true })
    expect(window.confirm).not.toHaveBeenCalled()
    key('Backspace', { metaKey: true })
    expect(window.confirm).toHaveBeenCalledWith('Move src to Trash?')
  })
})

describe('FileExplorer keys on controls', () => {
  it('lets Enter press a header button and still opens the selected row', async () => {
    const header = { name: 'r', open: false, onToggle: vi.fn(), onShowChanged: vi.fn(), onHelp: vi.fn() }
    const { props } = await mount({ header })
    const help = screen.getByLabelText('Shortcuts and appearance')
    help.focus()
    const onButton = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    fireEvent(help, onButton)
    expect(onButton.defaultPrevented).toBe(false)
    expect(props.onFileSelect).not.toHaveBeenCalled()
    key('ArrowDown'); key('ArrowDown')   // a.md
    const row = screen.getByRole('treeitem', { name: /a\.md/ })
    const onRow = new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })
    fireEvent(row, onRow)
    expect(onRow.defaultPrevented).toBe(true)
    expect(props.onFileSelect).toHaveBeenCalledWith(expect.objectContaining({ name: 'a.md' }))
  })
})

describe('FileExplorer keys outside the tree', () => {
  it('ignores its keys while the dashboard has focus and hears them again in the tree', async () => {
    const { props, container } = await mount()
    const dash = document.createElement('div')
    dash.innerHTML = '<button type="button">row</button>'
    document.body.appendChild(dash)
    try {
      window.confirm = vi.fn(() => Promise.resolve(false))
      const dashRow = dash.querySelector('button')
      dashRow.focus()
      expect(document.activeElement).toBe(dashRow)
      const press = (k, opts = {}) => {
        const event = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true, ...opts })
        fireEvent(document.activeElement, event)
        return event
      }
      press('Backspace', { metaKey: true })
      press('r')
      press('a')
      press('c')
      expect(window.confirm).not.toHaveBeenCalled()
      expect(screen.queryByRole('textbox')).toBeNull()
      expect(navigator.clipboard.writeText).not.toHaveBeenCalled()
      container.firstChild.focus()
      press('r')
      expect(await screen.findByRole('textbox')).toBeTruthy()
      expect(props.onFileSelect).not.toHaveBeenCalled()
    } finally { dash.remove() }
  })
})

describe('Explorer copies paths', () => {
  it('says so when the selected path is copied', async () => {
    const onNotice = vi.fn()
    await mount({ onNotice })
    key('ArrowDown'); key('ArrowDown')   // a.md
    key('c')
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith(`${ROOT}/a.md`))
    expect(onNotice).toHaveBeenCalledWith('Path copied')
  })

  it('copies a subfolder file relative to the project', async () => {
    const onNotice = vi.fn()
    await mount({ onNotice })
    fireEvent.click(screen.getByText('src/'))
    await screen.findByText('main.js')
    openMenu(screen.getByText('main.js'))
    fireEvent.click(screen.getByRole('menuitem', { name:/Copy relative path/ }))
    await waitFor(() => expect(navigator.clipboard.writeText).toHaveBeenCalledWith('src/main.js'))
    expect(onNotice).toHaveBeenCalledWith('Relative path copied')
  })

  it('says it could not copy the path when the clipboard refuses', async () => {
    navigator.clipboard.writeText.mockRejectedValueOnce('denied')
    const onError = vi.fn()
    await mount({ onError })
    key('c')
    await waitFor(() => expect(onError).toHaveBeenCalledWith("Couldn't copy the path."))
  })
})

describe('Explorer changed dots and folder creation', () => {
  it('moves a changed dot from a collapsed folder to the file when opened', async () => {
    await mount({ changedFiles: new Set([`${ROOT}/src/main.js`]) })
    expect(screen.getByRole('treeitem', { name:/src/ }).querySelector('[aria-label="Changed"]')).toBeTruthy()
    key('ArrowRight')
    await screen.findByText('main.js')
    expect(screen.getByRole('treeitem', { name:/src/ }).querySelector('[aria-label="Changed"]')).toBeNull()
    expect(screen.getByRole('treeitem', { name:/main\.js/ }).querySelector('[aria-label="Changed"]')).toBeTruthy()
  })

  it('does not mark doc/ for a change inside docs/', async () => {
    const custom = {
      [ROOT]: [d('doc'), d('docs'), f('a.md')],
      [`${ROOT}/doc`]: [f('a.md', `${ROOT}/doc`)],
      [`${ROOT}/docs`]: [f('b.md', `${ROOT}/docs`)],
    }
    api.listFiles.mockImplementation(async (p) => ({ currentPath: p || ROOT, items: custom[p || ROOT] || [] }))
    await mount({ changedFiles: new Set([`${ROOT}/docs/b.md`]) })
    expect(screen.getByText('docs/').closest('[role="treeitem"]').querySelector('[aria-label="Changed"]')).toBeTruthy()
    expect(screen.getByText('doc/').closest('[role="treeitem"]').querySelector('[aria-label="Changed"]')).toBeNull()
  })

  it('opens a collapsed folder before showing the new-file field for A', async () => {
    await mount()
    expect(screen.getByRole('treeitem', { name:/src/ }).getAttribute('aria-expanded')).toBe('false')
    key('a')
    await screen.findByRole('textbox')
    await screen.findByText('main.js')
    expect(screen.getByRole('treeitem', { name:/src/ }).getAttribute('aria-expanded')).toBe('true')
    const input = screen.getByRole('textbox')
    expect(screen.getByText('src/').compareDocumentPosition(input) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('only selects a created folder and does not open it', async () => {
    api.createItem.mockImplementation(async (path, isDir) => {
      tree[ROOT] = [...tree[ROOT], { name: 'newdir', path, isDirectory: isDir }]
    })
    const { props } = await mount()
    key('ArrowDown'); key('ArrowDown')   // a.md
    key('a', { shiftKey: true })
    const input = await screen.findByRole('textbox')
    fireEvent.change(input, { target: { value: 'newdir' } })
    fireEvent.submit(input.closest('form'))
    await screen.findByRole('treeitem', { name:/newdir/ })
    await waitFor(() => expect(screen.getByRole('treeitem', { name:/newdir/ }).getAttribute('aria-selected')).toBe('true'))
    expect(screen.getByRole('treeitem', { name:/newdir/ }).getAttribute('aria-expanded')).toBe('false')
    expect(props.onFileSelect).not.toHaveBeenCalled()
  })

  it('puts aria-expanded on folders only', async () => {
    await mount()
    expect(screen.getByRole('treeitem', { name:/src/ }).getAttribute('aria-expanded')).toBe('false')
    expect(screen.getByRole('treeitem', { name:/a\.md/ }).hasAttribute('aria-expanded')).toBe(false)
    key('ArrowRight')
    await screen.findByText('main.js')
    expect(screen.getByRole('treeitem', { name:/src/ }).getAttribute('aria-expanded')).toBe('true')
    expect(screen.getByRole('treeitem', { name:/main\.js/ }).hasAttribute('aria-expanded')).toBe(false)
  })
})
