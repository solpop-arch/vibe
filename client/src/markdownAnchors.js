import GithubSlugger from 'github-slugger'

const textOf = (node) => node.type === 'text' ? node.value : (node.children || []).map(textOf).join('')

// GitHub-style heading ids (Hangul kept, repeats numbered -1, -2 …) so in-document
// tables of contents written for GitHub work here too. Runs after sanitizing.
export function rehypeHeadingIds() {
  return (tree) => {
    const slugger = new GithubSlugger()
    const walk = (node) => {
      if (node.type === 'element' && /^h[1-6]$/.test(node.tagName) && !node.properties?.id) {
        node.properties = { ...node.properties, id: slugger.slug(textOf(node)) }
      }
      node.children?.forEach(walk)
    }
    walk(tree)
  }
}

export function scrollToAnchor(root, hash) {
  let id = hash.replace(/^#/, '')
  try { id = decodeURIComponent(id) } catch { /* keep the raw text */ }
  if (!root || !id) return
  const all = [...root.querySelectorAll('[id], a[name]')]
  const matches = (el, want) => el.id === want || el.getAttribute('name') === want
  const target = all.find(el => matches(el, id)) ?? all.find(el => matches(el, id.toLowerCase()))
  target?.scrollIntoView({ block: 'start' })
}
