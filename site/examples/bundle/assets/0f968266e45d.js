// The viewer of the knowledge base bundle. `skillsaw publish tree` puts this file in the bundle.
// It draws the tree and the crumbs from script#sk-viewer, and shows each page in a frame:
//   #<page link>          a page, such as #adr-0003-scaled-scroll
//   #<page link>--<id>    a part of the page: a section or a card
//   #<kind>               a kind index, such as #prd
//   no hash               the overview: the knowledge base page
//   #p-…, #group-…        an old link of the knowledge base page: the overview at that place
// A page in a frame runs in embed mode (?kb=1, base.js) and talks to the viewer with postMessage.
// A click loads the next page in a second frame under the page on show, and the viewer swaps the
// two frames when the next page says that it is ready: the reader never sees an empty frame.
;(() => {
  const source = document.getElementById('sk-viewer')
  let data
  try {
    data = JSON.parse(source ? source.textContent : '')
  } catch (e) {
    return
  }
  const root = document.documentElement
  const SK = window.SKILLSAW || {}
  const opaque = location.origin === 'null' || location.protocol === 'file:'
  const target = opaque ? '*' : location.origin
  const make = (tag, cls, text) => {
    const el = document.createElement(tag)
    if (cls) el.className = cls
    if (text) el.textContent = text
    return el
  }
  const decode = text => {
    try {
      return decodeURIComponent(text)
    } catch (e) {
      return text
    }
  }
  // Page routes are fragments. Links out of the viewer must use HTTP or HTTPS.
  const setLink = (link, href) => {
    if (typeof href === 'string' && /^(?:#|https?:\/\/)/i.test(href))
      link.href = href.replace(/[<>"`]/g, encodeURIComponent)
  }

  // ---------- the pages and the routes ----------
  function pagesSection() {
    const OVERVIEW = { key: 'tree', link: '', path: data.overview, title: data.title, overview: true }
    const docs = []
    for (const g of data.groups)
      for (const p of g.projects)
        p.docs.forEach((d, i) =>
          docs.push(Object.assign({}, d, { group: g, project: p, first: i === 0 })),
        )
    const indexes = data.indexes.map(i => Object.assign({ index: true, sections: [] }, i))
    const pages = docs.concat(indexes)
    // The anchors of the overview: the old links of the knowledge base page.
    const anchors = new Set(['whats-new', 'tech-tree'])
    for (const g of data.groups) {
      anchors.add('group-' + (g.id || 'not-placed'))
      g.projects.forEach(p => anchors.add(p.pane))
    }
    if (data.maintenance) anchors.add(data.maintenance.pane)

    // The page that fits, with the longest value of the key.
    function longest(list, key, fits) {
      let best = null
      for (const p of list) if (fits(p) && (!best || p[key].length > best[key].length)) best = p
      return best
    }
    // The route of a hash: the page with the longest link at the start of the hash, and the part.
    function parse(hash) {
      const h = decode(hash.replace(/^#/, ''))
      if (pageOf(h)) return pageOf(h)
      return !h || anchors.has(h)
        ? { page: OVERVIEW, part: h }
        : { page: OVERVIEW, part: '', missing: h }
    }
    function pageOf(h) {
      const page = longest(pages, 'link', p => h === p.link || h.startsWith(p.link + '--'))
      return page && { page, part: h.slice(page.link.length + 2) }
    }
    const hashOf = (page, part) =>
      page.overview ? (part ? '#' + part : '') : '#' + page.link + (part ? '--' + part : '')

    // The page at a path of a frame, such as /docs/adr/0003-scaled-scroll/index.html.
    // A path that ends in / is the index.html of its folder.
    const full = path => (path.endsWith('/') ? path + 'index.html' : path)
    function pageAt(path) {
      path = full(path)
      if (path === full(decode(location.pathname))) return OVERVIEW
      return longest(pages.concat(OVERVIEW), 'path', p => path.endsWith('/' + p.path))
    }

    return { OVERVIEW, docs, indexes, pages, parse, hashOf, pageAt }
  }
  const { OVERVIEW, docs, indexes, pages, parse, hashOf, pageAt } = pagesSection()

  // ---------- the top bar ----------
  function topBarSection() {
    function drawBrand() {
      const brand = make('template')
      brand.innerHTML = SK.brand || ''
      const mark = brand.content.querySelector('.brand-mark')
      const logo = document.querySelector('.brand-logo')
      if (mark) {
        logo.append(mark)
        logo.hidden = false
      }
      if (SK.name) document.querySelector('.sk-wordmark').textContent = SK.name
    }
    drawBrand()
    const crumbs = document.querySelector('.sk-crumbs ol')
    const h1 = document.querySelector('.kbv-h1')
    const mdBtn = document.querySelector('.kbv-md')
    const themeBtn = document.querySelector('.theme-toggle')
    const pagesBtn = document.querySelector('.kbv-pages')
    const drawerBtn = document.querySelector('.kbv-drawer')

    return { crumbs, h1, mdBtn, themeBtn, pagesBtn, drawerBtn }
  }
  const { crumbs, h1, mdBtn, themeBtn, pagesBtn, drawerBtn } = topBarSection()

  // ---------- the tree ----------
  function foldSection() {
    const nav = document.querySelector('.kbv-tree')
    const list = nav.querySelector('.sk-tree')
    const links = new Map() // key -> <a>
    const folds = []
    // What the reader closed: the tree, a group or a plan. It stays in this browser for this
    // knowledge base, and the viewer works when it cannot read localStorage.
    const STORE = 'skillsaw-kb:' + location.pathname
    const shut = readShut()
    function readShut() {
      try {
        return JSON.parse(localStorage.getItem(STORE) || '{}')
      } catch (e) {
        return {}
      }
    }
    const keep = () => {
      try {
        localStorage.setItem(STORE, JSON.stringify(shut))
      } catch (e) {}
    }
    const item = (cls, ...kids) => {
      const li = make('li', cls)
      li.append(...kids)
      return li
    }
    const listOf = (cls, items) => {
      const ul = make('ul', cls)
      ul.append(...items)
      return ul
    }
    // A button that shows and hides a list. A fold with an id remembers that the reader closed it.
    function fold(btn, ul, id) {
      btn.type = 'button'
      const set = open => {
        ul.hidden = !open
        btn.setAttribute('aria-expanded', String(open))
      }
      set(!(id && shut[id]))
      btn.addEventListener('click', () => {
        const open = ul.hidden
        set(open)
        if (id) {
          if (open) delete shut[id]
          else shut[id] = 1
          keep()
        }
      })
      folds.push({ btn, ul })
    }

    return { nav, list, links, folds, shut, keep, item, listOf, fold }
  }
  const { nav, list, links, folds, shut, keep, item, listOf, fold } = foldSection()

  // ---------- the rows of the tree ----------
  function rowSection() {
    // The line icon of each kind: the path of a 24 x 24 outline, drawn with the text colour.
    const DOC = 'M14 3H6a1 1 0 0 0-1 1v16a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V8z M14 3v5h5 M9 13h6 M9 17h6'
    const KIND_ICON = {
      idea: 'M9 18h6 M10 21h4 M12 3a6 6 0 0 0-4 10.5c.6.6 1 1.5 1 2.5h6c0-1 .4-1.9 1-2.5A6 6 0 0 0 12 3z',
      'one-pager': DOC,
      prd: 'M9 3h6v3H9z M9 4.5H6a1 1 0 0 0-1 1V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V5.5a1 1 0 0 0-1-1h-3 M9 12h6 M9 16h6',
      adr: 'M12 4v16 M8 20h8 M5 8h14 M5 8l-3 6a3 3 0 0 0 6 0z M19 8l-3 6a3 3 0 0 0 6 0z',
      walkthrough: 'M12 3a9 9 0 1 0 0 18a9 9 0 0 0 0-18z M10 8.5v7l6-3.5z',
      'qa-steps': 'M4 6l1.5 1.5L8 5 M4 12l1.5 1.5L8 11 M4 18l1.5 1.5L8 17 M11 6h9 M11 12h9 M11 18h9',
      note: 'M5 4h14v11l-5 5H5z M14 20v-5h5',
      'design-review': 'M4 11h16v9H4z M8 11V4h8v7 M10 7.5l1.5 1.5L14 6',
      quality: 'M9 3h6 M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3 M7 15h10',
      triage: 'M4 5h16l-6 7v6l-4 2v-8z',
      branch:
        'M6 3a2 2 0 1 0 0 4a2 2 0 0 0 0-4z M6 17a2 2 0 1 0 0 4a2 2 0 0 0 0-4z M18 5a2 2 0 1 0 0 4a2 2 0 0 0 0-4z M6 7v10 M18 9c0 4-6 4-12 8',
    }
    // The icon of a kind, with the name of the kind for a screen reader.
    function kindIcon(kind, name) {
      const span = make('span', 'sk-kind')
      span.setAttribute('role', 'img')
      span.setAttribute('aria-label', name)
      const NS = 'http://www.w3.org/2000/svg'
      const svg = document.createElementNS(NS, 'svg')
      svg.setAttribute('viewBox', '0 0 24 24')
      svg.setAttribute('aria-hidden', 'true')
      const path = document.createElementNS(NS, 'path')
      path.setAttribute('d', KIND_ICON[kind] || DOC)
      svg.append(path)
      span.append(svg)
      return span
    }
    const link = (page, cls) => {
      const a = make('a', cls)
      setLink(a, hashOf(page, '') || '#')
      if (page.kind) {
        a.append(kindIcon(page.kind, page.label || page.kind))
      }
      a.append(document.createTextNode(page.title))
      links.set(page.key, a)
      return a
    }
    // A pull request of a polish ladder: it opens the report of its last round in a new tab, or a
    // report page of the bundle (a page link, "#quality-…") in the viewer.
    const prItem = pr => {
      const a = make('a', 'kbv-pr')
      setLink(a, pr.href)
      if (!String(pr.href).startsWith('#')) {
        a.target = '_blank'
        a.rel = 'noopener'
      }
      a.title = 'The quality report of the last polish round (' + pr.state + ')'
      a.append(kindIcon('branch', 'Pull request'), document.createTextNode(pr.title))
      return item('sk-doc', a)
    }
    // The pull requests with no plan, and the group of their report pages (the id of its pane).
    const m = data.maintenance
    const mGroup = m && data.groups.find(g => g.id === m.pane)
    // One page of a report of the Maintenance group, next to its pull request.
    const docItems = p => docs.filter(d => d.project === p).map(d => item('sk-doc', link(d, '')))

    return { link, prItem, m, mGroup, docItems }
  }
  const { link, prItem, m, mGroup, docItems } = rowSection()

  // ---------- the sections of a plan ----------
  function planSection() {
    // The sections of a plan, in order: the idea, the decisions, the build (each branch with the
    // records of its polish rounds), the release one-pager, the walkthroughs. A section with no name
    // shows its rows with no head. A kind in no section goes into Other, last.
    const SECTIONS = [
      ['idea', '', ['idea']],
      ['decide', 'Decisions', ['prd', 'adr', 'design-review', 'note']],
      ['build', 'Build', ['quality']],
      ['release', '', ['one-pager']],
      ['walk', 'Walkthroughs', ['walkthrough', 'qa-steps']],
      ['other', 'Other', null],
    ]
    const known = SECTIONS.flatMap(s => s[2] || [])
    // A closed fold of pages: a kind with many pages, or the superseded pages of a section.
    function shutFold(cls, text, count, items) {
      const btn = make('button')
      btn.append(document.createTextNode(text), make('span', '', String(count)))
      const ul = listOf('', items)
      // It starts closed each time: it holds many pages, or old ones.
      fold(btn, ul)
      ul.hidden = true
      btn.setAttribute('aria-expanded', 'false')
      return item(cls, btn, ul)
    }
    const docRow = d => {
      const a = link(d, '')
      // The project row already has the title of its idea, so the idea row says only "Idea".
      if (d.kind === 'idea' && d.first) {
        a.lastChild.textContent = d.label || 'Idea'
        a.title = d.title
      }
      return item('sk-doc', a)
    }
    // The build: each branch, with the records of its rounds under it, then the records of no branch.
    function buildRows(prs, of) {
      const used = new Set()
      const rows = prs.map(pr => {
        const li = prItem(pr)
        const records = of.filter(d => (pr.reports || []).includes(d.key))
        records.forEach(d => used.add(d.key))
        if (records.length) li.append(listOf('', records.map(docRow)))
        return li
      })
      return rows.concat(of.filter(d => !used.has(d.key)).map(docRow))
    }
    // The rows of a section. A kind with more than four pages folds into one row, so 27 ADRs take one line.
    function kindRows(now) {
      const rows = []
      const byKind = new Map() // kind -> the list in its fold
      const size = kind => now.filter(d => d.kind === kind).length
      // A page under another page of the section (an ADR of a PRD) gets an indent for each level.
      const top = Math.min(...now.map(d => d.depth || 0))
      for (const d of now) {
        const di = docRow(d)
        if ((d.depth || 0) > top) di.style.setProperty('--kbv-depth', String(d.depth - top))
        if (size(d.kind) <= 4) rows.push(di)
        else if (byKind.has(d.kind)) byKind.get(d.kind).append(di)
        else {
          const li = shutFold('kbv-kind', d.label + 's', size(d.kind), [di])
          byKind.set(d.kind, li.querySelector('ul'))
          rows.push(li)
        }
      }
      return rows
    }
    const oldRows = old =>
      old.length
        ? [shutFold('kbv-old', '\u{1F5C4}\uFE0F Superseded · ', old.length, old.map(docRow))]
        : []
    // The pages keep the order of the tree, so a page comes right after its parent page.
    function section([id, name, kinds], rest, prs) {
      const of = rest.filter(d => (kinds ? kinds.includes(d.kind) : !known.includes(d.kind)))
      const branches = id === 'build' ? prs || [] : []
      if (!of.length && !branches.length) return []
      const now = of.filter(d => d.status !== 'Superseded')
      const rows = id === 'build' ? buildRows(branches, now) : kindRows(now)
      rows.push(...oldRows(of.filter(d => d.status === 'Superseded')))
      const sec = make('li', 'kbv-sec')
      sec.dataset.sec = id
      if (name) {
        const head = make('p', 'kbv-sec-head')
        head.append(make('span', 'kbv-sec-name', name))
        sec.append(head)
      }
      sec.append(listOf('', rows))
      return [sec]
    }

    return { SECTIONS, section }
  }
  const { SECTIONS, section } = planSection()

  // ---------- the groups ----------
  function groupSection() {
    const rowLink = (text, href) => {
      const a = make('a', 'sk-project-link', text)
      setLink(a, href)
      return a
    }
    function fixedRows() {
      const overview = Object.assign(link(OVERVIEW, 'sk-project-link'), { textContent: 'Overview' })
      const rows = [item('', overview), item('', rowLink("What's new", '#whats-new'))]
      if (data.techTree) rows.push(item('', rowLink('Tech tree', '#tech-tree')))
      return item('sk-group', listOf('kbv-fixed', rows))
    }
    // The project row opens the pane of the plan; each page of the plan is a row under it.
    function planRow(p) {
      const first = docs.find(d => d.key === p.docs[0].key)
      const li = item('sk-project', rowLink(p.title || first.title, '#' + p.pane))
      const rest = docs.filter(d => d.project === p)
      const under = listOf('', SECTIONS.flatMap(s => section(s, rest, p.prs)))
      if (!under.children.length) return li
      const twist = make('button', 'kbv-twist')
      twist.setAttribute('aria-label', 'Pages of ' + first.title)
      li.prepend(twist)
      li.append(under)
      fold(twist, under, 'p:' + p.docs[0].key)
      return li
    }
    function groupRow(g) {
      const title = make('button', 'sk-group-title', g.title || 'Not placed')
      const projects = listOf('', g.projects.map(planRow))
      fold(title, projects, 'g:' + (g.id || g.title))
      return item('sk-group', title, projects)
    }
    // The pull requests with no plan: the Maintenance group, with its pane of the overview. Each
    // report page of a ladder comes after its pull request.
    function maintenanceRow(reports) {
      const under = make('ul')
      for (const pr of m.prs)
        under.append(prItem(pr), ...reports.filter(p => p.ladder === pr.key).flatMap(docItems))
      under.append(...reports.filter(p => !m.prs.some(pr => pr.key === p.ladder)).flatMap(docItems))
      const row = item('sk-project', rowLink(m.project, '#' + m.pane), under)
      return item('sk-group', make('div', 'sk-group-title', m.title), listOf('', [row]))
    }
    function indexRow() {
      const rows = indexes.map(i => item('sk-doc', link(i, '')))
      return item('sk-group', make('div', 'sk-group-title', 'Indexes'), listOf('', rows))
    }
    function drawTree() {
      list.append(fixedRows())
      list.append(...data.groups.filter(g => g.projects.length && g !== mGroup).map(groupRow))
      const reports = mGroup ? mGroup.projects : []
      if (m && m.prs.length + reports.length) list.append(maintenanceRow(reports))
      if (indexes.length) list.append(indexRow())
    }

    return { drawTree }
  }
  const { drawTree } = groupSection()

  // ---------- the page on show ----------
  function markSection() {
    // The tree marks the page; the page lists its own sections on its right. The row of the page
    // stays where it was on the screen, so the tree does not jump.
    function highlight(page) {
      const a = links.get(page.key)
      const seen = a && a.offsetParent ? a.getBoundingClientRect().top : null
      for (const [, x] of links) if (x !== a) x.removeAttribute('aria-current')
      if (!a) return
      a.setAttribute('aria-current', 'page')
      folds.filter(f => f.ul.contains(a)).forEach(openFold)
      if (seen !== null) nav.scrollTop += a.getBoundingClientRect().top - seen
      if (!isInTree(a)) a.scrollIntoView({ block: 'nearest' })
    }
    const openFold = f => {
      if (f.ul.hidden) f.btn.click()
    }
    function isInTree(a) {
      const box = nav.getBoundingClientRect()
      const at = a.getBoundingClientRect()
      return at.top >= box.top && at.bottom <= box.bottom
    }

    // The crumbs: the page above the knowledge base, the group, the project, then the page.
    function crumb(page) {
      crumbs.textContent = ''
      if (data.up) addCrumb(data.up.title, data.up.url)
      if (!page.overview) {
        addCrumb('Overview', '#')
        if (page.index) addCrumb('Indexes')
        else planCrumbs(page)
        addCrumb(page.title).setAttribute('aria-current', 'page')
      }
      document.title = page.overview ? data.title : page.title + ' · ' + data.title
      h1.textContent = page.title
    }
    function addCrumb(text, href) {
      const li = make('li')
      if (href !== undefined) {
        const a = make('a', '', text)
        setLink(a, href)
        li.append(a)
      } else li.textContent = text
      crumbs.append(li)
      return li
    }
    function planCrumbs(page) {
      addCrumb(page.group.title || 'Not placed')
      if (page.first) return
      const top = docs.find(d => d.project === page.project && d.first)
      addCrumb(top.title, hashOf(top, ''))
    }

    return { highlight, crumb }
  }
  const { highlight, crumb } = markSection()

  // ---------- the share links ----------
  // The team link is the claude.ai link of the bundle, and the public link is the viewer under
  // tracker.pagesUrl. Each has the page link in its hash.
  function shareOf(page) {
    const at = url => (page.link ? url + '#' + page.link : url)
    const out = []
    if (data.team) out.push({ kind: 'team', url: at(data.team) })
    if (data.public) out.push({ kind: 'public', url: at(data.public) })
    return Object.assign(
      { key: page.key, title: page.title, links: out },
      data.publicBase ? { publicBase: data.publicBase } : {},
    )
  }

  // ---------- the frames ----------
  function frameSection() {
    const stage = document.querySelector('.kbv-stage')
    const bar = stage.querySelector('.kbv-bar')
    const missing = stage.querySelector('.kbv-missing')
    let current = null
    let pending = null
    let pendingPage = null
    let shownPage = null
    let timer = 0
    let barTimer = 0
    const tell = (f, msg) => {
      try {
        if (f && f.contentWindow)
          f.contentWindow.postMessage(Object.assign({ skillsawKb: 1 }, msg), target)
      } catch (e) {}
    }
    const tellShown = msg => tell(current, msg)
    const tellAll = msg => {
      tell(current, msg)
      tell(pending, msg)
    }
    // base.js puts the layout switches in the top bar of the viewer; the page in the frame applies them.
    document.addEventListener('skillsaw:mode', e => tellAll({ mode: e.detail }))
    const theme = () =>
      root.dataset.theme === 'dark' || root.dataset.theme === 'light' ? root.dataset.theme : ''

    function route() {
      const r = parse(location.hash)
      close(false)
      missing.hidden = !r.missing
      if (r.missing)
        missing.textContent = 'No page has the link #' + r.missing + '. This is the overview.'
      if (shownPage && !pending && shownPage === r.page) {
        // The same page: go to the part, with no load.
        tell(current, { go: r.part })
        return
      }
      load(r.page, r.part)
    }

    // The next page loads in a new frame under the page on show. A frame that is made with its src
    // adds no entry to the history, so Back and Forward follow the hash of the viewer only.
    function load(page, part) {
      if (pending) pending.remove()
      const f = make('iframe', 'kbv-frame')
      f.title = page.title
      f.setAttribute('allow', 'clipboard-write')
      const t = theme()
      f.src =
        page.path +
        '?kb=1&onpage=1' +
        (t ? '&theme=' + t : '') +
        (part ? '#' + encodeURIComponent(part) : '')
      stage.append(f)
      pending = f
      pendingPage = page
      clearTimeout(timer)
      clearTimeout(barTimer)
      // A thin bar shows when the next page takes more than 150 ms.
      barTimer = setTimeout(() => {
        if (pending === f) bar.hidden = false
      }, 150)
      // A page that never says that it is ready still shows.
      timer = setTimeout(() => {
        if (pending === f) swap(f, null)
      }, 6000)
    }

    function swap(f, ready) {
      clearTimeout(timer)
      clearTimeout(barTimer)
      bar.hidden = true
      f.dataset.ready = '1'
      f.classList.add('on')
      if (current) current.remove()
      current = f
      pending = null
      shownPage = pendingPage
      highlight(shownPage)
      crumb(shownPage)
      mdBtn.setAttribute('aria-expanded', 'false')
      greet()
      if (window.SkillsawShare) window.SkillsawShare.render(shareOf(shownPage))
    }
    function greet() {
      tell(current, { share: shareOf(shownPage) })
      // The layout of the viewer goes to each new page, also when the page cannot read localStorage.
      for (const attr of ['density', 'align', 'width'])
        if (root.dataset[attr]) tell(current, { mode: { attr, v: root.dataset[attr] } })
    }

    const isMessage = d =>
      d && typeof d === 'object' && d.skillsawKb === 1 && typeof d.type === 'string'
    const isOurs = e => opaque || e.origin === location.origin
    const isFrom = (f, e) => f && e.source === f.contentWindow
    addEventListener('message', e => {
      const d = e.data
      if (!isMessage(d) || !isOurs(e)) return
      if (isFrom(pending, e)) {
        if (d.type === 'ready') swap(pending, d)
      } else if (isFrom(current, e)) fromPage(d)
    })
    function fromPage(d) {
      const isText = (...keys) => keys.every(k => typeof d[k] === 'string')
      switch (d.type) {
        // A slow page that the viewer showed before it was ready did not hear the first messages.
        case 'ready':
          return greet()
        case 'nav':
          return isText('path') && goTo(d.path, isText('part') ? d.part : '')
        case 'md':
          return mdBtn.setAttribute('aria-expanded', String(d.open === true))
        case 'open':
          return isText('href') && openLink(d.href)
        case 'save':
          return isText('filename', 'data') && save(d.filename, d.data)
      }
    }
    function goTo(path, part) {
      const page = pageAt(path)
      if (!page) {
        missing.textContent = 'No page of this knowledge base has the link ' + path + '.'
        missing.hidden = false
        return
      }
      const next = hashOf(page, part)
      if (next !== decode(location.hash)) location.hash = next
      else if (part) tell(current, { go: part })
    }
    // A click on a link that is in the page for the click only.
    function clickLink(props) {
      const a = Object.assign(make('a'), props)
      document.body.append(a)
      a.click()
      a.remove()
    }
    function openLink(href) {
      if (/^https?:\/\//.test(href)) clickLink({ href, target: '_blank', rel: 'noopener' })
    }

    const NO_SAVE = 'This view cannot save the file. Use Copy.'
    // claude.ai saves a file for the page with the downloads capability; a plain browser downloads it.
    async function save(filename, text) {
      let said = 'Saved.'
      try {
        if (window.claude && typeof window.claude.use === 'function') {
          said = await saveThere(filename, text)
        } else saveHere(filename, text)
      } catch (e) {
        said = e && e.code === 'declined' ? 'Not saved.' : NO_SAVE
      }
      tell(current, { said })
    }
    async function saveThere(filename, text) {
      const dl = await window.claude.use('downloads')
      if (!dl) return NO_SAVE
      await dl.save({ filename, data: text })
      return 'Saved.'
    }
    function saveHere(filename, text) {
      const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }))
      clickLink({ href: url, download: filename })
      setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    return { tellShown, tellAll, theme, route }
  }
  const { tellShown, tellAll, theme, route } = frameSection()

  // ---------- the theme ----------
  function themeSection() {
    // The viewer owns the theme, and each page gets it before it draws.
    const KEY = 'skillsaw-theme'
    const isDark = () =>
      root.dataset.theme
        ? root.dataset.theme === 'dark'
        : matchMedia('(prefers-color-scheme: dark)').matches
    const label = () => {
      themeBtn.textContent = isDark() ? '☀ Light' : '☾ Dark'
      themeBtn.setAttribute('aria-label', isDark() ? 'Switch to light mode' : 'Switch to dark mode')
    }
    themeBtn.addEventListener('click', () => {
      root.dataset.theme = isDark() ? 'light' : 'dark'
      try {
        localStorage.setItem(KEY, root.dataset.theme)
      } catch (e) {}
    })
    new MutationObserver(() => {
      label()
      tellAll({ theme: theme() })
    }).observe(root, { attributes: true, attributeFilter: ['data-theme'] })
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', label)
    label()

    mdBtn.addEventListener('click', () => tellShown({ markdown: true }))
  }
  themeSection()

  // ---------- the drawer on a narrow screen ----------
  function drawerSection() {
    const top = document.querySelector('.sk-top')
    if ('ResizeObserver' in window)
      new ResizeObserver(() => root.style.setProperty('--top', top.offsetHeight + 'px')).observe(top)
    function close(focus) {
      if (!nav.classList.contains('open')) return
      nav.classList.remove('open')
      sidebar()
      if (focus) drawerBtn.focus()
    }
    const narrow = matchMedia('(max-width:760px)')
    // The name and the state of the button follow the tree that the reader sees.
    // The button in the tree hides the tree on a wide screen and closes the drawer on a narrow one.
    // The button in the top bar opens the drawer on a narrow screen.
    function sidebar() {
      const drawer = nav.classList.contains('open')
      const open = narrow.matches ? drawer : !shut.tree
      document.body.classList.toggle('kbv-nopages', !!shut.tree)
      for (const [btn, on] of [
        [pagesBtn, open],
        [drawerBtn, drawer],
      ]) {
        btn.setAttribute('aria-expanded', String(on))
        const name = on ? 'Hide the pages' : 'Show the pages'
        btn.setAttribute('aria-label', name)
        btn.title = name
      }
    }
    narrow.addEventListener('change', sidebar)
    drawerBtn.addEventListener('click', () => {
      const open = !nav.classList.contains('open')
      nav.classList.toggle('open', open)
      if (open) setTimeout(() => search.focus(), 0)
      sidebar()
    })
    pagesBtn.addEventListener('click', () => {
      if (narrow.matches) return close(true)
      if (shut.tree) delete shut.tree
      else shut.tree = 1
      keep()
      sidebar()
    })
    sidebar()
    addEventListener('keydown', e => {
      if (e.key === 'Escape' && nav.classList.contains('open')) close(true)
    })

    return { close }
  }
  const { close } = drawerSection()

  // ---------- the search ----------
  function searchSection() {
    // Titles, leads and sections at once, then the text of each page.
    const search = nav.querySelector('.kbv-search')
    const results = nav.querySelector('.kbv-results')
    const said = nav.querySelector('.kbv-said')
    const texts = new Map() // key -> the Markdown of the page, in lower case
    let loading = null
    const loadTexts = () =>
      loading ||
      (loading = Promise.all(
        pages
          .filter(p => p.md)
          .map(async p => {
            try {
              const res = await fetch(p.md)
              if (res.ok) texts.set(p.key, (await res.text()).replace(/\s+/g, ' '))
            } catch (e) {}
          }),
      ))
    const hasAll = (text, terms) => {
      const t = text.toLowerCase()
      return terms.every(w => t.includes(w))
    }
    function hit(p, id, { label, title, sub } = p) {
      const li = make('li')
      const a = make('a')
      setLink(a, hashOf(p, id) || '#')
      if (sub) a.dataset.text = '1'
      if (label) a.append(make('b', '', label))
      a.append(document.createTextNode(title))
      if (sub) a.append(sub)
      li.append(a)
      results.append(li)
    }
    function snippet(text, word) {
      const at = text.toLowerCase().indexOf(word)
      const from = Math.max(0, at - 40)
      const s = make('span')
      s.append(
        document.createTextNode((from ? '…' : '') + text.slice(from, at)),
        make('mark', '', text.slice(at, at + word.length)),
        document.createTextNode(text.slice(at + word.length, at + word.length + 60) + '…'),
      )
      return s
    }
    function countHits() {
      const k = results.children.length
      said.textContent = k ? k + (k === 1 ? ' result' : ' results') : 'No page has this text.'
    }
    // The pages whose name or lead has each word. Gives the keys of the pages.
    function findPages(terms) {
      const shown = new Set()
      for (const p of pages)
        if (hasAll([p.label, p.title, p.lead].filter(Boolean).join(' '), terms)) {
          shown.add(p.key)
          hit(p, '')
        }
      return shown
    }
    function findSections(terms) {
      const all = pages.flatMap(p => (p.sections || []).map(s => ({ p, s })))
      for (const { p, s } of all.filter(({ s }) => hasAll(s.text, terms)).slice(0, 30))
        hit(p, s.id, { title: p.title + ' › ' + s.text })
    }
    function findTexts(terms, shown) {
      const has = p => !shown.has(p.key) && texts.has(p.key) && hasAll(texts.get(p.key), terms)
      for (const p of pages.filter(has).slice(0, 30))
        hit(p, '', { label: p.label, title: p.title, sub: snippet(texts.get(p.key), terms[0]) })
    }
    let asked = 0
    async function find() {
      const value = search.value.trim()
      const terms = value.toLowerCase().split(/\s+/).filter(Boolean)
      const n = ++asked
      results.textContent = ''
      list.hidden = terms.length > 0
      results.hidden = !terms.length
      if (!terms.length) {
        said.textContent = ''
        return
      }
      const shown = findPages(terms)
      findSections(terms)
      countHits()
      if (value.length < 3) return
      await loadTexts()
      if (n !== asked) return
      findTexts(terms, shown)
      countHits()
    }
    search.addEventListener('input', find)
    function clearSearch() {
      search.value = ''
      find()
    }
    function openFirst(e) {
      const first = results.querySelector('a')
      if (!first) return
      e.preventDefault()
      const href = first.getAttribute('href')
      clearSearch()
      if (href === (decode(location.hash) || '#')) route()
      else location.hash = href
    }
    search.addEventListener('keydown', e => {
      if (e.key === 'Enter') openFirst(e)
      else if (e.key === 'Escape' && search.value) {
        e.stopPropagation()
        clearSearch()
      }
    })
    // A result opens its page, and the search stays for the next result.
    results.addEventListener('click', () => close(false))

    return { search }
  }
  const { search } = searchSection()

  drawTree()
  addEventListener('hashchange', route)
  route()
})()
