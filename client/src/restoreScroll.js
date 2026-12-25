// Put a scroll container back where it was. Images that load afterwards make the
// document taller, so re-apply on each load until the target is reachable or the
// reader takes over.
export function restoreScrollTop(el, top) {
  el.scrollTop = top
  if (el.scrollTop >= top - 1) return
  const events = ['wheel', 'pointerdown', 'keydown', 'touchstart']
  let timer = null
  const stop = () => {
    clearTimeout(timer)
    el.removeEventListener('load', apply, true)
    events.forEach(e => window.removeEventListener(e, stop, true))
  }
  const apply = () => {
    el.scrollTop = top
    if (el.scrollTop >= top - 1) stop()
  }
  el.addEventListener('load', apply, true)
  events.forEach(e => window.addEventListener(e, stop, true))
  timer = setTimeout(stop, 2000)
}
