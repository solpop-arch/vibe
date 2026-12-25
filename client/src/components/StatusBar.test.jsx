// @vitest-environment jsdom
// The bottom line keeps its facts apart so a long path cannot push out the line count.
import { describe, it, expect } from 'vitest'
import { render } from '@testing-library/react'

import StatusBar from './StatusBar'

const spans = (utils) => [...utils.container.querySelectorAll('span')]
const spanWith = (utils, text) => spans(utils).find(s => s.textContent === text)

describe('StatusBar facts', () => {
  it('keeps the path and the line count in separate elements, and the count does not shrink', () => {
    const utils = render(<StatusBar context="view" path="docs/deep/nested/a.md" lineCount={117} />)
    const path = utils.container.querySelector('[title="docs/deep/nested/a.md"]')
    const lines = spanWith(utils, '117 lines')
    expect(path).toBeTruthy()
    expect(lines).toBeTruthy()
    expect(path).not.toBe(lines)
    expect(lines.style.flexShrink).toBe('0')
    expect(utils.container.textContent).toContain('docs/deep/nested/a.md')
  })
  it('cuts the path from the front and keeps the characters in reading order', () => {
    const utils = render(<StatusBar context="view" path="docs/deep/a.md" />)
    const path = utils.container.querySelector('[title="docs/deep/a.md"]')
    expect(path.style.direction).toBe('rtl')
    expect(path.style.textAlign).toBe('left')
    expect(path.style.flexShrink).toBe('1')
    expect(path.textContent).toBe('docs/deep/a.md')
    expect(path.querySelector('bdi').textContent).toBe('docs/deep/a.md')
  })
  it('keeps the state and the branch whole while only the path gives way', () => {
    const utils = render(<StatusBar context="view" path="docs/a.md" lineCount={1} branch="main" state="Unsaved" />)
    expect(spanWith(utils, '1 line').style.flexShrink).toBe('0')
    expect(spanWith(utils, '⎇ main').style.flexShrink).toBe('0')
    expect(utils.getByRole('status').style.flexShrink).toBe('0')
    expect(utils.container.querySelector('[title="docs/a.md"]').style.flexShrink).toBe('1')
  })
})
