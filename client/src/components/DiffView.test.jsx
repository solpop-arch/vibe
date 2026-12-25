// @vitest-environment jsdom
// P4: split halves stay equal and long sentences wrap.
import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'

const listProps = vi.fn()
vi.mock('react-window', () => ({
  useDynamicRowHeight: () => 'measured',
  List: (props) => {
    listProps(props)
    const Row = props.rowComponent
    return <div>{Array.from({ length: props.rowCount }, (_, i) => <Row key={i} index={i} style={{}} {...props.rowProps} />)}</div>
  },
}))

import DiffView from './DiffView'

const long = '긴 문장 '.repeat(60)
const diff = { isBinary: false, hunks: [{ oldStart: 1, oldLines: 1, newStart: 1, newLines: 1, lines: [
  { kind: 'del', oldNum: 1, content: long }, { kind: 'add', newNum: 1, content: long + '끝' },
] }] }
const row = (c, i) => c.firstChild.children[i]
const mixed = { isBinary: false, hunks: [{ oldStart: 1, oldLines: 2, newStart: 1, newLines: 2, lines: [
  { kind: 'context', oldNum: 1, newNum: 1, content: 'same' },
  { kind: 'del', oldNum: 2, content: 'old' },
  { kind: 'add', newNum: 2, content: 'new' },
] }] }

describe('DiffView wrapping', () => {
  it('split view: two equal halves whose text wraps', () => {
    const { container } = render(<DiffView diff={diff} sideBySide />)
    const pair = row(container, 1)
    expect(pair.style.width).toBe('100%')
    expect(pair.style.whiteSpace).toBe('pre-wrap')
    for (const half of pair.children) {
      expect(half.style.flex).toBe('1 1 0px')
      expect(half.style.minWidth).toBe('0')
      expect(half.lastChild.style.minWidth).toBe('0')
    }
    expect(pair.textContent).toContain('끝')
    expect(listProps.mock.lastCall[0].rowHeight).toBe('measured')
  })
  it('split view marks added and removed lines, out of the text and out of a copy', () => {
    const { container } = render(<DiffView diff={mixed} sideBySide />)
    const [left, right] = row(container, 2).children
    const marks = [left.children[1], right.children[1]]
    expect(marks.map(m => m.textContent)).toEqual(['−', '+'])
    for (const mark of marks) {
      expect(mark.getAttribute('aria-hidden')).toBe('true')
      expect(mark.style.userSelect).toBe('none')
    }
    for (const half of row(container, 1).children) expect(half.children).toHaveLength(2)
  })
  it('inline view wraps too, documents and code alike', () => {
    const { container } = render(<DiffView diff={diff} />)
    expect(row(container, 1).style.whiteSpace).toBe('pre-wrap')
    expect(row(container, 1).style.width).toBe('100%')
    expect(listProps.mock.lastCall[0].rowHeight).toBe('measured')
  })
})
