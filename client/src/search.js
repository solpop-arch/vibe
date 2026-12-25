// Ranking for the project switcher and the file finder. Case and Unicode form do
// not matter (macOS file names arrive decomposed). From best to worst:
// start of the text, start of a word, anywhere inside, letters skipped.
export const PREFIX = 4, WORD = 3, INSIDE = 2, SKIPPED = 1

export const nfc = (s) => String(s ?? '').normalize('NFC')

const lower = (c) => { const l = c.toLowerCase(); return l.length === c.length ? l : c }

// One searchable string: its characters (by code point, so indexes match what is
// shown), folded to lower case, and where words begin.
function prepare(text) {
  const chars = Array.from(nfc(text))
  const folded = chars.map(lower)
  const starts = chars.map((c, i) => {
    if (i === 0) return true
    const p = chars[i - 1]
    if (/[\s\-_./()[\]]/.test(p)) return !/[\s\-_./()[\]]/.test(c)
    return p === folded[i - 1] && c !== folded[i] && !/[\s]/.test(c)  // camelCase
  })
  return { chars, folded, starts }
}

const at = (hay, needle, i) => needle.every((c, k) => hay[i + k] === c)
const range = (from, n) => Array.from({ length: n }, (_, k) => from + k)

function matchTerm({ folded, starts }, term) {
  let inside = -1
  for (let i = 0; i + term.length <= folded.length; i++) {
    if (!at(folded, term, i)) continue
    if (i === 0) return { tier: PREFIX, hits: range(0, term.length) }
    if (starts[i]) return { tier: WORD, hits: range(i, term.length) }
    if (inside < 0) inside = i
  }
  if (inside >= 0) return { tier: INSIDE, hits: range(inside, term.length) }
  const hits = []
  for (let i = 0; i < folded.length && hits.length < term.length; i++) {
    if (folded[i] === term[hits.length]) hits.push(i)
  }
  return hits.length === term.length ? { tier: SKIPPED, hits } : null
}

// Every word of the query has to match; the weakest one decides the tier.
function matchAll(prepared, terms) {
  let tier = PREFIX
  const hits = new Set()
  for (const term of terms) {
    const m = matchTerm(prepared, term)
    if (!m) return null
    tier = Math.min(tier, m.tier)
    for (const h of m.hits) hits.add(h)
  }
  return { tier, hits }
}

const cache = new WeakMap()
const preparedItem = (item) => {
  let p = cache.get(item)
  if (!p || p.name !== item.name || p.path !== item.path) {
    p = { name: item.name, path: item.path, n: prepare(item.name), p: prepare(item.path ?? '') }
    cache.set(item, p)
  }
  return p
}

export const terms = (query) => nfc(query).trim().split(/\s+/).filter(Boolean).map(t => Array.from(t).map(lower))

// Items are {name, path}. Returns [{item, hits}] best first; `hits` are the
// character positions in the NFC name to mark (empty when the path matched).
// Equal ranks keep the order they came in. A name match beats a path match of
// the same tier.
export function rankItems(items, query) {
  const wanted = terms(query)
  if (wanted.length === 0) return items.map(item => ({ item, hits: null }))
  const found = []
  for (let order = 0; order < items.length; order++) {
    const item = items[order]
    const prepared = preparedItem(item)
    const name = matchAll(prepared.n, wanted)
    const path = item.path ? matchAll(prepared.p, wanted) : null
    if (!name && !path) continue
    const nameScore = name ? name.tier * 2 + 1 : 0
    const pathScore = path ? path.tier * 2 : 0
    found.push({ item, order, score: Math.max(nameScore, pathScore), hits: name && nameScore >= pathScore ? name.hits : null })
  }
  found.sort((a, b) => b.score - a.score || a.order - b.order)
  return found.map(({ item, hits }) => ({ item, hits }))
}
