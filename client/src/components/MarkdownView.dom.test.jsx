// @vitest-environment jsdom
// Reading layout (P2), staying attached across updates (P5), anchors and checkboxes (P6).
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, fireEvent, waitFor, act } from '@testing-library/react'

vi.mock('../api', () => ({ readImage: vi.fn(), openExternal: vi.fn(), onFileChanged: vi.fn() }))
vi.mock('react-syntax-highlighter', () => ({ Prism: ({ children }) => <pre data-testid="code">{children}</pre> }))
vi.mock('react-syntax-highlighter/dist/esm/styles/prism', () => ({ vscDarkPlus: {}, oneLight: {} }))

import * as api from '../api'
import MarkdownView from './MarkdownView'

const noop = () => {}
const view = (content, over = {}) => <MarkdownView content={content} isDark={false} fileDirPath="/r" rootPath="/r" onLinkOpen={noop} {...over} />
let changed
beforeEach(() => {
  vi.clearAllMocks()
  changed = []
  api.onFileChanged.mockImplementation(fn => { changed.push(fn); return Promise.resolve(noop) })
  api.readImage.mockResolvedValue({ dataUrl: 'data:image/png;base64,AA' })
  Element.prototype.scrollIntoView = vi.fn()
})

describe('P2 reading layout', () => {
  it('wraps Korean between words at 15px and lets a wide table scroll alone', () => {
    const { container } = render(view('긴 문장\n\n| a | b |\n|:--|--:|\n| 1 | 2 |'))
    const body = container.querySelector('.md-body')
    expect(body.style.wordBreak).toBe('keep-all')
    expect(body.style.overflowWrap).toBe('anywhere')
    expect(body.style.fontSize).toBe('15px')
    expect(container.querySelector('table').parentElement.style.overflowX).toBe('auto')
    expect(container.querySelector('table').style.overflowWrap).toBe('break-word')
    expect(container.querySelectorAll('td')[1].style.textAlign).toBe('right')
  })
  it('heading sizes never grow as the level goes down', () => {
    const { container } = render(view('# a\n## b\n### c\n#### d\n##### e\n###### f'))
    const sizes = [1, 2, 3, 4, 5, 6].map(n => parseFloat(container.querySelector(`h${n}`).style.fontSize))
    expect(sizes).toEqual([...sizes].sort((a, b) => b - a))
    expect(sizes[3]).toBe(15)
  })
})

describe('P5 updates keep the document attached', () => {
  const doc = (tail) => `# 제목\n\n![d](./d.png)\n\n첫 문단 ${tail}`
  it('a content change keeps the same nodes and does not read images again', async () => {
    const { container, rerender } = render(view(doc('하나'), { brokenHrefs: new Set() }))
    await waitFor(() => expect(container.querySelector('img')).toBeTruthy())
    const img = container.querySelector('img'), h1 = container.querySelector('h1')
    rerender(view(doc('둘'), { brokenHrefs: new Set() }))
    expect(container.querySelector('img')).toBe(img)
    expect(container.querySelector('h1')).toBe(h1)
    expect(container.textContent).toContain('첫 문단 둘')
    expect(api.readImage).toHaveBeenCalledTimes(1)
  })
  it('an image that changes on disk is read again, in place', async () => {
    const { container } = render(view(doc('x')))
    await waitFor(() => expect(container.querySelector('img')).toBeTruthy())
    const img = container.querySelector('img')
    api.readImage.mockResolvedValue({ dataUrl: 'data:image/png;base64,BB' })
    const path = api.readImage.mock.calls[0][0]
    expect(path).toBe('/r/d.png')
    await act(async () => { changed.forEach(fn => fn({ paths: [path] })) })
    expect(container.querySelector('img')).toBe(img)
    expect(img.getAttribute('src')).toContain('BB')
  })
  it('shows new text after a search highlighted the old text', () => {
    const { container, rerender } = render(view('저장한 내용\n\n다른 문단', { searchQuery: '저장' }))
    expect(container.querySelectorAll('mark[data-md-match]').length).toBe(1)
    rerender(view('저장한 NEW 내용\n\n다른 문단 저장', { searchQuery: '저장' }))
    expect(container.textContent).toContain('저장한 NEW 내용')
    expect(container.querySelectorAll('mark[data-md-match]').length).toBe(2)
    rerender(view('바뀐 글', { searchQuery: '' }))
    expect(container.textContent.trim()).toBe('바뀐 글')
    expect(container.querySelectorAll('mark').length).toBe(0)
  })
  it('a re-render of the same search does not scroll to the match again', () => {
    const { rerender } = render(view('저장', { searchQuery: '저장' }))
    rerender(view('저장\n\n더', { searchQuery: '저장' }))
    expect(Element.prototype.scrollIntoView).toHaveBeenCalledTimes(1)
  })
})

describe('P6 anchors', () => {
  const headings = '## 2. 상태 표\n\n## 2. 상태 표\n\n### `code` & More!\n\n## Root'
  it('gives headings GitHub-style ids, Hangul and repeats included', () => {
    const { container } = render(view(headings))
    expect([...container.querySelectorAll('h2,h3')].map(h => h.id)).toEqual(['2-상태-표', '2-상태-표-1', 'code--more', 'root'])
  })
  it('clicking a table-of-contents link scrolls to that heading', () => {
    const { container, getByText } = render(view(`[둘째](#2-상태-표-1) [인코딩](#2-%EC%83%81%ED%83%9C-%ED%91%9C)\n\n${headings}`))
    fireEvent.click(getByText('둘째'))
    fireEvent.click(getByText('인코딩'))
    const targets = Element.prototype.scrollIntoView.mock.instances
    const h2 = container.querySelectorAll('h2')
    expect(targets).toEqual([h2[1], h2[0]])
  })
  it('footnote references and back links move both ways', () => {
    const { container } = render(view('본문[^1]\n\n[^1]: 각주'))
    const [ref, back] = container.querySelectorAll('a[href^="#"]')
    fireEvent.click(ref)
    fireEvent.click(back)
    const [first, second] = Element.prototype.scrollIntoView.mock.instances
    expect(first.textContent).toContain('각주')
    expect(second).toBe(ref)
  })
})

describe('P6 task checkboxes', () => {
  const src = [
    '```', '- [ ] in a fence', '```', '',
    '1. [ ] numbered', '',
    '> - [ ] quoted', '>', '> 2) [x] quoted numbered', '',
    '    - [ ] in indented code', '',
    '- [ ] loose', '', '- [ ] loose two', '',
    '- - [ ] nested on one line',
  ].join('\n')
  it('each box flips its own source line and never one inside a code block', () => {
    const onTaskToggle = vi.fn()
    const { container } = render(view(src, { onTaskToggle }))
    const boxes = [...container.querySelectorAll('input[type=checkbox]')]
    const flipped = boxes.map(box => {
      expect(box.disabled).toBe(false)
      onTaskToggle.mockClear()
      fireEvent.click(box)
      const after = onTaskToggle.mock.calls[0][0].split('\n')
      const diff = src.split('\n').flatMap((l, i) => l === after[i] ? [] : [after[i]])
      expect(diff.length).toBe(1)
      return diff[0]
    })
    expect(flipped).toEqual([
      '1. [x] numbered', '> - [x] quoted', '> 2) [ ] quoted numbered',
      '- [x] loose', '- [x] loose two', '- - [x] nested on one line',
    ])
  })
  it('uses the latest content after an outside change', () => {
    const onTaskToggle = vi.fn()
    const { container, rerender } = render(view('- [ ] a', { onTaskToggle }))
    rerender(view('- [ ] a\n\n바깥에서 추가', { onTaskToggle }))
    fireEvent.click(container.querySelector('input'))
    expect(onTaskToggle).toHaveBeenCalledWith('- [x] a\n\n바깥에서 추가', 1)
  })
})

describe('links with dot segments', () => {
  it.each([
    ['./b.md', '/r/docs/b.md'],
    ['../b.md', '/r/b.md'],
    ['a/./../c//b.md', '/r/docs/c/b.md'],
    ['/docs/../b.md', '/r/b.md'],
    ['../../../out.md', '/out.md'],
  ])('%s is %s', (href, path) => {
    const open = vi.fn()
    const { getByText } = render(view(`[go](${href})`, { fileDirPath: '/r/docs', onLinkOpen: open }))
    fireEvent.click(getByText('go'))
    expect(open.mock.calls[0][0].path).toBe(path)
  })
})
