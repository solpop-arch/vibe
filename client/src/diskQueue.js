// Reads and writes of one path run one after another, so a slow read can't
// answer with a version older than a save that has already finished.
export function createPathQueue() {
  const tails = new Map()
  const run = (path, task) => {
    const result = (tails.get(path) || Promise.resolve()).then(task)
    const tail = result.catch(() => {})
    tails.set(path, tail)
    tail.then(() => { if (tails.get(path) === tail) tails.delete(path) })
    return result
  }
  const idle = () => Promise.all([...tails.values()])
  return { run, idle }
}
