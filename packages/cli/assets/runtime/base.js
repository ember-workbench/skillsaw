// skillsaw base runtime. `skillsaw <kind> build` inlines this file into each artifact.
// It adds the top bar (logo, crumbs, search, the Markdown button, light / dark toggle), the
// Markdown of the page, the tree or contents rail and the tabs. In a frame of the knowledge base
// viewer (?kb=1), embed mode hides the top bar and the contents, and talks to the viewer.
// Data comes from window.SKILLSAW = { brand: "<html of the logo>", name: "<project name>" }.
(() => {
  const root = document.documentElement;
  const data = window.SKILLSAW || {};

  // ---------- theme ----------
  const KEY = 'skillsaw-theme';
  const isDark = () => root.dataset.theme ? root.dataset.theme === 'dark' : matchMedia('(prefers-color-scheme: dark)').matches;
  const setTheme = (t) => {
    if (t === 'dark' || t === 'light') root.dataset.theme = t;
    else delete root.dataset.theme;
  };
  // Embed mode: the page is in a frame of the knowledge base viewer. embed-head.js marks it in the
  // head. The viewer owns the theme, so a stored theme does not apply.
  const query = new URLSearchParams(location.search);
  const embed = query.get('kb') === '1' && window.parent !== window;
  if (embed) {
    root.setAttribute('data-sk-embed', '');
    // The skillsaw viewer asks for On this page; a host with its own comment margin does not.
    if (query.get('onpage') === '1') root.setAttribute('data-sk-onpage', '');
    setTheme(query.get('theme'));
  } else {
    try { const t = localStorage.getItem(KEY); if (t === 'light' || t === 'dark') root.dataset.theme = t; } catch (e) {}
  }
  // A message to the viewer. An opaque origin (a sandbox, a file) cannot name itself as the target.
  const opaque = location.origin === 'null' || location.protocol === 'file:';
  const tell = (msg) => parent.postMessage(Object.assign({ skillsawKb: 1 }, msg), opaque ? '*' : location.origin);

  function themeButton() {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-toggle';
    const label = () => {
      btn.textContent = isDark() ? '☀ Light' : '☾ Dark';
      btn.setAttribute('aria-label', isDark() ? 'Switch to light mode' : 'Switch to dark mode');
    };
    btn.addEventListener('click', () => {
      const next = isDark() ? 'light' : 'dark';
      root.dataset.theme = next;
      label();
      try { localStorage.setItem(KEY, next); } catch (e) {}
      document.dispatchEvent(new CustomEvent('skillsaw:theme', { detail: next }));
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', label);
    label();
    return btn;
  }

  // ---------- Markdown ----------
  // The page as Markdown, for an LLM. markdown.js (window.SkillsawMarkdown) turns a plain tree into
  // the text; this part makes the tree from the live page, so the text has what a script drew.
  // A kind script gives its own Markdown for an element, for example a view that shows one step:
  //   SKILLSAW.markdownFor('#app', (el) => '## Steps\n\n…')
  const own = [];
  data.markdownFor = (selector, fn) => own.push({ selector, fn });

  // The text of a ::before or ::after: only quoted strings, not counter() or attr().
  function pseudoText(el, which) {
    const v = getComputedStyle(el, which).content;
    if (!v || v === 'none' || v === 'normal') return '';
    return [...v.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map((m) => m[1].replace(/\\(.)/g, '$1')).join('');
  }

  function mdTree(el, inPre) {
    const node = { tag: el.localName, attrs: {}, children: [] };
    for (const a of el.attributes) node.attrs[a.name] = a.value;
    if (node.attrs['data-md'] === 'skip') return node;
    for (const o of own) {
      if (!el.matches(o.selector)) continue;
      try {
        return { tag: '#md', attrs: {}, children: [String(o.fn(el) || '')] };
      } catch (e) {
        console.error('skillsaw: the Markdown of ' + o.selector + ' failed', e);
      }
    }
    // A chart or a rendered diagram: only its label. A diagram keeps its Mermaid source elsewhere.
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') {
      const title = el.querySelector(':scope > title');
      if (!node.attrs['aria-label'] && title) node.attrs['aria-label'] = title.textContent;
      return node;
    }
    const style = getComputedStyle(el);
    if (style.display !== 'none') node.attrs['#display'] = style.display;
    // An inline badge with a side margin, such as the id of a requirement, has no space in the HTML.
    if (/^inline/.test(style.display)) {
      const left = parseFloat(style.marginLeft) > 0;
      const right = parseFloat(style.marginRight) > 0;
      if (left || right) node.attrs['#space'] = left && right ? 'both' : left ? 'before' : 'after';
    }
    const pre = inPre || node.tag === 'pre';
    const before = pre ? '' : pseudoText(el, '::before');
    const after = pre ? '' : pseudoText(el, '::after');
    if (before) node.children.push({ tag: '#before', attrs: {}, children: [before] });
    // A fold reads "Hide …" while it is open (folds()); the text keeps its closed label.
    if (el.tagName === 'SUMMARY' && el.dataset.closed) node.children.push(el.dataset.closed);
    else for (const c of el.childNodes) {
      if (c.nodeType === 3) node.children.push(c.data);
      else if (c.nodeType === 1) node.children.push(mdTree(c, pre));
    }
    if (after) node.children.push({ tag: '#after', attrs: {}, children: [after] });
    return node;
  }

  function pageMarkdown(sheet) {
    return window.SkillsawMarkdown ? window.SkillsawMarkdown.toMarkdown(mdTree(sheet, false)) : '';
  }

  // The file name: the folder of an index.html, else the name of the file, else the title.
  function mdName() {
    const clean = (text) => text.replace(/\.html?$/i, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
    let parts = [];
    try { parts = decodeURIComponent(location.pathname).split('/').filter(Boolean); } catch (e) {}
    let name = parts.pop() || '';
    // A path with no HTML file, such as a published page, has no useful name: the title is used.
    if (/^index(\.inline)?\.html?$/i.test(name)) name = parts.pop() || '';
    else if (!/\.html?$/i.test(name)) name = '';
    return (clean(name) || clean(document.title).toLowerCase() || 'page') + '.md';
  }

  function markdownView(sheet) {
    if (!window.SkillsawMarkdown) return null;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'md-toggle';
    btn.textContent = 'Markdown';
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-controls', 'skillsaw-markdown');
    const panel = document.createElement('div');
    panel.className = 'md-panel';
    panel.id = 'skillsaw-markdown';
    panel.dataset.md = 'skip';
    panel.hidden = true;
    panel.innerHTML =
      '<div class="md-bar"><p>The text of this page as Markdown, for an LLM. Each diagram is its Mermaid source.</p>' +
      '<span class="md-actions"><button type="button" data-act="copy">Copy</button>' +
      '<button type="button" data-act="save">Download .md</button>' +
      '<span class="md-said" role="status"></span></span></div>' +
      '<pre class="md-text" tabindex="0" aria-label="Markdown of this page"><code></code></pre>';
    const code = panel.querySelector('code');
    const said = panel.querySelector('.md-said');
    // The page can change after it loads (a diagram state, a filter), so each use makes the text again.
    const fresh = () => (code.textContent = pageMarkdown(sheet));
    let quiet = 0;
    const say = (text) => {
      said.textContent = text;
      clearTimeout(quiet);
      quiet = setTimeout(() => (said.textContent = ''), 4000);
    };
    btn.addEventListener('click', () => {
      const open = panel.hidden;
      if (open) fresh();
      panel.hidden = !open;
      btn.setAttribute('aria-expanded', String(open));
    });
    panel.querySelector('[data-act="copy"]').addEventListener('click', async () => {
      const text = fresh();
      try {
        await navigator.clipboard.writeText(text);
        say('Copied.');
      } catch (e) {
        // No clipboard access (an old browser, or a frame with no permission): select the text.
        const range = document.createRange();
        range.selectNodeContents(code);
        getSelection().removeAllRanges();
        getSelection().addRange(range);
        say('Press Ctrl+C or ⌘C to copy the selected text.');
      }
    });
    // On claude.ai a page cannot start a download: the viewer saves the file for the page with the
    // `downloads` capability, which the page has when it is published with it. In a viewer with no
    // capability, the button is hidden: Copy still works.
    const save = panel.querySelector('[data-act="save"]');
    const viewer = () => !!(window.claude && typeof window.claude.use === 'function');
    let downloads; // undefined: not asked; null: the viewer cannot save; else the capability
    const ask = () => {
      if (!viewer() || downloads !== undefined) return;
      downloads = null;
      save.hidden = true;
      Promise.resolve(window.claude.use('downloads')).then((d) => {
        downloads = d || null;
        save.hidden = !downloads;
      }, () => {});
    };
    // In the viewer, the viewer saves the file and says the result: the page asks for nothing.
    if (!embed) {
      ask();
      btn.addEventListener('click', ask);
    }
    save.addEventListener('click', () => {
      if (embed) return tell({ type: 'save', filename: mdName(), data: fresh() });
      if (downloads) {
        downloads.save({ filename: mdName(), data: fresh() }).then(
          () => say('Saved.'),
          (e) => say(e && e.code === 'declined' ? 'Not saved.' : 'This view cannot save the file. Use Copy.'),
        );
        return;
      }
      if (viewer()) return say('This view cannot save the file. Use Copy.');
      const url = URL.createObjectURL(new Blob([fresh()], { type: 'text/markdown' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = mdName();
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    });
    return { btn, panel, say };
  }

  let mdView = null; // { btn, panel, say } of the Markdown view, for embed mode

  // ---------- the frame: one top bar and the tree of pages ----------
  // `tree build` writes the crumbs and the tree (script.sk-nav) into each page. With them, the
  // top bar has the logo, the crumbs, a search of the tree and the theme button, and nav.toc has
  // the tree with the sections of this page under it. With no tree, nav.toc lists the sections.
  const navData = (() => {
    const el = document.querySelector('script.sk-nav');
    try { return el ? JSON.parse(el.textContent) : null; } catch (e) { return null; }
  })();
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };

  function topBar() {
    if (document.querySelector('.sk-top')) return null;
    const bar = make('header', 'sk-top');
    // data.brand is built by the CLI from the livery; the logo SVG is sanitised there.
    const brand = document.createElement('template');
    brand.innerHTML = data.brand || '';
    const mark = brand.content.querySelector('.brand-mark');
    const home = (cls) => {
      const el = make(navData ? 'a' : 'span', cls);
      if (navData) el.href = navData.kb;
      return el;
    };
    if (mark) {
      const logo = home('brand-logo');
      logo.append(mark);
      if (navData) logo.setAttribute('aria-label', (data.name || 'Knowledge base') + ': knowledge base');
      bar.append(logo);
    }
    // The wordmark, with the crumbs on a line under it. With no crumbs, it is centred on the mark.
    const id = make('div', 'sk-id');
    if (data.name) id.append(Object.assign(home('sk-wordmark'), { textContent: data.name }));
    const crumbs = document.querySelector('nav.sk-crumbs');
    if (crumbs && crumbs.querySelector('li')) id.append(crumbs);
    else if (crumbs) crumbs.remove();
    if (id.children.length) bar.append(id);
    const tools = make('div', 'sk-tools');
    let search = null;
    if (navData) {
      search = make('input');
      search.type = 'search';
      search.placeholder = 'Search pages';
      search.setAttribute('aria-label', 'Search pages');
      tools.append(search);
    }
    // The Markdown view of main.sheet: its button is in the top bar, its panel at the top of the sheet.
    const sheet = document.querySelector('main.sheet');
    const md = sheet ? markdownView(sheet) : null;
    mdView = md;
    if (md) tools.append(md.btn);
    tools.append(themeButton());
    bar.append(tools);
    document.body.prepend(bar);
    if (md) sheet.prepend(md.panel);
    return search;
  }

  function sectionLinks() {
    const heads = [...document.querySelectorAll('main.sheet section[id] > h2')];
    return heads.map((h) => { const a = make('a', '', h.textContent); a.href = '#' + h.parentElement.id; return { a, h }; });
  }

  function railSpy(pairs) {
    if (!pairs.length || !('IntersectionObserver' in window)) return;
    const seen = new Set();
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
      const first = pairs.findIndex((p) => seen.has(p.h.parentElement));
      pairs.forEach((p, i) => p.a.classList.toggle('on', i === first));
    }, { rootMargin: '-10% 0px -60% 0px' });
    pairs.forEach((p) => io.observe(p.h.parentElement));
  }


  const KIND_EMOJI = { 'One-pager': '\u{1F4C4}', PRD: '\u{1F4CB}', ADR: '⚖️', Walkthrough: '\u{1F3AC}',
    'Q/A steps': '✅', Note: '\u{1F5D2}️', 'Design review': '\u{1F5F3}️', 'Quality report': '\u{1F9EA}', Triage: '\u{1F9F9}' };

  // "On this page": the sections of the page in a column on the right, with the section in view marked.
  function onPage() {
    const shell = document.querySelector('.shell');
    const pairs = sectionLinks();
    if (!shell || pairs.length < 3) return;
    const nav = make('nav', 'sk-onpage');
    nav.setAttribute('aria-label', 'On this page');
    nav.dataset.md = 'skip';
    nav.append(make('p', 'sk-onpage-title', 'On this page'));
    const read = make('p', 'sk-progress');
    const pct = make('span', 'sk-read');
    const left = make('span', 'sk-left');
    const meter = make('span', 'sk-meter');
    read.append(pct, meter, left);
    nav.append(read);
    for (const { a, h } of pairs) {
      const tile = getComputedStyle(h, '::before').content;
      const emoji = tile && tile !== 'none' && tile !== 'normal' ? tile.replace(/^"|"$/g, '') : '';
      if (emoji) a.prepend(make('span', 'sk-onpage-emoji', emoji));
      nav.append(a);
    }
    const back = make('button', 'sk-onpage-top', '↑ Back to top');
    back.type = 'button';
    back.addEventListener('click', () => scrollTo({ top: 0 }));
    nav.append(back);
    shell.append(nav);
    railSpy(pairs);
    readProgress(pairs, { pct, left, meter });
  }

  // How much of the page the reader read: a bar under the top bar, the percent and the minutes left.
  // A closed fold has no innerText, so its words count only when the reader opens it.
  function readProgress(pairs, el) {
    const bar = make('span', 'sk-readbar');
    bar.setAttribute('aria-hidden', 'true');
    (embed ? document.body : document.querySelector('.sk-top'))?.append(bar);
    const sheet = document.querySelector('main.sheet');
    let words = 0;
    const count = () => { words = (sheet.innerText.match(/\S+/g) || []).length; };
    const draw = () => {
      const max = document.documentElement.scrollHeight - innerHeight;
      const f = max > 0 ? Math.min(1, Math.max(0, scrollY / max)) : 1;
      const p = Math.round(f * 100);
      for (const x of [bar, el.meter]) x.style.setProperty('--read', String(Math.round(f * 1000) / 1000));
      el.pct.textContent = p + '% read';
      const min = Math.ceil((words * (1 - f)) / 230);
      el.left.textContent = p === 100 ? 'all read' : 'about ' + Math.max(1, min) + ' min left';
      const top = innerHeight * 0.1;
      pairs.forEach((q) => q.a.classList.toggle('done', q.h.parentElement.getBoundingClientRect().bottom < top));
    };
    let queued = false;
    const later = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; draw(); }); } };
    addEventListener('scroll', later, { passive: true });
    addEventListener('resize', later);
    sheet.addEventListener('toggle', () => { count(); later(); }, true);
    count();
    draw();
  }

  // The steps of the process of an idea or a bug report, and the step to do next. The CLI finds
  // the state of each step from the pages, the tickets and the pull requests (src/tree/steps.ts).
  function stepRow() {
    const top = document.querySelector('main.sheet > header');
    if (!top || !navData || !navData.steps) return;
    const WORD = { done: 'done', current: 'the next step', todo: 'not started', skipped: 'not necessary' };
    const row = make('nav', 'sk-steps');
    row.setAttribute('aria-label', 'The steps of this work');
    row.dataset.md = 'skip';
    const list = make('ol');
    for (const s of navData.steps) {
      const li = make('li');
      li.dataset.state = s.state;
      if (s.state === 'current') li.setAttribute('aria-current', 'step');
      const name = make(s.href ? 'a' : 'span', 'sk-step', s.title);
      if (s.href) name.href = s.href;
      // The state is also in words, so the colour is not the only sign.
      name.title = s.title + ': ' + WORD[s.state] + (s.note ? '. ' + s.note : '');
      li.append(name, make('span', 'sk-step-state', WORD[s.state]));
      list.append(li);
    }
    row.append(list);
    const next = navData.steps.find((s) => s.id === navData.next);
    row.append(make('p', 'sk-steps-next', next
      ? 'Next: ' + next.title + (next.note ? ' (' + next.note + ')' : '') + '. Run /skillsaw:next on this page.'
      : 'Each step is done.'));
    top.append(row);
  }

  // The documents of the feature of this page, as a row of chips that a reader can collapse.
  function featureBar() {
    const top = document.querySelector('main.sheet > header');
    if (!top || !navData || !navData.groups) return;
    let project = null;
    for (const g of navData.groups)
      for (const p of g.projects) if (p.docs.some((d) => d.key === navData.here)) project = p;
    if (!project || project.docs.length < 2) return;
    const key = 'skillsaw-feature-bar';
    const bar = make('nav', 'sk-feature');
    bar.setAttribute('aria-label', 'The documents of this feature');
    bar.dataset.md = 'skip';
    const list = make('div', 'sk-feature-list');
    list.id = 'sk-feature-list';
    for (const d of project.docs) {
      const a = make('a');
      a.href = d.href;
      const kind = make('span', 'sk-kind', KIND_EMOJI[d.label] || '\u{1F4C4}');
      kind.setAttribute('role', 'img');
      kind.setAttribute('aria-label', d.label);
      // The chip names the kind; the title of the document is its tooltip.
      a.title = d.title;
      a.append(kind, make('span', 'sk-feature-kind', d.label));
      if (d.status) {
        const s = make('span');
        s.dataset.status = d.state || '';
        s.append(make('span', 'tag', d.status));
        a.append(s);
      }
      if (d.key === navData.here) a.setAttribute('aria-current', 'page');
      list.append(a);
    }
    const toggle = make('button', 'sk-feature-toggle');
    toggle.type = 'button';
    toggle.setAttribute('aria-controls', list.id);
    const set = (collapsed, save) => {
      bar.dataset.collapsed = String(collapsed);
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.textContent = collapsed ? '\u{1F4DA} ' + project.docs.length + ' documents' : 'Hide';
      if (save) try { localStorage.setItem(key, collapsed ? '1' : '0'); } catch { /* no storage */ }
    };
    toggle.addEventListener('click', () => set(bar.dataset.collapsed !== 'true', true));
    bar.append(list, toggle);
    top.append(bar);
    let collapsed = false;
    try { collapsed = localStorage.getItem(key) === '1'; } catch { /* open */ }
    set(collapsed, false);
  }

  // Airy (default) or Compact. Compact opens the folds; back to Airy closes only the folds that it opened.
  // Each fold has one control. "Show …" reads "Hide …" while the fold is open ("Show more" reads
  // "Show less"), and a row (an article with an h3 and a fold) also opens from its title. The
  // listeners are on the document, so a fold that a kind script adds later works the same way.
  function folds() {
    const label = (d) => {
      const s = d.querySelector(':scope > summary');
      if (!s || s.children.length) return;
      if (!s.dataset.closed) s.dataset.closed = s.textContent;
      const shut = s.dataset.closed;
      s.textContent = !d.open ? shut : shut === 'Show more' ? 'Show less' : shut.replace(/^Show\b/, 'Hide');
    };
    document.addEventListener('toggle', (e) => {
      if (e.target.matches && e.target.matches('main.sheet details.more')) label(e.target);
    }, true);
    document.addEventListener('click', (e) => {
      const h = e.target.closest && e.target.closest('main.sheet article > h3');
      if (!h || e.target.closest('a, button, summary, [data-tip]')) return;
      const d = h.parentElement.querySelector(':scope > h3 + details.more');
      if (d) d.open = !d.open;
    });
    for (const d of document.querySelectorAll('main.sheet details.more[open]')) label(d);
  }

  // The hover card. An element with data-tip="<id>" shows a copy of the hidden element with that
  // id: on hover, on focus and on a tap. The card is on the right of the element, or below it
  // when the right has no space. Escape, or a tap out of the element, closes it.
  function tips() {
    let card = null, shown = null;
    const place = () => {
      const r = shown.getBoundingClientRect(), w = card.offsetWidth, h = card.offsetHeight;
      const right = r.right + 8 + w <= innerWidth - 8;
      card.style.left = (right ? r.right + 8 : Math.max(8, Math.min(r.left, innerWidth - w - 8))) + 'px';
      card.style.top = Math.max(8, Math.min(right ? r.top : r.bottom + 6, innerHeight - h - 8)) + 'px';
    };
    const show = (t) => {
      const from = document.getElementById(t.dataset.tip);
      if (!from) return;
      if (!card) {
        card = make('div', 'sk-tip');
        card.id = 'sk-tip';
        card.setAttribute('role', 'tooltip');
        document.body.append(card);
      }
      card.replaceChildren(...from.cloneNode(true).childNodes);
      card.hidden = false;
      shown = t;
      t.setAttribute('aria-describedby', 'sk-tip');
      place();
    };
    const hide = () => { if (card) card.hidden = true; shown = null; };
    const target = (e) => e.target.closest && e.target.closest('[data-tip]');
    const enter = (e) => { const t = target(e); if (t && t !== shown) show(t); };
    const leave = (e) => { const t = target(e); if (t && !(e.relatedTarget && t.contains(e.relatedTarget))) hide(); };
    document.addEventListener('mouseover', enter);
    document.addEventListener('mouseout', leave);
    document.addEventListener('focusin', enter);
    document.addEventListener('focusout', leave);
    document.addEventListener('click', (e) => { const t = target(e); if (!t) hide(); else if (t !== shown) show(t); });
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') hide(); });
    // The card stays beside its element while the page moves.
    addEventListener('scroll', () => { if (shown) place(); }, true);
    addEventListener('resize', hide);
  }

  // The layout modes of the page: one group of icon buttons in the top bar. Each choice is on the
  // root and in localStorage, so the next page (and each frame of the viewer) opens the same way.
  const svg = (d) => '<svg viewBox="0 0 16 16" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  const MODES = [
    { attr: 'density', key: 'skillsaw-density', label: 'Density', opts: [
      ['airy', 'Airy', svg('<path d="M3 3.5h10M3 8h10M3 12.5h10"/>')],
      ['compact', 'Compact', svg('<path d="M3 3h10M3 6.3h10M3 9.7h10M3 13h10"/>')]] },
    { attr: 'align', key: 'skillsaw-align', label: 'Align', def: 'center', opts: [
      ['left', 'Align left', svg('<path d="M2 3h12M2 6.5h7M2 10h12M2 13.5h7"/>')],
      ['center', 'Align center', svg('<path d="M2 3h12M4.5 6.5h7M2 10h12M4.5 13.5h7"/>')],
      ['right', 'Align right', svg('<path d="M2 3h12M7 6.5h7M2 10h12M7 13.5h7"/>')]] },
    { attr: 'width', key: 'skillsaw-width', label: 'Width', opts: [
      ['fixed', 'Fixed width', svg('<rect x="4" y="2.5" width="8" height="11" rx="1"/><path d="M1.5 2v12M14.5 2v12"/>')],
      ['full', 'Full bleed', svg('<path d="M1.5 2v12M14.5 2v12M4 8h8M6 5.8 3.8 8 6 10.2M10 5.8 12.2 8 10 10.2"/>')]] },
  ];
  const modeOf = (attr) => MODES.find((m) => m.attr === attr);
  const storedMode = (m) => {
    try { const v = localStorage.getItem(m.key); if (m.opts.some((o) => o[0] === v)) return v; } catch { /* the default */ }
    return m.def || m.opts[0][0];
  };
  function applyMode(attr, v) {
    const m = modeOf(attr);
    if (!m || !m.opts.some((o) => o[0] === v)) return;
    root.dataset[attr] = v;
    for (const b of document.querySelectorAll('.sk-modes [data-attr="' + attr + '"] button')) b.setAttribute('aria-pressed', String(b.dataset.v === v));
    if (attr === 'density') {
      // A page with data-folds="keep" (a report) keeps each optional part closed in Compact too.
      for (const f of document.querySelectorAll('main.sheet:not([data-folds="keep"]) details.more')) {
        if (v === 'compact' && !f.open) { f.open = true; f.dataset.skOpened = '1'; }
        if (v === 'airy' && f.dataset.skOpened) { f.open = false; delete f.dataset.skOpened; }
      }
    }
  }
  function modes() {
    for (const m of MODES) applyMode(m.attr, storedMode(m));
    const tools = !embed && document.querySelector('body > .sk-top .sk-tools');
    if (!tools) return;
    const group = make('div', 'sk-modes');
    group.setAttribute('role', 'toolbar');
    group.setAttribute('aria-label', 'Page layout');
    for (const m of MODES) {
      const seg = make('div', 'sk-mode');
      seg.setAttribute('role', 'group');
      seg.setAttribute('aria-label', m.label);
      seg.dataset.attr = m.attr;
      for (const [v, label, icon] of m.opts) {
        const b = make('button');
        b.type = 'button';
        b.dataset.v = v;
        b.title = label;
        b.setAttribute('aria-label', label);
        b.innerHTML = icon;
        b.addEventListener('click', () => {
          applyMode(m.attr, v);
          try { localStorage.setItem(m.key, v); } catch { /* a viewer with no storage */ }
          // The viewer of the knowledge base passes the choice to the page in its frame.
          document.dispatchEvent(new CustomEvent('skillsaw:mode', { detail: { attr: m.attr, v } }));
        });
        seg.append(b);
      }
      group.append(seg);
    }
    tools.prepend(group);
    for (const m of MODES) applyMode(m.attr, root.dataset[m.attr]);
  }

  // A screen picture (img.shot) opens large in a dialog. Escape closes it; the focus goes back.
  function showcase() {
    const shots = document.querySelectorAll('main.sheet img.shot');
    if (!shots.length || typeof HTMLDialogElement === 'undefined') return;
    const dlg = make('dialog', 'sk-showcase');
    dlg.dataset.md = 'skip';
    const big = make('img');
    const say = make('p');
    const close = make('button', '', 'Close');
    close.type = 'button';
    close.addEventListener('click', () => dlg.close());
    dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
    dlg.append(close, big, say);
    document.body.append(dlg);
    let from = null;
    dlg.addEventListener('close', () => from && from.focus());
    for (const img of shots) {
      img.tabIndex = 0;
      img.setAttribute('role', 'button');
      img.setAttribute('aria-label', 'Open the picture large: ' + (img.alt || ''));
      const open = () => { from = img; big.src = img.currentSrc || img.src; big.alt = img.alt; say.textContent = img.alt; dlg.showModal(); close.focus(); };
      img.addEventListener('click', open);
      img.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    }
  }

  function tree(nav, search) {
    const onKb = navData.here === 'tree';
    const pairs = onKb ? [] : sectionLinks();
    const list = make('ul', 'sk-tree');
    // Each plan folds. Only the plan of the page is open, so the page is near the top of a long
    // tree. A search shows the matches of a closed plan; an empty search closes the plan again.
    const folds = [];
    for (const g of navData.groups) {
      const gi = make('li', 'sk-group');
      const head = make('div', 'sk-group-title', g.title);
      const projects = make('ul');
      for (const p of g.projects) {
        const pi = make('li', 'sk-project');
        const pa = make('a', 'sk-project-link', p.title);
        pa.href = p.href;
        pi.dataset.text = p.title.toLowerCase();
        const docs = make('ul');
        // Two subheads: the plans, then the walkthroughs and the Q/A steps. No section outline.
        const WALK = ['Walkthrough', 'Q/A steps'];
        for (const [name, of] of [
          ['Plans', p.docs.filter((d) => !WALK.includes(d.label))],
          ['Walkthroughs', p.docs.filter((d) => WALK.includes(d.label))],
        ]) {
          if (!of.length) continue;
          docs.append(make('li', 'sk-subhead', name));
          for (const d of of) {
            const di = make('li', 'sk-doc');
            di.dataset.text = (d.label + ' ' + d.title).toLowerCase();
            const da = make('a');
            da.href = d.href;
            // The kind is an emoji before the title; its name stays for a screen reader.
            const kind = make('span', 'sk-kind', KIND_EMOJI[d.label] || '\u{1F4C4}');
            kind.setAttribute('aria-label', d.label);
            kind.setAttribute('role', 'img');
            da.append(kind, document.createTextNode(d.title));
            di.append(da);
            if (d.key === navData.here) da.setAttribute('aria-current', 'page');
            docs.append(di);
          }
        }
        const twist = make('button', 'sk-twist');
        twist.type = 'button';
        docs.id = 'sk-plan-' + (folds.length + 1);
        twist.setAttribute('aria-controls', docs.id);
        twist.setAttribute('aria-label', 'Pages of ' + p.title);
        const set = (open) => {
          docs.hidden = !open;
          twist.setAttribute('aria-expanded', String(open));
        };
        set(p.docs.some((d) => d.key === navData.here));
        twist.addEventListener('click', () => set(twist.getAttribute('aria-expanded') !== 'true'));
        folds.push({ twist, docs });
        pi.append(twist, pa, docs);
        projects.append(pi);
      }
      gi.append(head, projects);
      list.append(gi);
    }
    const more = make('li', 'sk-group');
    const feed = make('a', 'sk-project-link', "What's new");
    feed.href = (onKb ? '' : navData.kb) + '#whats-new';
    more.append(feed);
    if (navData.techTree) {
      const tech = make('a', 'sk-project-link', 'Tech tree');
      tech.href = (onKb ? '' : navData.kb) + '#tech-tree';
      more.append(tech);
    }
    list.append(more);
    nav.append(list);
    railSpy(pairs);
    // The rail scrolls, not the page: show the page when its row is under the fold of the rail.
    const here = nav.querySelector('a[aria-current="page"]');
    if (here) {
      const below = here.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom;
      if (below > 0) nav.scrollTop += below + nav.clientHeight / 3;
    }
    if (!search) return;
    search.addEventListener('input', () => {
      const t = search.value.trim().toLowerCase();
      for (const f of folds) f.docs.hidden = !t && f.twist.getAttribute('aria-expanded') !== 'true';
      for (const p of nav.querySelectorAll('li.sk-project')) {
        let any = false;
        for (const d of p.querySelectorAll('li.sk-doc')) {
          d.hidden = Boolean(t) && !d.dataset.text.includes(t) && !p.dataset.text.includes(t);
          if (!d.hidden) any = true;
        }
        p.hidden = Boolean(t) && !any && !p.dataset.text.includes(t);
      }
      for (const g of nav.querySelectorAll('li.sk-group')) {
        const ps = g.querySelectorAll('li.sk-project');
        if (ps.length) g.hidden = ![...ps].some((p) => !p.hidden);
      }
    });
  }

  function contents(search) {
    const nav = document.querySelector('nav.toc');
    if (!nav || nav.children.length) return;
    if (navData) return tree(nav, search);
    const pairs = sectionLinks();
    if (!pairs.length) return;
    nav.append(make('div', 'overline', 'Contents'));
    pairs.forEach((p) => nav.append(p.a));
    railSpy(pairs);
  }

  // ---------- tabs ----------
  // <div class="tabs" data-group="g"><button data-tab="a">A</button>…</div>
  // <div class="tab-panel" data-group="g" data-tab="a">…</div>
  function tabs() {
    document.querySelectorAll('.tabs').forEach((bar) => {
      const group = bar.dataset.group || '';
      const buttons = [...bar.querySelectorAll('button[data-tab]')];
      const panels = [...document.querySelectorAll('.tab-panel')].filter((p) => (p.dataset.group || '') === group);
      bar.setAttribute('role', 'tablist');
      const show = (name) => {
        buttons.forEach((b) => { b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', String(b.dataset.tab === name)); });
        panels.forEach((p) => { p.hidden = p.dataset.tab !== name; });
      };
      buttons.forEach((b) => b.addEventListener('click', () => show(b.dataset.tab)));
      const start = buttons.find((b) => b.getAttribute('aria-selected') === 'true') || buttons[0];
      if (start) show(start.dataset.tab);
    });
  }

  // ---------- embed mode: the page side of the knowledge base viewer ----------
  // Each message has skillsawKb: 1. To the viewer: ready, nav, at, open, md and save. From the
  // viewer: theme, go, share, markdown and said. A message counts only when it comes from the
  // parent window, and from the origin of the page when that origin is not opaque.
  const decode = (text) => { try { return decodeURIComponent(text); } catch (e) { return text; } };
  const heads = () => [...document.querySelectorAll('main.sheet section[id] > h2')];
  let quiet = false; // true while the page changes its hash for the viewer

  // The section in view, for the tree of the viewer.
  function spy() {
    const list = heads().map((h) => h.parentElement);
    if (!list.length || !('IntersectionObserver' in window)) return;
    const seen = new Set();
    let last = '';
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) e.isIntersecting ? seen.add(e.target) : seen.delete(e.target);
      const first = list.find((s) => seen.has(s));
      const id = first ? first.id : last;
      if (id !== last) tell({ type: 'at', id: (last = id) });
    }, { rootMargin: '-10% 0px -60% 0px' });
    list.forEach((s) => io.observe(s));
  }

  // Shows the part `go` (an element id, or '' for the top) that the viewer asks for.
  function goTo(go) {
    // The hash of the page follows the viewer, so a script that reads the hash (the panes of the
    // knowledge base page) shows the part. The viewer knows of the change: no nav goes back.
    if (decode(location.hash.slice(1)) !== go) {
      history.replaceState(history.state, '', go ? '#' + encodeURIComponent(go) : location.pathname + location.search);
      quiet = true;
      dispatchEvent(new HashChangeEvent('hashchange'));
      quiet = false;
    }
    const el = go && document.getElementById(go);
    // Open each fold around the part. For a section, also open the first fold after its h2.
    for (let f = el && el.closest('details'); f; f = f.parentElement.closest('details')) f.open = true;
    const first = el && el.matches('section') && el.querySelector(':scope > h2 ~ details');
    if (first) first.open = true;
    if (el) el.scrollIntoView({ block: 'start' });
    else if (!go) scrollTo(0, 0);
  }

  function onMessage(e) {
    if (e.source !== parent || (!opaque && e.origin !== location.origin)) return;
    const d = e.data;
    if (!d || typeof d !== 'object' || d.skillsawKb !== 1) return;
    if (d.theme === '' || d.theme === 'dark' || d.theme === 'light') {
      setTheme(d.theme);
      document.dispatchEvent(new CustomEvent('skillsaw:theme', { detail: isDark() ? 'dark' : 'light' }));
    }
    if (d.mode && typeof d.mode === 'object' && typeof d.mode.attr === 'string') applyMode(d.mode.attr, d.mode.v);
    if (typeof d.go === 'string') goTo(d.go);
    if (d.share && typeof d.share === 'object' && window.SkillsawShare) window.SkillsawShare.render(d.share);
    if (d.markdown === true && mdView) {
      mdView.btn.click();
      const open = mdView.btn.getAttribute('aria-expanded') === 'true';
      tell({ type: 'md', open });
      if (open) scrollTo(0, 0);
    }
    if (typeof d.said === 'string' && mdView) mdView.say(d.said);
  }

  // A link to another page goes to the viewer, which swaps the page. A link to another site opens
  // in a new tab from the viewer: a page cannot leave the frame. A link to a part of this page also
  // goes to the viewer: the viewer adds the history entry and sends go, so Back takes one press.
  function onClick(e) {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    if (a.hasAttribute('download')) return;
    let url;
    try { url = new URL(a.getAttribute('href'), location.href); } catch (err) { return; }
    if (/^https?:$/.test(url.protocol) && url.origin !== location.origin) {
      e.preventDefault();
      tell({ type: 'open', href: url.href });
      return;
    }
    if (url.protocol !== location.protocol) return;
    if (url.pathname === location.pathname && a.classList.contains('sk-part-link')) return; // share.js
    if (url.pathname !== location.pathname && !/(\.html?|\/)$/i.test(url.pathname)) return; // a file, such as an image
    e.preventDefault();
    tell({ type: 'nav', path: decode(url.pathname), part: decode(url.hash.slice(1)) });
  }

  function embedMode() {
    addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    addEventListener('hashchange', () => {
      if (!quiet) tell({ type: 'nav', path: decode(location.pathname), part: decode(location.hash.slice(1)) });
    });
    // Ready when the fonts are in, so the viewer can show the page at once with no reflow.
    const send = () => {
      tell({ type: 'ready', path: decode(location.pathname), part: decode(location.hash.slice(1)),
        title: document.title, sections: heads().map((h) => ({ id: h.parentElement.id, text: h.textContent.trim() })) });
      spy();
    };
    const fonts = document.fonts && document.fonts.ready;
    Promise.race([fonts || Promise.resolve(), new Promise((r) => setTimeout(r, 800))]).then(() => setTimeout(send, 0));
  }

  // A table can scroll on a narrow screen, so a keyboard must reach its wrap (WCAG 2.1.1).
  const scrollRegions = () => {
    for (const w of document.querySelectorAll('.table-wrap:not([tabindex])')) w.tabIndex = 0;
  };

  // In embed mode the top bar is there but hidden: the viewer uses its Markdown view.
  const start = () => {
    const search = topBar();
    if (embed) embedMode();
    else contents(search);
    tabs();
    stepRow();
    featureBar();
    onPage();
    folds();
    tips();
    modes();
    showcase();
    scrollRegions();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
