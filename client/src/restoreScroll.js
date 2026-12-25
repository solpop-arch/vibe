// Put a scroll container back where it was. Images that load afterwards make the
// document taller, so re-apply on each load until the target is reachable or the
// reader takes over.
export function restoreScrollTop(el, top) {
  const apply = () => {
    el.scrollTop = top
    return el.scrollTop >= top - 1
  }
  if (!apply()) reapplyOnLoad(el, apply)
}

// Calls `apply` after each load inside `el`, until it returns true, the reader
// takes over or two seconds pass.
export function reapplyOnLoad(el, apply) {
  const events = ['wheel', 'pointerdown', 'keydown', 'touchstart']
  let timer = null
  const stop = () => {
    clearTimeout(timer)
    el.removeEventListener('load', again, true)
    events.forEach(e => window.removeEventListener(e, stop, true))
  }
  const again = () => { if (apply()) stop() }
  el.addEventListener('load', again, true)
  events.forEach(e => window.addEventListener(e, stop, true))
  timer = setTimeout(stop, 2000)
}
