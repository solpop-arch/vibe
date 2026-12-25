// @vitest-environment jsdom
// P3: the number gutter is a mirror of the text, so wrapped lines keep their number.
import { describe, it, expect, vi, afterEach } from 'vitest'
import { render, fireEvent } from '@testing-library/react'
import { createRef, useRef, useState } from 'react'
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

const nativeTextareaValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set
const hasLoneSurrogate = (s) => /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(s)

function ControlledPane({ initial, isMd = true, onChange }) {
  const [text, setText] = useState(initial)
  const ref = useRef(null)
  return (
    <EditPane
      textareaRef={ref}
      editContent={text}
      isMd={isMd}
      editZoom={1}
      wrapEnabled
      resetKey="a"
      onEditContentChange={(next) => { setText(next); onChange?.(next) }}
      onSave={vi.fn()}
      onExitEdit={vi.fn()}
      onToggleWrap={vi.fn()}
    />
  )
}

function installExecCommand({ refuse = false } = {}) {
  const calls = []
  const hadOwn = Object.prototype.hasOwnProperty.call(document, 'execCommand')
  const prev = document.execCommand
  document.execCommand = vi.fn((cmd, _ui, arg = '') => {
    const el = document.activeElement
    const start = el?.selectionStart
    const end = el?.selectionEnd
    calls.push({ cmd, arg, start, end, replaced: el?.value?.slice(start, end) })
    if (refuse || !(el instanceof HTMLTextAreaElement)) return false
    if (cmd !== 'insertText' && cmd !== 'delete') return false
    const insert = cmd === 'insertText' ? String(arg) : ''
    const next = el.value.slice(0, start) + insert + el.value.slice(end)
    nativeTextareaValue.call(el, next)
    el.setSelectionRange(start + insert.length, start + insert.length)
    el.dispatchEvent(new Event('input', { bubbles: true }))
    return true
  })
  return {
    calls,
    restore: () => {
      if (hadOwn) document.execCommand = prev
      else delete document.execCommand
    },
  }
}

describe('EditPane wrap shortcut', () => {
  it('toggles wrap for ⌥Z on a Mac layout and a Korean layout, but not plain z', () => {
    const onToggleWrap = vi.fn()
    const { container } = render(pane('x', { onToggleWrap }))
    const ta = container.querySelector('textarea')
    ta.focus()
    fireEvent.keyDown(ta, { key: 'Ω', code: 'KeyZ', altKey: true })
    fireEvent.keyDown(ta, { key: 'ㅋ', code: 'KeyZ', altKey: true })
    expect(onToggleWrap).toHaveBeenCalledTimes(2)
    fireEvent.keyDown(ta, { key: 'z', code: 'KeyZ' })
    expect(onToggleWrap).toHaveBeenCalledTimes(2)
  })
})

describe('EditPane undo-preserving edits', () => {
  let restoreExec = null
  afterEach(() => {
    restoreExec?.()
    restoreExec = null
    vi.restoreAllMocks()
  })

  it('Tab goes through insertText, so undo keeps working', () => {
    const mock = installExecCommand()
    restoreExec = mock.restore
    const onChange = vi.fn()

    const { container } = render(<ControlledPane initial={'- one\n- two'} onChange={onChange} />)
    const ta = container.querySelector('textarea')
    ta.focus()
    ta.setSelectionRange(2, 2)

    fireEvent.keyDown(ta, { key: 'Tab' })
    expect(mock.calls).toEqual([{ cmd: 'insertText', arg: '  ', start: 0, end: 0, replaced: '' }])
    expect(ta.value).toBe('  - one\n- two')
    expect(onChange).toHaveBeenCalledWith('  - one\n- two')
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([4, 4])

    fireEvent.keyDown(ta, { key: 'Tab', shiftKey: true })
    expect(mock.calls[1]).toEqual({ cmd: 'delete', arg: '', start: 0, end: 2, replaced: '  ' })
    expect(ta.value).toBe('- one\n- two')
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([2, 2])

    // Plain-text Tab also uses insertText for the inserted spaces only.
    const plain = render(<ControlledPane initial="hello" isMd={false} />)
    const pta = plain.container.querySelector('textarea')
    pta.focus()
    pta.setSelectionRange(2, 2)
    fireEvent.keyDown(pta, { key: 'Tab' })
    expect(mock.calls[2]).toEqual({ cmd: 'insertText', arg: '  ', start: 2, end: 2, replaced: '' })
    expect(pta.value).toBe('he  llo')
    expect([pta.selectionStart, pta.selectionEnd]).toEqual([4, 4])
  })

  it('continuing a list inserts only the new line', () => {
    const mock = installExecCommand()
    restoreExec = mock.restore

    const { container } = render(<ControlledPane initial={'- first\n- second'} />)
    const ta = container.querySelector('textarea')
    ta.focus()
    ta.setSelectionRange(7, 7)

    fireEvent.keyDown(ta, { key: 'Enter' })
    expect(mock.calls).toEqual([{ cmd: 'insertText', arg: '\n- ', start: 10, end: 10, replaced: '' }])
    expect(ta.value).toBe('- first\n- \n- second')
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([10, 10])

    // IME composition Enter is left alone.
    fireEvent.keyDown(ta, { key: 'Enter', keyCode: 229 })
    expect(mock.calls).toHaveLength(1)
  })

  it('an outline move replaces only the lines that moved, and keeps the caret', () => {
    const mock = installExecCommand()
    restoreExec = mock.restore

    const initial = '# Top\n- a\n- b\n# Bottom'
    const { container } = render(<ControlledPane initial={initial} />)
    const ta = container.querySelector('textarea')
    ta.focus()
    ta.setSelectionRange(9, 9) // end of "- a"

    fireEvent.keyDown(ta, { key: 'ArrowDown', metaKey: true })
    expect(mock.calls).toEqual([{ cmd: 'insertText', arg: 'b\n- a', start: 8, end: 13, replaced: 'a\n- b' }])
    expect(ta.value).toBe('# Top\n- b\n- a\n# Bottom')
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([13, 13])
  })

  it('falls back to replacing the text when insertText is refused', () => {
    const rafQueue = []
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
      rafQueue.push(cb)
      return rafQueue.length
    })
    const mock = installExecCommand({ refuse: true })
    restoreExec = mock.restore
    const onChange = vi.fn()

    const { container } = render(<ControlledPane initial={'- one\n- two'} onChange={onChange} />)
    const ta = container.querySelector('textarea')
    ta.focus()
    ta.setSelectionRange(2, 2)

    fireEvent.keyDown(ta, { key: 'Tab' })
    while (rafQueue.length) rafQueue.shift()(0)
    expect(mock.calls).toEqual([{ cmd: 'insertText', arg: '  ', start: 0, end: 0, replaced: '' }])
    expect(onChange).toHaveBeenCalledWith('  - one\n- two')
    expect(ta.value).toBe('  - one\n- two')
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([4, 4])

    // Also falls back when execCommand is absent (default jsdom).
    delete document.execCommand
    fireEvent.keyDown(ta, { key: 'Tab' })
    while (rafQueue.length) rafQueue.shift()(0)
    expect(ta.value).toBe('    - one\n- two')
    expect([ta.selectionStart, ta.selectionEnd]).toEqual([6, 6])
  })

  it('an emoji next to the change is not split', () => {
    const mock = installExecCommand()
    restoreExec = mock.restore

    // Shared high surrogate (\uD83D): 😀 (\uD83D\uDE00) vs 😁 (\uD83D\uDE01)
    const first = render(<ControlledPane initial={'- \uD83D\uDE00\n- \uD83D\uDE01'} />)
    const ta1 = first.container.querySelector('textarea')
    ta1.focus()
    ta1.setSelectionRange(4, 4)
    fireEvent.keyDown(ta1, { key: 'ArrowDown', metaKey: true })
    expect(mock.calls[0]).toEqual({
      cmd: 'insertText',
      arg: '\uD83D\uDE01\n- \uD83D\uDE00',
      start: 2,
      end: 9,
      replaced: '\uD83D\uDE00\n- \uD83D\uDE01',
    })
    expect(hasLoneSurrogate(mock.calls[0].arg)).toBe(false)
    expect(hasLoneSurrogate(mock.calls[0].replaced)).toBe(false)
    expect(ta1.value).toBe('- \uD83D\uDE01\n- \uD83D\uDE00')

    // Shared low surrogate (\uDE00): 😀 (\uD83D\uDE00) vs 🈀 (\uD83C\uDE00)
    const second = render(<ControlledPane initial={'- \uD83D\uDE00\n- \uD83C\uDE00'} />)
    const ta2 = second.container.querySelector('textarea')
    ta2.focus()
    ta2.setSelectionRange(4, 4)
    fireEvent.keyDown(ta2, { key: 'ArrowDown', metaKey: true })
    expect(mock.calls[1]).toEqual({
      cmd: 'insertText',
      arg: '\uD83C\uDE00\n- \uD83D\uDE00',
      start: 2,
      end: 9,
      replaced: '\uD83D\uDE00\n- \uD83C\uDE00',
    })
    expect(hasLoneSurrogate(mock.calls[1].arg)).toBe(false)
    expect(hasLoneSurrogate(mock.calls[1].replaced)).toBe(false)
    expect(ta2.value).toBe('- \uD83C\uDE00\n- \uD83D\uDE00')
  })
})
