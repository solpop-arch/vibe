// Fonts (P1), colors (P7) and documentation links (P8), checked from the sources.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { FONT_MONO, FONT_SERIF, FONT_UI, LANG_COLORS, gitBadgeFor } from './constants'

const SRC = dirname(fileURLToPath(import.meta.url))
const read = (p) => readFileSync(resolve(SRC, p), 'utf8')
const html = read('../index.html')
const fontsCss = read('fonts.css')
const sources = () => ['.', 'components', 'hooks'].flatMap(dir =>
  readdirSync(resolve(SRC, dir))
    .filter(f => /\.(js|jsx)$/.test(f) && !f.includes('.test.'))
    .map(f => [`${dir}/${f}`, read(`${dir}/${f}`)]))

describe('P1 bundled fonts', () => {
  it('loads nothing from outside and keeps the CSP as it was', () => {
    expect(html + fontsCss).not.toMatch(/fonts\.(googleapis|gstatic)/)
    expect(fontsCss).not.toMatch(/url\(\s*['"]?https?:/)
    expect(JSON.parse(read('../../src-tauri/tauri.conf.json')).app.security.csp)
      .toBe("default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:")
    expect(read('../vite.config.js')).toContain('assetsInlineLimit: 0')
  })
  it('every font file named in fonts.css exists', () => {
    const files = [...fontsCss.matchAll(/url\('([^']+)'\)/g)].map(m => m[1])
    expect(files.length).toBe(12)
    for (const f of files) expect(existsSync(resolve(SRC, f)), f).toBe(true)
  })
  it('pins the font packages and ships their OFL texts', () => {
    const deps = JSON.parse(read('../package.json')).dependencies
    for (const [pkg, name] of [['@fontsource/instrument-serif', 'InstrumentSerif'], ['@fontsource-variable/geist', 'Geist'], ['@fontsource-variable/jetbrains-mono', 'JetBrainsMono']]) {
      expect(deps[pkg]).toMatch(/^\d+\.\d+\.\d+$/)
      expect(read(`../public/licenses/OFL-${name}.txt`)).toContain('SIL OPEN FONT LICENSE')
    }
  })
  it('defines three stacks, each with a Korean fallback, and uses only those', () => {
    expect([FONT_UI, FONT_SERIF, FONT_MONO]).toEqual(['var(--font-ui)', 'var(--font-title)', 'var(--font-code)'])
    for (const v of ['ui', 'title', 'code']) {
      expect(html.match(new RegExp(`--font-${v}:([^;]+);`))[1]).toContain("'Apple SD Gothic Neo'")
    }
    for (const [name, text] of sources()) expect(text, name).not.toMatch(/JetBrains|Instrument Serif|'Geist'/)
  })
  it('P2 declares the document language and forbids fake italics', () => {
    expect(html).toContain('<html lang="ko">')
    expect(html).toContain('font-synthesis: weight small-caps;')
  })
})

const block = (selector) => html.slice(html.indexOf(`${selector} {`), html.indexOf('}', html.indexOf(`${selector} {`)))
const hex = (css, name) => css.match(new RegExp(`--${name}:\\s*(#[0-9A-Fa-f]{6})`))[1]
const luminance = (h) => {
  const [r, g, b] = [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16) / 255)
    .map(c => c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
const contrast = (a, b) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x)
  return (hi + 0.05) / (lo + 0.05)
}

describe('P7 colors', () => {
  it('components and constants name colors only through CSS variables', () => {
    for (const [name, text] of sources()) {
      expect(text.match(/#[0-9A-Fa-f]{6}\b|#[0-9A-Fa-f]{3}\b(?![\w-])|rgba?\(|hsla?\(/g), name).toBeNull()
    }
    const rules = html.slice(html.indexOf('.vibe-logo'))
    expect(rules.match(/#[0-9A-Fa-f]{6}\b|rgba?\(/g)).toBeNull()
  })
  it('every variable the sources use is defined', () => {
    const used = new Set(sources().flatMap(([, text]) => [...text.matchAll(/var\(--([a-z0-9-]+)/g)].map(m => m[1])))
    for (const c of [...Object.values(LANG_COLORS), gitBadgeFor('untracked').color, gitBadgeFor('renamed').color]) used.add(c.slice(6, -1))
    used.delete('lang-')
    for (const name of used) expect(html, name).toContain(`--${name}:`)
    expect(sources().map(([, t]) => t).join()).not.toContain('warning-sub')
  })
  it('the light warning color reads at 4.5:1 or better on every light ground', () => {
    const light = block(':root')
    for (const ground of ['surface', 'bg']) {
      expect(contrast(hex(light, 'warning'), hex(light, ground)), ground).toBeGreaterThanOrEqual(4.5)
    }
  })
  it('text is never painted with the hairline color', () => {
    for (const [name, text] of sources()) {
      if (name.endsWith('ViewerHeader.jsx')) continue  // the disabled back/forward arrows are meant to be faint
      expect(text, name).not.toMatch(/(?<![-\w])color:\s*'var\(--border\)'/)
    }
  })
})

describe('P8 documentation', () => {
  it('relative links in the product and design documents point at real files', () => {
    for (const doc of ['../../docs/product.md', '../../docs/design/design.md']) {
      for (const [, link] of read(doc).replace(/`[^`]*`/g, '').matchAll(/\]\((\.[^)#]+)\)/g)) {
        expect(existsSync(resolve(SRC, dirname(doc), link)), `${doc} → ${link}`).toBe(true)
      }
    }
  })
})
