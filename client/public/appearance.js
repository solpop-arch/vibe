// Runs before the first paint, so the saved colors are there from the start.
// (A separate file because the app's CSP allows no inline script.) A palette
// name the stylesheet doesn't know simply shows the default.
;(function () {
  var root = document.documentElement
  root.setAttribute('data-theme', localStorage.getItem('vibe-theme') === 'dark' ? 'dark' : '')
  root.setAttribute('data-palette', localStorage.getItem('vibe-palette') || 'indigo')
})()
