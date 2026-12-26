// Q/A steps: the result buttons, the note fields, the tester, the Loom video, the progress line and
// the JSON export. The results stay in this browser (localStorage), so each read and write can fail.
(function () {
  'use strict';
  const KEY = 'skillsaw-qa-steps:' + location.pathname;
  const LOOM = /^https:\/\/(?:www\.)?loom\.com\/share\/([A-Za-z0-9]+)\/?(?:[?#].*)?$/;
  const $ = (s) => document.querySelector(s);
  const checks = [...document.querySelectorAll('main.sheet article.check[id]')];
  const ready = checks.filter((c) => c.dataset.ready !== 'no');
  const state = Object.assign({ tester: '', loom: '', results: {} }, saved());
  if (!state.results || typeof state.results !== 'object') state.results = {};
  function saved() {
    try {
      const old = JSON.parse(localStorage.getItem(KEY) || 'null');
      return old && typeof old === 'object' ? old : {};
    } catch (e) { return {}; /* no storage: the page works, and keeps nothing */ }
  }
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* see above */ } };
  const entry = (id) => (state.results[id] = state.results[id] || {});

  // The tester's link wins; else the page shows the video that the page links (a.loom).
  function loomText() {
    const page = document.querySelector('main.sheet a.loom');
    return (state.loom || (page ? page.getAttribute('href') : '') || '').trim();
  }

  function player(id) {
    const f = document.createElement('iframe');
    f.src = 'https://www.loom.com/embed/' + id;
    f.title = 'The Loom video of the test';
    f.allowFullscreen = true;
    f.loading = 'lazy';
    return f;
  }

  function shareLink(id) {
    const a = document.createElement('a');
    a.href = a.textContent = 'https://www.loom.com/share/' + id; a.rel = 'noopener'; a.target = '_blank';
    return a;
  }

  function loom() {
    const box = $('#qa-loom-player'), link = $('#qa-loom-link'), bad = $('#qa-loom-error');
    if (!box || !link || !bad) return;
    const text = loomText(), m = LOOM.exec(text);
    box.textContent = ''; link.textContent = '';
    box.hidden = link.hidden = !m;
    bad.hidden = !text || !!m;
    if (!m) return;
    box.append(player(m[1]));
    link.append('Link: ', shareLink(m[1]));
  }

  function progress() {
    const n = { pass: 0, fail: 0, blocked: 0 };
    for (const c of ready) { const r = (state.results[c.id] || {}).result; if (r in n) n[r]++; }
    const done = n.pass + n.fail + n.blocked, wait = checks.length - ready.length;
    const html = '<b>' + done + ' of ' + ready.length + '</b> ready checks have a result: ✅ ' + n.pass +
      ', ❌ ' + n.fail + ', ⏸️ ' + n.blocked + '.' + (wait ? ' ⏳ ' + wait + ' checks are not ready yet.' : '');
    for (const p of document.querySelectorAll('.qa-progress')) p.innerHTML = html;
  }

  function exportCheck(c) {
    const r = state.results[c.id] || {}, open = c.dataset.ready !== 'no';
    return { id: c.id, title: c.querySelector('.qa-title').textContent.trim(),
      covers: (c.dataset.covers || '').split(' ').filter(Boolean),
      ready: open, result: open ? r.result || null : null, note: open ? r.note || '' : '' };
  }

  function exportJson() {
    const video = (state.loom || '').trim();
    const out = {
      page: document.title, tester: state.tester, loom: LOOM.test(video) ? video : '',
      checks: checks.map(exportCheck),
    };
    const ta = $('#qa-json');
    ta.value = JSON.stringify(out, null, 2);
    ta.hidden = false; ta.focus(); ta.select();
  }

  function bindField(sel, key) {
    const el = $(sel);
    if (!el) return;
    el.value = state[key] || '';
    el.addEventListener('input', () => { state[key] = el.value; save(); if (key === 'loom') loom(); });
  }
  function bindNote(c) {
    const note = c.querySelector('.qa-note');
    if (!note) return;
    note.value = (state.results[c.id] || {}).note || '';
    note.addEventListener('input', () => { entry(c.id).note = note.value; save(); });
  }
  function bind(c) {
    const buttons = [...c.querySelectorAll('.result button[data-result]')];
    const show = () => { for (const b of buttons) b.setAttribute('aria-pressed', String(b.dataset.result === (state.results[c.id] || {}).result)); };
    for (const b of buttons) b.addEventListener('click', () => {
      const e = entry(c.id);
      e.result = e.result === b.dataset.result ? undefined : b.dataset.result; // a second press clears it
      save(); show(); progress();
    });
    bindNote(c);
    show();
  }
  bindField('#qa-tester', 'tester');
  bindField('#qa-loom', 'loom');
  ready.forEach(bind);
  const exp = $('#qa-export');
  if (exp) exp.addEventListener('click', exportJson);
  loom(); progress();
})();
