import { describe, it, expect } from 'vitest'
import { toLF, withEol } from './eol'

describe('line endings', () => {
  it('gives the editor LF only', () => {
    expect(toLF('a\r\nb\rc\nd')).toBe('a\nb\nc\nd')
  })
  it('returns LF files untouched', () => {
    expect(withEol('a\nb\n', 'x\ny\n')).toBe('a\nb\n')
    expect(withEol('a\nb', undefined)).toBe('a\nb')
  })
  it('writes a CRLF file back as CRLF, new lines included', () => {
    expect(withEol('a\nnew\nb\n', 'a\r\nb\r\n')).toBe('a\r\nnew\r\nb\r\n')
    expect(withEol('a\nb\nc', 'a\r\nb')).toBe('a\r\nb\r\nc')
  })
  it('keeps the ending of every line that did not change in a mixed file', () => {
    const file = 'a\r\nb\nc\r\nd\ne\r\n'
    expect(withEol(toLF(file), file)).toBe(file)
    // Two separate edits: the lines between them keep their own endings.
    expect(withEol('A\nb\nc\nnew\nd\nE\n', file)).toBe('A\r\nb\nc\r\nnew\r\nd\nE\r\n')
    expect(withEol('a\nc\nd\ne\n', file)).toBe('a\r\nc\r\nd\ne\r\n')
  })
})
