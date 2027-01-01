// Shared controls for each artifact. In embed mode the page talks to its knowledge base viewer.
(() => {
const root = document.documentElement;
const data = window.SKILLSAW || {};
data.linkHref = (href) => {
  if (typeof href !== 'string' || !href) return;
  try {
    const p = new URL(href, document.baseURI).protocol;
    if (/^https?:$/.test(p) || (p === 'file:' && location.protocol === p)) return href.replace(/[<>"`]/g, encodeURIComponent);
  } catch {}
};
const make = (tag, cls, text, attrs) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text) el.textContent = text;
  for (const [k, v] of Object.entries(attrs || {})) {
    const value = k === 'href' ? data.linkHref(v) : v;
    if (value !== undefined) el.setAttribute(k, value);
  }
  return el;
};
const keep = (key, value) => { try { localStorage.setItem(key, value); } catch (e) { /* no storage */ } };
const kept = (key) => { try { return localStorage.getItem(key); } catch (e) { return null; } };
const decode = (text) => { try { return decodeURIComponent(text); } catch (e) { return text; } };

let mdView = null; // { btn, panel, say } of the Markdown view, for embed mode

function themePart() {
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
    const t = kept(KEY);
    if (t === 'light' || t === 'dark') root.dataset.theme = t;
  }
  // A message to the viewer. An opaque origin (a sandbox, a file) cannot name itself as the target.
  const opaque = location.origin === 'null' || location.protocol === 'file:';
  const tell = (msg) => parent.postMessage(Object.assign({ skillsawKb: 1 }, msg), opaque ? '*' : location.origin);

  function themeButton() {
    const btn = make('button', '', '', { type: 'button', class: 'theme-toggle' });
    const label = () => {
      btn.textContent = isDark() ? '☀ Light' : '☾ Dark';
      btn.setAttribute('aria-label', isDark() ? 'Switch to light mode' : 'Switch to dark mode');
    };
    btn.addEventListener('click', () => {
      const next = isDark() ? 'light' : 'dark';
      root.dataset.theme = next;
      label();
      keep(KEY, next);
      document.dispatchEvent(new CustomEvent('skillsaw:theme', { detail: next }));
    });
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', label);
    label();
    return btn;
  }

  return { isDark, setTheme, embed, opaque, tell, themeButton };
}
const { isDark, setTheme, embed, opaque, tell, themeButton } = themePart();

function markdownPart() {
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

  const textNode = (tag, text) => ({ tag, attrs: {}, children: [text] });
  const pseudo = (el, which, inPre) => {
    const text = inPre ? '' : pseudoText(el, which);
    return text ? [textNode('#' + which.slice(2), text)] : [];
  };
  // The Markdown that a kind script gives for the element.
  function ownMarkdown(el) {
    for (const o of own) {
      if (!el.matches(o.selector)) continue;
      try {
        return textNode('#md', String(o.fn(el) || ''));
      } catch (e) {
        console.error('skillsaw: the Markdown of ' + o.selector + ' failed', e);
      }
    }
    return null;
  }
  // A chart or a rendered diagram: only its label. A diagram keeps its Mermaid source elsewhere.
  function drawing(el, node) {
    const title = el.querySelector(':scope > title');
    if (!node.attrs['aria-label'] && title) node.attrs['aria-label'] = title.textContent;
    return node;
  }
  function addStyle(attrs, style) {
    if (style.display !== 'none') attrs['#display'] = style.display;
    // An inline badge with a side margin, such as the id of a requirement, has no space in the HTML.
    if (!/^inline/.test(style.display)) return;
    const left = parseFloat(style.marginLeft) > 0;
    const right = parseFloat(style.marginRight) > 0;
    if (left || right) attrs['#space'] = left && right ? 'both' : left ? 'before' : 'after';
  }

  // The texts and the elements in an element, in order.
  function partsOf(el) {
    // A fold reads "Hide …" while it is open (folds()); the text keeps its closed label.
    if (el.tagName === 'SUMMARY' && el.dataset.closed) return [el.dataset.closed];
    return [...el.childNodes].filter((c) => c.nodeType === 3 || c.nodeType === 1).map((c) => (c.nodeType === 3 ? c.data : c));
  }
  function mdTree(el, inPre) {
    const node = { tag: el.localName, attrs: {}, children: [] };
    for (const a of el.attributes) node.attrs[a.name] = a.value;
    if (node.attrs['data-md'] === 'skip') return node;
    const text = ownMarkdown(el);
    if (text) return text;
    if (el.namespaceURI !== 'http://www.w3.org/1999/xhtml') return drawing(el, node);
    addStyle(node.attrs, getComputedStyle(el));
    const pre = inPre || node.tag === 'pre';
    const after = pseudo(el, '::after', pre);
    node.children.push(...pseudo(el, '::before', pre));
    for (const c of partsOf(el)) node.children.push(typeof c === 'string' ? c : mdTree(c, pre));
    node.children.push(...after);
    return node;
  }

  function pageMarkdown(sheet) {
    return window.SkillsawMarkdown ? window.SkillsawMarkdown.toMarkdown(mdTree(sheet, false)) : '';
  }

  // The file name: the folder of an index.html, else the name of the file, else the title.
  function mdName() {
    const clean = (text) => text.replace(/\.html?$/i, '').replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
    return (clean(pathName()) || clean(document.title).toLowerCase() || 'page') + '.md';
  }
  function pathName() {
    let parts = [];
    try { parts = decodeURIComponent(location.pathname).split('/').filter(Boolean); } catch (e) {}
    const name = parts.pop() || '';
    if (/^index(\.inline)?\.html?$/i.test(name)) return parts.pop() || '';
    // A path with no HTML file, such as a published page, has no useful name: the title is used.
    return /\.html?$/i.test(name) ? name : '';
  }

  function markdownPanel() {
    const panel = make('div', 'md-panel', '', { id: 'skillsaw-markdown', 'data-md': 'skip', hidden: '' });
    panel.innerHTML =
      '<div class="md-bar"><p>The text of this page as Markdown, for an LLM. Each diagram is its Mermaid source.</p>' +
      '<span class="md-actions"><button type="button" data-act="copy">Copy</button>' +
      '<button type="button" data-act="save">Download .md</button>' +
      '<span class="md-said" role="status"></span></span></div>' +
      '<pre class="md-text" tabindex="0" aria-label="Markdown of this page"><code></code></pre>';
    return panel;
  }
  const NO_SAVE = 'This view cannot save the file. Use Copy.';
  function markdownView(sheet) {
    if (!window.SkillsawMarkdown) return null;
    const btn = make('button', '', 'Markdown', { type: 'button', class: 'md-toggle', 'aria-expanded': false, 'aria-controls': 'skillsaw-markdown' });
    const panel = markdownPanel();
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
    panel.querySelector('[data-act="copy"]').addEventListener('click', () => copy(fresh(), code, say));
    saveButton(panel.querySelector('[data-act="save"]'), btn, fresh, say);
    return { btn, panel, say };
  }
  async function copy(text, code, say) {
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
  }
  // On claude.ai a page cannot start a download: the viewer saves the file for the page with the
  // `downloads` capability, which the page has when it is published with it. In a viewer with no
  // capability, the button is hidden: Copy still works.
  function saveButton(save, btn, fresh, say) {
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
      if (embed) tell({ type: 'save', filename: mdName(), data: fresh() });
      else if (downloads) {
        downloads.save({ filename: mdName(), data: fresh() }).then(
          () => say('Saved.'),
          (e) => say(e && e.code === 'declined' ? 'Not saved.' : NO_SAVE),
        );
      } else if (viewer()) say(NO_SAVE);
      else download(fresh());
    });
  }
  function download(text) {
    const url = URL.createObjectURL(new Blob([text], { type: 'text/markdown' }));
    const a = make('a', '', '', { download: mdName() });
    a.href = url;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  return markdownView;
}
const markdownView = markdownPart();

// ---------- the frame ----------
// `tree build` writes the crumbs and the tree (script.sk-nav) into each page. With them, the
// top bar has the logo, the crumbs, a search of the tree and the theme button, and nav.toc has
// the tree with the sections of this page under it. With no tree, nav.toc lists the sections.
const navData = (() => {
  const el = document.querySelector('script.sk-nav');
  try { return el ? JSON.parse(el.textContent) : null; } catch (e) { return null; }
})();
// ---------- top bar ----------
// The logo or the wordmark: a link to the knowledge base when the page is in one.
const home = (cls, text) => (navData ? make('a', cls, text, { href: navData.kb }) : make('span', cls, text));
function logo() {
  // data.brand is built by the CLI from the livery; the logo SVG is sanitised there.
  const brand = make('template');
  brand.innerHTML = data.brand || '';
  const mark = brand.content.querySelector('.brand-mark');
  if (!mark) return [];
  const el = home('brand-logo');
  el.append(mark);
  if (navData) el.setAttribute('aria-label', (data.name || 'Knowledge base') + ': knowledge base');
  return [el];
}
// The wordmark, with the crumbs on a line under it. With no crumbs, it is centred on the mark.
function wordmark() {
  const id = make('div', 'sk-id');
  if (data.name) id.append(home('sk-wordmark', data.name));
  const crumbs = document.querySelector('nav.sk-crumbs');
  if (crumbs && crumbs.querySelector('li')) id.append(crumbs);
  else if (crumbs) crumbs.remove();
  return id.children.length ? [id] : [];
}
const searchField = () => make('input', '', '', { type: 'search', placeholder: 'Search pages', 'aria-label': 'Search pages' });
function topBar() {
  if (document.querySelector('.sk-top')) return null;
  const bar = make('header', 'sk-top');
  bar.append(...logo(), ...wordmark());
  const tools = make('div', 'sk-tools');
  const search = navData ? searchField() : null;
  if (search) tools.append(search);
  // The Markdown view of main.sheet: its button is in the top bar, its panel at the top of the sheet.
  const sheet = document.querySelector('main.sheet');
  mdView = sheet ? markdownView(sheet) : null;
  if (mdView) tools.append(mdView.btn);
  tools.append(themeButton());
  bar.append(tools);
  document.body.prepend(bar);
  if (mdView) sheet.prepend(mdView.panel);
  return search;
}

// ---------- on this page ----------
const heads = () => [...document.querySelectorAll('main.sheet section[id] > h2')];
function sectionLinks() {
  return heads().map((h) => ({ a: make('a', '', h.textContent, { href: '#' + h.parentElement.id }), h }));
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
  const nav = make('nav', 'sk-onpage', '', { 'aria-label': 'On this page', 'data-md': 'skip' });
  const read = make('p', 'sk-progress');
  const pct = make('span', 'sk-read');
  const left = make('span', 'sk-left');
  const meter = make('span', 'sk-meter');
  read.append(pct, meter, left);
  for (const { a, h } of pairs) addEmoji(a, h);
  const back = make('button', 'sk-onpage-top', '↑ Back to top', { type: 'button' });
  back.addEventListener('click', () => scrollTo({ top: 0 }));
  nav.append(make('p', 'sk-onpage-title', 'On this page'), read, ...pairs.map((p) => p.a), back);
  shell.append(nav);
  railSpy(pairs);
  readProgress(pairs, { pct, left, meter });
}
// The link of a section has the emoji of its heading.
function addEmoji(a, h) {
  const tile = getComputedStyle(h, '::before').content;
  const emoji = tile && tile !== 'none' && tile !== 'normal' ? tile.replace(/^"|"$/g, '') : '';
  if (emoji) a.prepend(make('span', 'sk-onpage-emoji', emoji));
}

// How much of the page the reader read: a bar under the top bar, the percent and the minutes left.
// A closed fold has no innerText, so its words count only when the reader opens it.
function readProgress(pairs, el) {
  const bar = make('span', 'sk-readbar', '', { 'aria-hidden': true });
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

function rowPart() {
  const STEP_WORD = { done: 'done', current: 'the next step', todo: 'not started', skipped: 'not necessary' };
  function stepItem(s) {
    const li = make('li', '', '', { 'data-state': s.state });
    if (s.state === 'current') li.setAttribute('aria-current', 'step');
    const name = s.href ? make('a', 'sk-step', s.title, { href: s.href }) : make('span', 'sk-step', s.title);
    // The state is also in words, so the colour is not the only sign.
    name.title = s.title + ': ' + STEP_WORD[s.state] + (s.note ? '. ' + s.note : '');
    li.append(name, make('span', 'sk-step-state', STEP_WORD[s.state]));
    return li;
  }
  function nextText(next) {
    if (!next) return 'Each step is done.';
    return 'Next: ' + next.title + (next.note ? ' (' + next.note + ')' : '') + '. Run /skillsaw:next on this page.';
  }
  // The steps of an idea or a bug report, and the step to do next (src/tree/steps.ts finds the states).
  function stepRow(top) {
    if (!navData.steps) return;
    const row = make('nav', 'sk-steps', '', { 'aria-label': 'The steps of this work', 'data-md': 'skip' });
    const list = make('ol');
    list.append(...navData.steps.map(stepItem));
    row.append(list, make('p', 'sk-steps-next', nextText(navData.steps.find((s) => s.id === navData.next))));
    top.append(row);
  }

  const emojiOf = (d) => KIND_EMOJI[d.label] || '\u{1F4C4}';
  // The chip names the kind; the title of the document is its tooltip.
  function chip(d) {
    const a = make('a', '', '', { href: d.href, title: d.title });
    a.append(make('span', 'sk-kind', emojiOf(d), { role: 'img', 'aria-label': d.label }), make('span', 'sk-feature-kind', d.label));
    if (d.status) {
      const s = make('span', '', '', { 'data-status': d.state || '' });
      s.append(make('span', 'tag', d.status));
      a.append(s);
    }
    if (d.key === navData.here) a.setAttribute('aria-current', 'page');
    return a;
  }
  const isHere = (p) => p.docs.some((d) => d.key === navData.here);
  // The documents of the feature of this page, as a row of chips that a reader can collapse.
  function featureBar(top) {
    const project = (navData.groups || []).flatMap((g) => g.projects).filter(isHere).at(-1);
    if (!project || project.docs.length < 2) return;
    const key = 'skillsaw-feature-bar';
    const bar = make('nav', 'sk-feature', '', { 'aria-label': 'The documents of this feature', 'data-md': 'skip' });
    const list = make('div', 'sk-feature-list', '', { id: 'sk-feature-list' });
    list.append(...project.docs.map(chip));
    const toggle = make('button', 'sk-feature-toggle', '', { type: 'button', 'aria-controls': list.id });
    const set = (collapsed) => {
      bar.dataset.collapsed = String(collapsed);
      toggle.setAttribute('aria-expanded', String(!collapsed));
      toggle.textContent = collapsed ? '\u{1F4DA} ' + project.docs.length + ' documents' : 'Hide';
    };
    toggle.addEventListener('click', () => {
      const collapsed = bar.dataset.collapsed !== 'true';
      set(collapsed);
      keep(key, collapsed ? '1' : '0');
    });
    bar.append(list, toggle);
    top.append(bar);
    set(kept(key) === '1');
  }
  function headerRows() {
    const top = document.querySelector('main.sheet > header');
    if (!top || !navData) return;
    stepRow(top);
    featureBar(top);
  }

  return { emojiOf, isHere, headerRows };
}
const { emojiOf, isHere, headerRows } = rowPart();

// ---------- folds ----------
// Airy (default) or Compact. Compact opens the folds; back to Airy closes only the folds that it opened.
// Each fold has one control. "Show …" reads "Hide …" while the fold is open ("Show more" reads
// "Show less"), and a row (an article with an h3 and a fold) also opens from its title. The
// listeners are on the document, so a fold that a kind script adds later works the same way.
const openLabel = (shut) => (shut === 'Show more' ? 'Show less' : shut.replace(/^Show\b/, 'Hide'));
function folds() {
  const label = (d) => {
    const s = d.querySelector(':scope > summary');
    if (!s || s.children.length) return;
    if (!s.dataset.closed) s.dataset.closed = s.textContent;
    s.textContent = d.open ? openLabel(s.dataset.closed) : s.dataset.closed;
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

// ---------- hover card ----------
// An element with data-tip="<id>" shows a copy of the hidden element with that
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
      card = make('div', 'sk-tip', '', { id: 'sk-tip', role: 'tooltip' });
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

function modePart() {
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
  const hasMode = (m, v) => m.opts.some((o) => o[0] === v);
  const storedMode = (m) => {
    const v = kept(m.key);
    return hasMode(m, v) ? v : m.def || m.opts[0][0];
  };
  function applyMode(attr, v) {
    const m = modeOf(attr);
    if (!m || !hasMode(m, v)) return;
    root.dataset[attr] = v;
    for (const b of document.querySelectorAll('.sk-modes [data-attr="' + attr + '"] button')) b.setAttribute('aria-pressed', String(b.dataset.v === v));
    // A page with data-folds="keep" (a report) keeps each optional part closed in Compact too.
    if (attr === 'density') document.querySelectorAll('main.sheet:not([data-folds="keep"]) details.more').forEach(v === 'compact' ? openFold : closeFold);
  }
  function openFold(f) {
    if (!f.open) { f.open = true; f.dataset.skOpened = '1'; }
  }
  function closeFold(f) {
    if (f.dataset.skOpened) { f.open = false; delete f.dataset.skOpened; }
  }
  function modeButton(m, [v, label, icon]) {
    const b = make('button', '', '', { type: 'button', 'data-v': v, title: label, 'aria-label': label });
    b.innerHTML = icon;
    b.addEventListener('click', () => {
      applyMode(m.attr, v);
      keep(m.key, v);
      // The viewer of the knowledge base passes the choice to the page in its frame.
      document.dispatchEvent(new CustomEvent('skillsaw:mode', { detail: { attr: m.attr, v } }));
    });
    return b;
  }
  function modes() {
    for (const m of MODES) applyMode(m.attr, storedMode(m));
    const tools = !embed && document.querySelector('body > .sk-top .sk-tools');
    if (!tools) return;
    const group = make('div', 'sk-modes', '', { role: 'toolbar', 'aria-label': 'Page layout' });
    for (const m of MODES) {
      const seg = make('div', 'sk-mode', '', { role: 'group', 'aria-label': m.label, 'data-attr': m.attr });
      seg.append(...m.opts.map((o) => modeButton(m, o)));
      group.append(seg);
    }
    tools.prepend(group);
    for (const m of MODES) applyMode(m.attr, root.dataset[m.attr]);
  }

  return { applyMode, modes };
}
const { applyMode, modes } = modePart();

// ---------- pictures ----------
// A screen picture (img.shot) opens large in a dialog. Escape closes it; the focus goes back.
function showcase() {
  const shots = document.querySelectorAll('main.sheet img.shot');
  if (!shots.length || typeof HTMLDialogElement === 'undefined') return;
  const dlg = make('dialog', 'sk-showcase', '', { 'data-md': 'skip' });
  const big = make('img');
  const say = make('p');
  const close = make('button', '', 'Close', { type: 'button' });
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

function treePart() {
  // One page of a plan. The kind is an emoji before the title; its name stays for a screen reader.
  function docItem(d) {
    const li = make('li', 'sk-doc', '', { 'data-text': (d.label + ' ' + d.title).toLowerCase() });
    const a = make('a', '', '', { href: d.href });
    a.append(make('span', 'sk-kind', emojiOf(d), { 'aria-label': d.label, role: 'img' }), document.createTextNode(d.title));
    if (d.key === navData.here) a.setAttribute('aria-current', 'page');
    li.append(a);
    return li;
  }
  // Two subheads: the plans, then the walkthroughs and the Q/A steps. No section outline.
  const isWalk = (d) => ['Walkthrough', 'Q/A steps'].includes(d.label);
  const listPart = (name, docs) => (docs.length ? [make('li', 'sk-subhead', name), ...docs.map(docItem)] : []);
  function planItem(p, folds) {
    const li = make('li', 'sk-project', '', { 'data-text': p.title.toLowerCase() });
    const a = make('a', 'sk-project-link', p.title, { href: p.href });
    const docs = make('ul');
    docs.append(...listPart('Plans', p.docs.filter((d) => !isWalk(d))), ...listPart('Walkthroughs', p.docs.filter(isWalk)));
    docs.id = 'sk-plan-' + (folds.length + 1);
    const twist = make('button', 'sk-twist', '', { type: 'button', 'aria-controls': docs.id, 'aria-label': 'Pages of ' + p.title });
    const set = (open) => {
      docs.hidden = !open;
      twist.setAttribute('aria-expanded', String(open));
    };
    set(isHere(p));
    twist.addEventListener('click', () => set(twist.getAttribute('aria-expanded') !== 'true'));
    folds.push({ twist, docs });
    li.append(twist, a, docs);
    return li;
  }
  function groupItem(g, folds) {
    const li = make('li', 'sk-group');
    const projects = make('ul');
    projects.append(...g.projects.map((p) => planItem(p, folds)));
    li.append(make('div', 'sk-group-title', g.title), projects);
    return li;
  }
  function moreItem(onKb) {
    const li = make('li', 'sk-group');
    const add = (text, hash) => li.append(make('a', 'sk-project-link', text, { href: (onKb ? '' : navData.kb) + hash }));
    add("What's new", '#whats-new');
    if (navData.techTree) add('Tech tree', '#tech-tree');
    return li;
  }
  function tree(nav, search) {
    const onKb = navData.here === 'tree';
    const list = make('ul', 'sk-tree');
    // Each plan folds. Only the plan of the page is open, so the page is near the top of a long
    // tree. A search shows the matches of a closed plan; an empty search closes the plan again.
    const folds = [];
    list.append(...navData.groups.map((g) => groupItem(g, folds)), moreItem(onKb));
    nav.append(list);
    railSpy(onKb ? [] : sectionLinks());
    // The rail scrolls, not the page: show the page when its row is under the fold of the rail.
    const here = nav.querySelector('a[aria-current="page"]');
    const below = here ? here.getBoundingClientRect().bottom - nav.getBoundingClientRect().bottom : 0;
    if (below > 0) nav.scrollTop += below + nav.clientHeight / 3;
    if (search) search.addEventListener('input', () => filterTree(nav, folds, search.value.trim().toLowerCase()));
  }
  function filterTree(nav, folds, t) {
    for (const f of folds) f.docs.hidden = !t && f.twist.getAttribute('aria-expanded') !== 'true';
    for (const p of nav.querySelectorAll('li.sk-project')) filterPlan(p, t);
    for (const g of nav.querySelectorAll('li.sk-group')) {
      const ps = [...g.querySelectorAll('li.sk-project')];
      if (ps.length) g.hidden = ps.every((p) => p.hidden);
    }
  }
  function filterPlan(p, t) {
    const isMatch = (el) => !t || el.dataset.text.includes(t);
    const docs = [...p.querySelectorAll('li.sk-doc')];
    const all = isMatch(p);
    for (const d of docs) d.hidden = !all && !isMatch(d);
    p.hidden = !all && docs.every((d) => d.hidden);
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

  return contents;
}
const contents = treePart();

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

function embedPart() {
  // The page in a frame of the viewer. Each message has skillsawKb: 1. To the viewer: ready, nav, at, open, md and save. From the
  // viewer: theme, go, share, markdown and said. A message counts only when it comes from the
  // parent window, and from the origin of the page when that origin is not opaque.
  let silent = false; // true while the page changes its hash for the viewer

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
      silent = true;
      dispatchEvent(new HashChangeEvent('hashchange'));
      silent = false;
    }
    const el = go && document.getElementById(go);
    if (el) {
      openAround(el);
      el.scrollIntoView({ block: 'start' });
    } else if (!go) scrollTo(0, 0);
  }
  // Opens each fold around the part. For a section, also opens the first fold after its h2.
  function openAround(el) {
    for (let f = el.closest('details'); f; f = f.parentElement.closest('details')) f.open = true;
    const first = el.matches('section') && el.querySelector(':scope > h2 ~ details');
    if (first) first.open = true;
  }

  const isObject = (v) => v && typeof v === 'object';
  function onMessage(e) {
    if (e.source !== parent || (!opaque && e.origin !== location.origin)) return;
    const d = e.data;
    if (!isObject(d) || d.skillsawKb !== 1) return;
    fromViewer(d);
    if (mdView) toMarkdownView(d);
  }
  function fromViewer(d) {
    if (['', 'dark', 'light'].includes(d.theme)) newTheme(d.theme);
    if (isObject(d.mode) && typeof d.mode.attr === 'string') applyMode(d.mode.attr, d.mode.v);
    if (typeof d.go === 'string') goTo(d.go);
    if (isObject(d.share) && window.SkillsawShare) window.SkillsawShare.render(d.share);
  }
  function newTheme(theme) {
    setTheme(theme);
    document.dispatchEvent(new CustomEvent('skillsaw:theme', { detail: isDark() ? 'dark' : 'light' }));
  }
  function toMarkdownView(d) {
    if (d.markdown === true) {
      mdView.btn.click();
      const open = mdView.btn.getAttribute('aria-expanded') === 'true';
      tell({ type: 'md', open });
      if (open) scrollTo(0, 0);
    }
    if (typeof d.said === 'string') mdView.say(d.said);
  }

  // A link to another page goes to the viewer, which swaps the page. A link to another site opens
  // in a new tab from the viewer: a page cannot leave the frame. A link to a part of this page also
  // goes to the viewer: the viewer adds the history entry and sends go, so Back takes one press.
  function onClick(e) {
    const a = e.target.closest && e.target.closest('a[href]');
    if (!a || !isPlainClick(e) || a.hasAttribute('download')) return;
    const msg = linkMessage(a);
    if (!msg) return;
    e.preventDefault();
    tell(msg);
  }
  const isPlainClick = (e) => !(e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey);
  // Null: the browser follows the link.
  function linkMessage(a) {
    let url;
    try { url = new URL(a.getAttribute('href'), location.href); } catch (err) { return null; }
    if (/^https?:$/.test(url.protocol) && url.origin !== location.origin) return { type: 'open', href: url.href };
    const samePage = url.pathname === location.pathname;
    // share.js has the link of a part. A file, such as an image, opens in the frame.
    const isLeft = samePage ? a.classList.contains('sk-part-link') : !/(\.html?|\/)$/i.test(url.pathname);
    if (url.protocol !== location.protocol || isLeft) return null;
    return { type: 'nav', path: decode(url.pathname), part: decode(url.hash.slice(1)) };
  }

  function embedMode() {
    addEventListener('message', onMessage);
    document.addEventListener('click', onClick, true);
    addEventListener('hashchange', () => {
      if (!silent) tell({ type: 'nav', path: decode(location.pathname), part: decode(location.hash.slice(1)) });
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

  return embedMode;
}
const embedMode = embedPart();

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
  headerRows();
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
