// The editor, and everything that compares text, works on LF only: a textarea
// shows CRLF as LF and counts the caret that way. The file keeps its own line
// endings, which are put back when it is written.

const ENDING = /\r\n|\r|\n/

export const toLF = (text) => text.replace(/\r\n?/g, '\n')

// How far ahead an unchanged line of a mixed file is looked for.
const LOOKAHEAD = 200

const commonest = (endings) => {
  const counts = new Map()
  for (const e of endings) counts.set(e, (counts.get(e) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1])[0][0]
}

// `text` (LF) with the line endings of `original`, the file it will replace.
// A line that is still there keeps its ending; others get the commonest one.
export function withEol(text, original) {
  if (!original?.includes('\r')) return text
  const parts = original.split(/(\r\n|\r|\n)/)
  const old = parts.filter((_, i) => i % 2 === 0)
  const endings = parts.filter((_, i) => i % 2 === 1)
  const usual = commonest(endings)
  const lines = text.split(ENDING)

  let head = 0
  while (head < old.length && head < lines.length && old[head] === lines[head]) head++
  let tail = 0
  while (tail < old.length - head && tail < lines.length - head && old[old.length - 1 - tail] === lines[lines.length - 1 - tail]) tail++

  let at = head  // the next old line not yet matched
  return lines.map((line, i) => {
    if (i === lines.length - 1) return line
    let from = -1
    if (i < head) from = i
    else if (i >= lines.length - tail) from = old.length - (lines.length - i)
    else {
      const end = Math.min(old.length - tail, at + (line ? LOOKAHEAD : 1))
      for (let k = at; k < end; k++) if (old[k] === line) { from = k; at = k + 1; break }
    }
    return line + (endings[from] ?? usual)
  }).join('')
}
