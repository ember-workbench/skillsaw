// The knowledge base: the pane of the #hash, or each pane when the hash names none. The runtime (base.js) draws the tree and
// the search; this script waits for it. With no script, all panes show, one after the other.
;(() => {
  function start() {
    const panes = [...document.querySelectorAll('.kb-pane')]
    if (!panes.length) return
    document.body.classList.add('js-kb')
    function show() {
      const id = location.hash.slice(1)
      const pane = panes.find(p => p.id === id)
      for (const p of panes) p.hidden = !!pane && p !== pane
      for (const a of document.querySelectorAll('nav.toc a[href^="#"]')) {
        if (pane && a.getAttribute('href') === '#' + pane.id) a.setAttribute('aria-current', 'page')
        else a.removeAttribute('aria-current')
      }
    }
    addEventListener('hashchange', show)
    show()
  }
  // base.js draws the tree on DOMContentLoaded; this listener comes after it.
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start)
  else start()
})()
