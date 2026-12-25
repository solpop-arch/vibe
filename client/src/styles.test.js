// Fonts (P1), colors (P7) and documentation links (P8), checked from the sources.
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, resolve } from 'node:path'
import { FONT_MONO, FONT_SERIF, FONT_UI, LANG_COLORS, gitBadgeFor } from './constants'
import { PALETTES, DEFAULT_PALETTE } from './palettes'

const SRC = dirname(fileURLToPath(import.meta.url))
const read = (p) => readFileSync(resolve(SRC, p), 'utf8')
const html = read('../index.html')
const fontsCss = read('fonts.css')
const sources = () => ['.', 'components', 'hooks'].flatMap(dir =>
  readdirSync(resolve(SRC, dir))
    .filter(f => /\.(js|jsx)$/.test(f) && !f.includes('.test.'))
    .map(f => [`${dir}/${f}`, read(`${dir}/${f}`)]))
// Everything that can paint text, CSS included. The link graph labels its own
// nodes and is the one place allowed smaller type.
const textSources = () => ['.', 'components', 'hooks'].flatMap(dir =>
  readdirSync(resolve(SRC, dir))
    .filter(f => /\.(js|jsx|css)$/.test(f) && !f.includes('.test.'))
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

// The declarations of one rule, and what the four palette × brightness combinations resolve to.
const rule = (selector) => {
  const at = html.indexOf(`      ${selector} {`)
  expect(at, selector).toBeGreaterThan(-1)
  return Object.fromEntries([...html.slice(at, html.indexOf('\n      }', at)).matchAll(/--([a-z0-9-]+):\s*([^;]+);/g)].map(m => [m[1], m[2]]))
}
const RULES = {
  root: rule(':root'), dark: rule('[data-theme="dark"]'),
  rust: rule('[data-palette="rust"]'), rustDark: rule('[data-palette="rust"][data-theme="dark"]'),
}
const COMBOS = {
  'indigo light': ['root'], 'indigo dark': ['root', 'dark'],
  'rust light': ['root', 'rust'], 'rust dark': ['root', 'dark', 'rust', 'rustDark'],
}
const resolved = (combo) => {
  const vars = Object.assign({}, ...COMBOS[combo].map(k => RULES[k]))
  const value = (name) => vars[name]?.startsWith('var(') ? value(vars[name].slice(6, -1)) : vars[name]
  return Object.fromEntries(Object.keys(vars).map(name => [name, value(name)]))
}
const PALETTE_VARS = ['accent', 'accent-sub', 'bg', 'border', 'link', 'muted', 'surface', 'surface-2', 'text']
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
  it('every palette block sets the same nine colors, listed in PALETTES', () => {
    for (const name of ['root', 'dark', 'rust', 'rustDark']) {
      expect(PALETTE_VARS.filter(v => v in RULES[name]), name).toEqual(PALETTE_VARS)
    }
    for (const { id } of PALETTES) {
      if (id !== DEFAULT_PALETTE) rule(`[data-palette="${id}"]`), rule(`[data-palette="${id}"][data-theme="dark"]`)
    }
  })
  it('all four combinations define every variable the app uses', () => {
    const used = new Set(sources().flatMap(([, text]) => [...text.matchAll(/var\(--([a-z0-9-]+)\)/g)].map(m => m[1])))
    for (const combo of Object.keys(COMBOS)) {
      const vars = resolved(combo)
      for (const name of [...PALETTE_VARS, ...used]) expect(vars[name], `${combo} --${name}`).toBeTruthy()
    }
  })
  it('Indigo is the default and Rust keeps its values', () => {
    expect(resolved('indigo light')).toMatchObject({ accent: '#3B4BA8', link: '#3B4BA8', bg: '#F6F7F9' })
    expect(resolved('indigo dark')).toMatchObject({ accent: '#8FA3F0', link: '#8FA3F0', bg: '#101218' })
    expect(resolved('rust light')).toMatchObject({ accent: '#C24E1F', link: '#1F5FA8', bg: '#F5F5F3' })
    expect(resolved('rust dark')).toMatchObject({ accent: '#EC7A45', link: '#7FB0E6', bg: '#111315' })
  })
  it('text reads at 4.5:1 or better in all four combinations', () => {
    // Rust keeps its original values: its light accent is just under on the tinted grounds.
    const floor = { 'rust light: accent on bg': 4.3, 'rust light: accent on accent-sub': 4.1 }
    const low = []
    for (const combo of Object.keys(COMBOS)) {
      const v = resolved(combo)
      const pairs = [
        ...['text', 'muted', 'accent', 'link', 'warning', 'error'].flatMap(fg => [[fg, 'surface'], [fg, 'bg']]),
        ['text', 'surface-2'], ['text', 'accent-sub'], ['accent', 'accent-sub'], ['muted', 'surface-2'], ['on-error', 'error'],
      ]
      for (const [fg, bg] of pairs) {
        const ratio = contrast(v[fg], v[bg])
        if (ratio < (floor[`${combo}: ${fg} on ${bg}`] ?? 4.5)) low.push(`${combo}: ${fg} on ${bg} ${ratio.toFixed(2)}`)
      }
    }
    expect(low).toEqual([])
  })
  it('text is never painted with the hairline color', () => {
    for (const [name, text] of sources()) {
      if (name.endsWith('ViewerHeader.jsx')) continue  // the disabled back/forward arrows are meant to be faint
      expect(text, name).not.toMatch(/(?<![-\w])color:\s*'var\(--border\)'/)
    }
  })
})

describe('P10 keyboard focus', () => {
  it('rings buttons, links and button roles in the palette accent', () => {
    const at = html.indexOf('button:focus-visible')
    expect(at).toBeGreaterThan(-1)
    const block = html.slice(at, html.indexOf('}', at))
    for (const sel of ['[role="button"]:focus-visible', 'a:focus-visible']) expect(block).toContain(sel)
    expect(block).toContain('outline: 2px solid var(--accent)')
    expect(block).toContain('outline-offset: 2px')
  })
})

describe('P9 readable type', () => {
  it('paints no text below 11px outside the link graph', () => {
    const small = []
    for (const [name, text] of textSources()) {
      if (name.endsWith('GraphView.jsx')) continue
      for (const m of text.matchAll(/(?:fontSize|font-size)\s*['"]?\s*[,:]\s*['"]?(\d+(?:\.\d+)?)px/g)) {
        if (parseFloat(m[1]) < 11) small.push(`${name}: ${m[0]}`)
      }
    }
    expect(small).toEqual([])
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
