import { describe, it, expect } from 'vitest'
import { rankItems } from './search'

const item = (name, path = name) => ({ name, path })
const names = (items, q) => rankItems(items, q).map(r => r.item.name)

describe('rankItems', () => {
  it('orders prefix, word start, inside, then skipped letters', () => {
    const items = ['a-d-o-c', 'mydocs', 'my-docs', 'docs'].map(n => item(n))
    expect(names(items, 'doc')).toEqual(['docs', 'my-docs', 'mydocs', 'a-d-o-c'])
  })
  it('ignores case and counts camelCase as a word start', () => {
    expect(names([item('preview.js'), item('FileViewer.jsx')], 'VIEW')).toEqual(['FileViewer.jsx', 'preview.js'])
  })
  it('matches Korean typed composed against a decomposed file name', () => {
    const nfd = '동기화-설계서.md'.normalize('NFD')
    const [hit] = rankItems([item(nfd)], '설계')
    expect(hit.item.name).toBe(nfd)
    expect([...hit.hits]).toEqual([4, 5])  // positions in the composed name, as shown
    expect(rankItems([item('한글 프로젝트')], '프로'.normalize('NFD'))).toHaveLength(1)
  })
  it('finds letters in order in a long name', () => {
    const items = [item('market-briefing-us'), item('market-briefing-kr')]
    expect(names(items, 'mbk')).toEqual(['market-briefing-kr'])
    expect([...rankItems(items, 'mbk')[0].hits]).toEqual([0, 7, 16])
  })
  it('searches the path too, and a name match beats a path match of the same kind', () => {
    const items = [item('notes.md', 'api/notes.md'), item('api.md', 'docs/api.md')]
    expect(names(items, 'api')).toEqual(['api.md', 'notes.md'])
    expect(names(items, 'docs api')).toEqual(['api.md'])
  })
  it('keeps the given order between equal matches, such as two files of one name', () => {
    const items = [item('index.js', 'b/index.js'), item('index.js', 'a/index.js')]
    expect(rankItems(items, 'index').map(r => r.item.path)).toEqual(['b/index.js', 'a/index.js'])
    expect(rankItems(items, 'a/index').map(r => r.item.path)).toEqual(['a/index.js'])
  })
  it('returns everything untouched for an empty query and nothing for a miss', () => {
    const items = [item('b'), item('a')]
    expect(names(items, '  ')).toEqual(['b', 'a'])
    expect(names(items, 'zzz')).toEqual([])
  })
  it('stays fast over a large file list', () => {
    const items = Array.from({ length: 20000 }, (_, i) => item(`component-${i}.jsx`, `src/features/area-${i % 50}/component-${i}.jsx`))
    rankItems(items, 'c')  // the first pass prepares the text
    const start = performance.now()
    expect(rankItems(items, 'comp 19999')[0].item.name).toBe('component-19999.jsx')
    expect(performance.now() - start).toBeLessThan(500)
  })
})
