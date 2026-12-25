import { nfc } from './search'

// Tabs with the same file name show as much of their folder as tells them apart.
export function folderHints(tabs) {
  const byName = new Map()
  for (const t of tabs) {
    if (!byName.has(t.file.name)) byName.set(t.file.name, [])
    byName.get(t.file.name).push(t)
  }
  const hints = new Map()
  for (const same of byName.values()) {
    if (same.length < 2) continue
    const dirs = same.map(t => nfc(t.file.path).split('/').slice(0, -1))
    same.forEach((t, i) => {
      let n = 1
      const tail = (d) => d.slice(-n).join('/')
      while (n < dirs[i].length && dirs.some((d, j) => j !== i && tail(d) === tail(dirs[i]))) n++
      hints.set(t.id, tail(dirs[i]))
    })
  }
  return hints
}
