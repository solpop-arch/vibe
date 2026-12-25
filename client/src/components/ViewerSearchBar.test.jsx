// @vitest-environment jsdom
// Enter walks the matches, except the one that ends a Hangul composition.
import { describe, it, expect, vi } from 'vitest'
import { render, fireEvent } from '@testing-library/react'

import ViewerSearchBar from './ViewerSearchBar'

const setup = (over = {}) => {
  const props = {
    inputRef: { current: null }, query: 'needle', onQueryChange: vi.fn(),
    currentMatchIdx: 0, totalMatches: 2, onNext: vi.fn(), onPrev: vi.fn(), onClose: vi.fn(), ...over,
  }
  const utils = render(<ViewerSearchBar {...props} />)
  return { ...utils, ...props, input: utils.getByRole('textbox') }
}

describe('ViewerSearchBar keys', () => {
  it('Enter goes to the next match and Shift+Enter to the previous one', () => {
    const { input, onNext, onPrev } = setup()
    fireEvent.keyDown(input, { key: 'Enter' })
    expect(onNext).toHaveBeenCalledTimes(1)
    fireEvent.keyDown(input, { key: 'Enter', shiftKey: true })
    expect(onPrev).toHaveBeenCalledTimes(1)
  })
  it('leaves the Enter that ends a Hangul composition to the input', () => {
    const { input, onNext, onPrev } = setup()
    fireEvent.keyDown(input, { key: 'Enter', isComposing: true })
    fireEvent.keyDown(input, { key: 'Enter', keyCode: 229 })
    expect(onNext).not.toHaveBeenCalled()
    expect(onPrev).not.toHaveBeenCalled()
  })
})
