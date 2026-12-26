// skillsaw site: the search, the tabs, the copy buttons, the livery control, the chat and the maps.
;(function () {
  // The search of the shared header and footer. On ember-workbench.dev the palette of the
  // Workbench opens (command-palette/boot.js). In another place, the Scribe palette of this site
  // opens. With no palette (file://), the control stays a link to the search of the Workbench.
  function search() {
    function open(event) {
      if (document.querySelector('script[src*="command-palette/boot.js"]')) return
      var host = document.querySelector('[data-scribe-palette]')
      var button = host && host.shadowRoot && host.shadowRoot.querySelector('button')
      if (!button) return
      event.preventDefault()
      button.click()
    }
    document.addEventListener('click', function (event) {
      if (event.metaKey || event.ctrlKey || event.shiftKey) return
      if (event.target.closest('[data-workbench-search]')) open(event)
    })
    document.addEventListener('keydown', function (event) {
      if (event.key !== '/' || event.metaKey || event.ctrlKey || event.altKey) return
      var at = event.composedPath()[0]
      if (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName)) return
      open(event)
    })
  }

  // The page is dark, so an example in a frame starts with its dark theme. The theme button of
  // the example still works. A frame of a file:// page refuses this, and keeps the system theme.
  function frame(el) {
    function dark() {
      try {
        el.contentDocument.documentElement.dataset.theme = 'dark'
      } catch (e) {
        // The example keeps the theme of the system.
      }
    }
    dark()
    el.addEventListener('load', dark)
  }

  // The pages of the guide: a menu that is closed on a phone and always open on a wide screen.
  function guideMenu(menu) {
    var wide = matchMedia('(min-width: 861px)')
    function fit() {
      menu.open = wide.matches
    }
    fit()
    wide.addEventListener('change', fit)
    // A long menu starts at the current page.
    var box = menu.parentElement
    var here = menu.querySelector('[aria-current="page"]')
    if (wide.matches && here) {
      var below = here.getBoundingClientRect().top - box.getBoundingClientRect().top
      if (below > box.clientHeight * 0.7) box.scrollTop = below - box.clientHeight / 2
    }
  }

  // Tabs: the arrow keys move between the tabs, as the ARIA pattern says.
  function tabs(box) {
    var list = box.querySelector('[role="tablist"]')
    var buttons = Array.prototype.slice.call(list.querySelectorAll('[role="tab"]'))
    function select(button, focus) {
      buttons.forEach(function (b) {
        var on = b === button
        b.setAttribute('aria-selected', String(on))
        b.tabIndex = on ? 0 : -1
        document.getElementById(b.getAttribute('aria-controls')).hidden = !on
      })
      if (focus) button.focus()
    }
    buttons.forEach(function (button, i) {
      button.addEventListener('click', function () {
        select(button)
      })
      button.addEventListener('keydown', function (event) {
        var step = { ArrowRight: 1, ArrowLeft: -1 }[event.key]
        if (!step) return
        event.preventDefault()
        select(buttons[(i + step + buttons.length) % buttons.length], true)
      })
    })
    select(list.querySelector('[aria-selected="true"]') || buttons[0])
  }

  // The clipboard API needs a secure context and a permission. The old command is the fallback.
  function copyText(text) {
    function fallback() {
      var area = document.createElement('textarea')
      area.value = text
      area.style.position = 'fixed'
      area.style.opacity = '0'
      document.body.appendChild(area)
      area.select()
      var ok = document.execCommand('copy')
      area.remove()
      return ok ? Promise.resolve() : Promise.reject(new Error('copy failed'))
    }
    if (navigator.clipboard && window.isSecureContext)
      return navigator.clipboard.writeText(text).catch(fallback)
    return fallback()
  }

  function copyButton(button) {
    button.addEventListener('click', function () {
      var code = button.closest('[data-copy-block]').querySelector('code')
      copyText(code.textContent.trim()).then(
        function () {
          button.textContent = 'Copied'
        },
        function () {
          button.textContent = 'Select the text'
        },
      )
      setTimeout(function () {
        button.textContent = 'Copy'
      }, 1600)
    })
  }

  // The livery control sets one custom property. The CSS makes each tint from it.
  function livery(box) {
    var preview = box.querySelector('.livery-preview')
    var name = box.querySelector('[data-livery-name]')
    var picker = box.querySelector('[data-livery-accent]')
    var swatches = Array.prototype.slice.call(box.querySelectorAll('[data-accent]'))
    function show(accent) {
      var text = name.value.trim() || 'Your project'
      preview.style.setProperty('--pick', accent)
      picker.value = accent
      swatches.forEach(function (s) {
        s.setAttribute('aria-pressed', String(s.dataset.accent === accent))
      })
      box.querySelector('[data-livery-shown]').textContent = text
      box.querySelector('[data-livery-initial]').textContent = text.charAt(0).toUpperCase()
      // Keep the command safe to paste: no character that a shell reads in double quotes.
      // The build highlights the command. Change only its two strings, so the colours stay.
      var strings = box.querySelectorAll('[data-livery-command] .tok-str')
      strings[0].textContent = '"' + text.replace(/["\\$`!]/g, '') + '"'
      strings[1].textContent = '"' + accent + '"'
    }
    name.addEventListener('input', function () {
      show(picker.value)
    })
    picker.addEventListener('input', function () {
      show(picker.value)
    })
    swatches.forEach(function (s) {
      s.addEventListener('click', function () {
        show(s.dataset.accent)
      })
    })
    show(picker.value)
  }

  // The chat plays a real interview one message at a time, when it comes into view. An agent
  // message types first. Before an answer, the chosen option of the question gets its mark.
  // With reduced motion, or with no IntersectionObserver, the full chat stays as it is.
  function chat(box) {
    if (matchMedia('(prefers-reduced-motion: reduce)').matches) return
    if (!('IntersectionObserver' in window)) return
    var log = box.querySelector('.chat-log')
    var button = box.querySelector('[data-chat-play]')
    var messages = Array.prototype.slice.call(log.children)
    var timer = null

    function later(fn, ms) {
      timer = setTimeout(fn, ms)
    }
    // Scroll the log only. The page stays where the reader put it.
    function follow(message) {
      var bottom = message.offsetTop + message.offsetHeight + 16 - log.clientHeight
      if (bottom > log.scrollTop) log.scrollTo({ top: bottom, behavior: 'smooth' })
    }
    function reading(message) {
      return Math.min(3400, 700 + message.textContent.length * 11)
    }
    function chosen(message, on) {
      var option = message && message.querySelector('[data-chosen]')
      if (option) option.classList.toggle('is-chosen', on)
    }
    function showAll() {
      clearTimeout(timer)
      box.classList.remove('is-playing')
      messages.forEach(function (m) {
        m.classList.remove('is-waiting', 'is-typing')
        chosen(m, false)
      })
      button.textContent = 'Play again'
    }
    function reset() {
      clearTimeout(timer)
      box.classList.add('is-playing')
      button.textContent = 'Show all'
      messages.forEach(function (m) {
        m.classList.add('is-waiting')
        m.classList.remove('is-typing')
        chosen(m, false)
      })
      log.scrollTop = 0
    }
    function step(i) {
      if (i >= messages.length) return showAll()
      var m = messages[i]
      if (m.classList.contains('agent')) {
        m.classList.remove('is-waiting')
        m.classList.add('is-typing')
        follow(m)
        return later(function () {
          m.classList.remove('is-typing')
          follow(m)
          later(function () {
            step(i + 1)
          }, reading(m))
        }, 750)
      }
      chosen(messages[i - 1], true)
      later(
        function () {
          m.classList.remove('is-waiting')
          follow(m)
          later(function () {
            step(i + 1)
          }, 900)
        },
        i === 0 ? 200 : 700,
      )
    }
    function play() {
      reset()
      step(0)
    }

    button.hidden = false
    button.addEventListener('click', function () {
      if (box.classList.contains('is-playing')) showAll()
      else play()
    })
    reset()
    var seen = new IntersectionObserver(
      function (entries) {
        if (!entries[0].isIntersecting) return
        seen.disconnect()
        play()
      },
      { threshold: 0.35 },
    )
    seen.observe(box)
  }

  // The lifecycle map. The ladder shows the skills of one phase and the steps of one skill;
  // a hover, a focus or a click selects. With no script, the ladder shows all of them.
  function ladder(box) {
    box.classList.add('lc-js')
    function pick(attr, value) {
      Array.prototype.forEach.call(box.querySelectorAll('[' + attr + ']'), function (el) {
        var on = el.getAttribute(attr) === value
        if (el.tagName === 'BUTTON') el.setAttribute('aria-pressed', String(on))
        else el.hidden = !on
      })
    }
    function phase(id) {
      pick('data-phase', id)
      var first = box.querySelector('.lc-skills ol[data-phase="' + id + '"] [data-skill]')
      if (first) pick('data-skill', first.getAttribute('data-skill'))
    }
    Array.prototype.forEach.call(
      box.querySelectorAll('button[data-phase], button[data-skill]'),
      function (b) {
        var go = function () {
          if (b.getAttribute('aria-pressed') === 'true') return
          if (b.hasAttribute('data-phase')) phase(b.getAttribute('data-phase'))
          else pick('data-skill', b.getAttribute('data-skill'))
        }
        b.addEventListener('mouseenter', go)
        b.addEventListener('focus', go)
        b.addEventListener('click', go)
      },
    )
    var start =
      box.querySelector('button[data-phase][aria-pressed="true"]') ||
      box.querySelector('button[data-phase]')
    phase(start.getAttribute('data-phase'))
    // A link to a skill or to a step (#lc-<skill>, #lc-<skill>-<n>) opens the ladder at that part.
    function fromHash() {
      var part = location.hash.length > 1 && document.getElementById(location.hash.slice(1))
      var section = part && box.contains(part) && part.closest('section[data-skill]')
      if (!section) return
      var skill = section.getAttribute('data-skill')
      var button = box.querySelector('button[data-skill="' + skill + '"]')
      phase(button.closest('ol').getAttribute('data-phase'))
      pick('data-skill', skill)
      part.scrollIntoView({ block: 'center' })
    }
    fromHash()
    window.addEventListener('hashchange', fromHash)
  }

  // The kanban board. A hover, a focus or a click on a card shows its steps in the panel under
  // the board. With no script, each card opens in place.
  function kanban(box) {
    var panel = box.nextElementSibling
    if (!panel || !panel.classList.contains('lc-panel')) return
    box.classList.add('lc-js')
    function show(card) {
      Array.prototype.forEach.call(box.querySelectorAll('details'), function (c) {
        c.classList.toggle('lc-on', c === card)
      })
      var name = card.querySelector('summary b').textContent
      var more = card.querySelector('.lc-more')
      panel.innerHTML = ''
      var head = document.createElement('header')
      var h = document.createElement('h3')
      h.textContent = name
      var n = document.createElement('span')
      n.textContent = card.querySelector('.lc-head').textContent
      head.appendChild(h)
      head.appendChild(n)
      // A step with no skill has no guide page, so it has no link.
      if (more) head.appendChild(more.cloneNode(true))
      panel.appendChild(head)
      panel.appendChild(card.querySelector('.lc-steps').cloneNode(true))
    }
    Array.prototype.forEach.call(box.querySelectorAll('details'), function (card) {
      var summary = card.querySelector('summary')
      card.addEventListener('mouseenter', function () {
        show(card)
      })
      summary.addEventListener('focus', function () {
        show(card)
      })
      summary.addEventListener('click', function (event) {
        event.preventDefault()
        show(card)
        panel.scrollIntoView({ block: 'nearest', behavior: 'smooth' })
      })
    })
    show(box.querySelector('details[data-start]') || box.querySelector('details'))
  }

  // The interview map. A click, Enter or Space on a skill shows its run: the counts, the people,
  // the sources, the result and the panel. With no script, each run shows below the others.
  function interviewMap(box) {
    var all = function (selector) {
      return Array.prototype.slice.call(box.querySelectorAll(selector))
    }
    var buttons = all('button[data-run]')
    function select(button) {
      var run = button.getAttribute('data-run')
      buttons.forEach(function (b) {
        b.setAttribute('aria-pressed', String(b === button))
      })
      all('[data-for]').forEach(function (el) {
        el.hidden = el.getAttribute('data-for') !== run
      })
      all('[data-runs]').forEach(function (el) {
        el.classList.toggle('is-on', el.getAttribute('data-runs').split(' ').indexOf(run) >= 0)
      })
    }
    buttons.forEach(function (button) {
      button.addEventListener('click', function () {
        select(button)
        box.classList.add('is-changed')
        box.querySelector('[role="status"]').textContent = button.getAttribute('data-said')
      })
    })
    all('[data-flow]').forEach(function (el) {
      el.hidden = false
    })
    select(box.querySelector('button[aria-pressed="true"]'))
  }

  document.addEventListener('DOMContentLoaded', function () {
    var each = function (selector, fn) {
      Array.prototype.forEach.call(document.querySelectorAll(selector), fn)
    }
    search()
    each('.frame iframe', frame)
    each('.guide-menu', guideMenu)
    each('[data-tabs]', tabs)
    each('[data-copy]', copyButton)
    each('[data-livery]', livery)
    each('[data-chat]', chat)
    each('[data-interview-map]', interviewMap)
    each('[data-lifecycle="ladder"]', ladder)
    each('[data-lifecycle="kanban"]', kanban)
  })
})()
