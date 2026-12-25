// @vitest-environment jsdom
// P5: the reading position, caret and editor scroll survive edit, diff, outside changes and tab switches.
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, act } from '@testing-library/react'

vi.mock('../api', () => ({
  gitDiff: vi.fn(() => Promise.resolve({ hunks: [] })),
  getOutgoingLinks: vi.fn(() => Promise.resolve([])),
  onLinkIndexReady: vi.fn(() => Promise.resolve(() => {})),
  onFileChanged: vi.fn(() => Promise.resolve(() => {})),
  getBacklinks: vi.fn(() => Promise.resolve([])),
}))
vi.mock('./MarkdownView', () => ({ default: (p) => <div>{p.content}</div> }))
vi.mock('./DiffView', () => ({ default: () => <div>diff</div> }))

import FileViewer from './FileViewer'

const file = { name: 'n.md', path: '/r/n.md' }
const noop = () => {}
const view = (over) => (
  <FileViewer selectedFile={file} content={'line\n'.repeat(50)} isEditing={false} editContent={'line\n'.repeat(50)} isMd isFocused
    rootPath="/r" onFocus={noop} onClose={noop} onEnterEdit={noop} onExitEdit={noop} onSave={noop} onEditContentChange={noop}
    onViewTaskToggle={noop} onEnterDiff={noop} onExitDiff={noop} onReload={noop} onBack={noop} onForward={noop} loading={false} {...over} />
)
const frames = () => act(() => new Promise(r => setTimeout(r, 60)))
const scroller = (c) => c.querySelector('[data-scroll-container]')

beforeEach(() => {
  // jsdom has no layout: give scroll containers a size.
  Object.defineProperty(HTMLElement.prototype, 'scrollHeight', { value: 4000, configurable: true })
  Object.defineProperty(HTMLElement.prototype, 'clientHeight', { value: 500, configurable: true })
})

const scrollTo = (c, top) => { scroller(c).scrollTop = top; fireEvent.scroll(scroller(c)) }

describe('FileViewer keeps the reading position', () => {
  for (const [name, away] of [['editing', { isEditing: true }], ['the diff', { diffMode: true }]]) {
    it(`returns to it after ${name}`, async () => {
      const { container, rerender } = render(view())
      await frames()
      scrollTo(container, 900)
      rerender(view(away))
      await frames()
      scroller(container).scrollTop = 0
      rerender(view())
      await frames()
      expect(scroller(container).scrollTop).toBe(900)
    })
  }
  it('stays put when the file changes outside', async () => {
    const { container, rerender } = render(view())
    await frames()
    scrollTo(container, 900)
    rerender(view({ content: 'new\n'.repeat(60) }))
    await frames()
    expect(scroller(container).scrollTop).toBe(900)
  })
  it('a remounted tab restores the view position, caret and editor scroll', async () => {
    let record
    const keep = (data) => { record = data }
    const first = render(view({ onScrollChange: keep }))
    await frames()
    scrollTo(first.container, 700)
    first.rerender(view({ onScrollChange: keep, isEditing: true }))
    await frames()
    const ta = first.container.querySelector('textarea')
    ta.setSelectionRange(12, 14)
    ta.scrollTop = 320
    fireEvent.scroll(ta)
    first.unmount()

    const second = render(view({ onScrollChange: keep, isEditing: true, initialScroll: record }))
    await frames()
    const back = second.container.querySelector('textarea')
    expect([back.scrollTop, back.selectionStart, back.selectionEnd]).toEqual([320, 12, 14])
    expect(document.activeElement).toBe(back)
    second.rerender(view({ onScrollChange: keep, initialScroll: record }))
    await frames()
    expect(scroller(second.container).scrollTop).toBe(700)
  })
  it('keeps the caret across Edit / Preview', async () => {
    const { container } = render(view({ isEditing: true }))
    await frames()
    const ta = container.querySelector('textarea')
    ta.setSelectionRange(7, 7)
    fireEvent.select(ta)
    fireEvent.keyUp(ta, { key: 'ArrowRight' })
    ta.scrollTop = 50
    fireEvent.scroll(ta)
    fireEvent.keyDown(window, { key: 'p', metaKey: true })
    await frames()
    fireEvent.keyDown(window, { key: 'p', metaKey: true })
    await frames()
    const back = container.querySelector('textarea')
    expect([back.scrollTop, back.selectionStart]).toEqual([50, 7])
  })
  it('gives the editor the focus that lands on the viewer frame', async () => {
    const { container } = render(view({ isEditing: true }))
    await frames()
    container.firstChild.focus()
    expect(document.activeElement).toBe(container.querySelector('textarea'))
  })
})
