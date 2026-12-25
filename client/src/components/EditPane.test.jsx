// @vitest-environment jsdom
// P3: the number gutter is a mirror of the text, so wrapped lines keep their number.
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { createRef } from 'react'
import EditPane from './EditPane'

const pane = (editContent, over = {}) => (
  <EditPane textareaRef={createRef()} editContent={editContent} isMd editZoom={1} wrapEnabled resetKey="a"
    onEditContentChange={vi.fn()} onSave={vi.fn()} onExitEdit={vi.fn()} onToggleWrap={vi.fn()} {...over} />
)
const lines = (c) => [...c.querySelectorAll('.edit-line')].map(l => l.textContent.replace('\u200b', ''))

describe('EditPane line numbers', () => {
  it('has one numbered box per source line, through edits anywhere', () => {
    const { container, rerender } = render(pane('a\n\nc'))
    expect(lines(container)).toEqual(['a', '', 'c'])
    for (const text of ['z\na\n\nc', 'z\n\nc', 'z\n\nc\n', 'q\r\nr', '', 'a\nb\nc\nd']) {
      rerender(pane(text))
      expect(lines(container)).toEqual(text.split(/\r?\n/))
    }
  })
  it('only touches the line that changed', () => {
    const { container, rerender } = render(pane('a\nb\nc'))
    const [first, , third] = container.querySelectorAll('.edit-line')
    rerender(pane('a\nnew\nb2\nc'))
    const after = container.querySelectorAll('.edit-line')
    expect([after[0], after[3]]).toEqual([first, third])
  })
  it('the mirror wraps exactly like the textarea, without break-all', () => {
    const { container, rerender } = render(pane('x'))
    const check = () => {
      const ta = container.querySelector('textarea'), mirror = container.querySelector('[data-testid="line-mirror"]').firstChild
      for (const p of ['whiteSpace', 'wordBreak', 'overflowWrap']) expect(mirror.style[p]).toBe(ta.style[p])
      return ta.style
    }
    expect(check().wordBreak).toBe('keep-all')
    rerender(pane('x', { wrapEnabled: false }))
    expect(check().whiteSpace).toBe('pre')
  })
  it('uses no letter-spacing, which slows WebKit typing in long files', () => {
    const { container } = render(pane('x'))
    expect(container.innerHTML).not.toContain('letter-spacing')
  })
})
