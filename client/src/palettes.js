// Color palettes the user can pick. Their values are CSS variable blocks in index.html.
export const PALETTES = [
  { id: 'indigo', label: 'Indigo' },
  { id: 'rust', label: 'Rust' },
]
export const DEFAULT_PALETTE = 'indigo'
export const PALETTE_KEY = 'vibe-palette'

export const loadPalette = () => {
  const saved = localStorage.getItem(PALETTE_KEY)
  return PALETTES.some(p => p.id === saved) ? saved : DEFAULT_PALETTE
}
