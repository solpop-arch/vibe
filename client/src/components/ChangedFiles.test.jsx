// @vitest-environment jsdom
// Keyboard use of the changed files, and telling tabs apart.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent, cleanup } from '@testing-library/react'
import ChangedFiles, { CHANGED_LIMIT } from './ChangedFiles'
import TabBar, { folderHints } from './TabBar'

afterEach(cleanup)
Element.prototype.scrollIntoView = () => {}
const press = (key) => fireEvent.keyDown(document.activeElement, { key })

const gitInfo = (n, gone = []) => ({ isRepo: true, filesByAbs: new Map(Array.from({ length: n }, (_, i) =>
  [`/r/f${String(i).padStart(2, '0')}.md`, gone.includes(i) ? 'deleted' : 'modified'])) })

describe('ChangedFiles keyboard', () => {
  it('is one Tab stop; ↑↓ move, Enter opens, deleted rows are passed over, and the tree hears nothing', () => {
    const onFileOpen = vi.fn(), heard = vi.fn()
    const utils = render(<ChangedFiles gitInfo={gitInfo(3, [1])} recentChanges={[]} onFileOpen={onFileOpen} rootPath="/r" />)
    const rows = utils.getAllByRole('button')
    expect(rows.map(r => r.tabIndex)).toEqual([0, -1])
    window.addEventListener('keydown', heard)
    rows[0].focus()
    press('ArrowDown'); press('ArrowDown'); press('Enter')
    expect(onFileOpen).toHaveBeenCalledWith({ path: '/r/f02.md', name: 'f02.md', isDirectory: false })
    press('ArrowUp'); press('Enter')
    expect(onFileOpen).toHaveBeenLastCalledWith({ path: '/r/f00.md', name: 'f00.md', isDirectory: false })
    expect(heard).not.toHaveBeenCalled()
    window.removeEventListener('keydown', heard)
  })
  it('+N more opens the rest and closes again', () => {
    const utils = render(<ChangedFiles gitInfo={gitInfo(30)} recentChanges={[]} onFileOpen={() => {}} rootPath="/r" />)
    const rows = () => utils.container.querySelectorAll('[data-row]').length
    expect(rows()).toBe(CHANGED_LIMIT)
    fireEvent.click(utils.getByText('+18 more'))
    expect(rows()).toBe(30)
    fireEvent.click(utils.getByText('Show less'))
    expect(rows()).toBe(CHANGED_LIMIT)
  })
  it('the recently modified list works the same way', () => {
    const onFileOpen = vi.fn()
    const recent = [{ path: '/r/a.md', name: 'a.md', time: 1 }, { path: '/r/b.md', name: 'b.md', time: 0 }]
    const utils = render(<ChangedFiles gitInfo={{ isRepo: false }} recentChanges={recent} onFileOpen={onFileOpen} />)
    utils.getAllByRole('button')[0].focus()
    press('ArrowDown'); press('Enter')
    expect(onFileOpen).toHaveBeenCalledWith(recent[1])
  })
})

const tab = (id, path) => ({ id, file: { path, name: path.split('/').pop() }, content: '', editContent: '' })

describe('TabBar', () => {
  const tabs = [tab('1', '/r/docs/README.md'), tab('2', '/r/pkg/docs/README.md'), tab('3', '/r/a.md')]
  it('adds as much folder as tells same names apart', () => {
    expect(folderHints(tabs)).toEqual(new Map([['1', 'r/docs'], ['2', 'pkg/docs']]))
  })
  it('marks changed tabs that are not on screen, and closes by a 24px button', () => {
    const onClose = vi.fn(), onSelect = vi.fn()
    const changed = new Set(['/r/a.md', '/r/docs/README.md'])
    const utils = render(<TabBar tabs={tabs} activeId="1" onSelect={onSelect} onClose={onClose} changedPaths={changed} />)
    expect(utils.getAllByLabelText('Changed')).toHaveLength(1)
    const close = utils.getByLabelText('Close a.md')
    expect([close.style.width, close.style.height]).toEqual(['24px', '24px'])
    fireEvent.click(close)
    expect(onClose).toHaveBeenCalledWith('3')
    expect(onSelect).not.toHaveBeenCalled()
  })
  it('stays for its leading slot when there are no tabs', () => {
    const utils = render(<TabBar tabs={[]} onSelect={() => {}} onClose={() => {}} leading={<span>lead</span>} />)
    expect(utils.getByText('lead')).toBeTruthy()
    cleanup()
    expect(render(<TabBar tabs={[]} onSelect={() => {}} onClose={() => {}} />).container.firstChild).toBeNull()
  })
})
