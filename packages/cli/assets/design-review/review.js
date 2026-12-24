// skillsaw design review page. `skillsaw review build` inlines this file after core.js.
// The page works with no runtime (file://, another agent): the answers stay in this browser, and
// the reviewer downloads a response file. On claude.ai, with the `db`, `user` and `downloads`
// capabilities, each signed-in reviewer writes one document, `responses/<user id>`.
// The db rules of the publish (SKILL.md gives them):
//   ""                 read view,  write admin   meta/state and results/all: only the owner writes
//   "responses"        read admin, write owner   the owner page counts the progress of each row
//   "responses/{self}" read interact, write interact   each reviewer reads and writes only their row
// `data/users/<id>/` is not used: there, the owner cannot read a row, so the owner gets no
// progress and the close cannot copy the answers. The rule is a read rule, not encryption: the
// owner and the editors can read the raw rows. The page shows them only the progress until close.
// Values from other viewers (names, notes) go into the page as text, never as markup, and each
// row goes through ReviewCore.cleanRecord, so one bad row cannot break the page for all.
// A mock-up or a URL runs in a frame with no `allow-same-origin`: on claude.ai, `stages/*` has the
// origin of the page, so without the sandbox a mock-up could call `parent.claude` as the viewer.
(() => {
  const C = window.ReviewCore;
  const DATA = JSON.parse(document.getElementById('review-data').textContent);
  const R = DATA.review;
  const ROUND = DATA.round;
  const STEPS = R.steps.filter((s) => DATA.active.includes(s.id));
  const KEY = 'skillsaw-review:' + DATA.id;
  const ROLE_TEXT = { engineer: 'Engineer', design: 'Design', product: 'Product', other: 'Other' };
  // The same words as PRIVACY in src/design-review/report.ts.
  const PRIVACY = {
    claude: 'Other reviewers do not see your answers until the review closes. The owner and the editors of this page can read them.',
    folder: 'Response files are in the repo: anyone with access to the repo can read them.',
  };
  const app = document.getElementById('app');
  const rail = document.getElementById('rail');
  // The Markdown view of the page (base.js): the screen shows one step, so the text of #app comes
  // from the data, with the results that the page can show (allRecords: the closed rounds only).
  if (window.SKILLSAW && window.SKILLSAW.markdownFor) {
    window.SKILLSAW.markdownFor('#app', () => {
      const records = allRecords();
      const names = new Map(records.map((r) => [r.reviewer, displayName(r)]));
      return C.reviewMarkdown(R, records, (id) => names.get(id) || C.shownName(id));
    });
  }

  const S = {
    status: R.status, me: null, answers: {}, otherRounds: {}, at: -1, variant: {},
    db: null, user: null, downloads: null, owner: false, rows: null, names: {},
    results: null, save: 'local', pick: '',
    loaded: false, // the page has the reviewer's own row
  };

  // ---------- small helpers ----------
  function h(tag, attrs, ...kids) {
    const el = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (v === null || v === undefined || v === false) continue;
      if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
      else if (k === 'class') el.className = v;
      else el.setAttribute(k, v === true ? '' : String(v));
    }
    for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid instanceof Node ? kid : String(kid));
    return el;
  }
  const store = {
    get(k) { try { return JSON.parse(localStorage.getItem(k) || 'null'); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* private window: the page still works */ } },
  };
  const now = () => new Date().toISOString();
  const who = () => (S.me && S.me.id) || 'name:' + ((S.me && S.me.name) || '');
  const answersKey = () => KEY + ':r' + ROUND + ':' + who();
  const record = (reviewer, role, answers, round, updated) => ({ reviewer, role, round, answers, updated });
  const myRecord = () => record(who(), (S.me && S.me.role) || '', S.answers, ROUND, now());
  const stepById = (id) => R.steps.find((s) => s.id === id);
  const problem = (step) => C.answerProblem(R, step, S.answers[step.id]);
  const answeredCount = () => STEPS.filter((s) => !problem(s)).length;
  const closed = () => S.status === 'closed' || S.status === 'applied';

  // ---------- identity ----------
  function loadIdentity() {
    const typed = store.get(KEY + ':me');
    if (typed && typed.name) S.me = { id: null, name: typed.name, role: typed.role || '' };
    if (S.me) S.answers = store.get(answersKey()) || {};
  }
  function setIdentity(name, role) {
    if (S.me && S.me.id) {
      S.me.role = role;
      store.set(KEY + ':role:' + S.me.id, role);
    } else {
      S.me = { id: null, name, role };
      store.set(KEY + ':me', { name, role });
      S.answers = store.get(answersKey()) || {};
    }
  }
  // A signed-in reviewer whose name the runtime does not give (file://, another agent) gets a number.
  const anon = {};
  function displayName(rec) {
    if (S.names[rec.reviewer]) return S.names[rec.reviewer];
    if (rec.signedIn !== true || /^Reviewer \d+$/.test(rec.reviewer)) return C.shownName(rec.reviewer);
    anon[rec.reviewer] = anon[rec.reviewer] || Object.keys(anon).length + 1;
    return 'Signed-in reviewer ' + anon[rec.reviewer];
  }

  // ---------- saving ----------
  let writing = false;
  let dirty = false;
  async function flush() {
    // A write replaces the full row, so the page must have the row first: it has the other rounds.
    if (!S.db || !S.me || !S.me.id || !S.loaded) return;
    if (writing) { dirty = true; return; }
    writing = true;
    try {
      do {
        dirty = false;
        const rounds = Object.assign({}, S.otherRounds, { [ROUND]: { answers: S.answers, updated: now() } });
        await S.db.doc('responses/' + S.me.id).set({ reviewer: S.me.id, role: S.me.role, rounds });
        S.save = 'db';
      } while (dirty);
    } catch (e) {
      S.save = 'failed';
    } finally {
      writing = false;
      drawSave();
    }
  }
  function answer(id, patch) {
    if (closed()) return; // the owner closed the review: results/all is the record now
    const old = S.answers[id] || { value: '', note: '' };
    S.answers[id] = Object.assign({}, old, patch, { time: now() });
    store.set(answersKey(), S.answers);
    flush();
  }
  const SAVE_TEXT = {
    local: 'Saved in this browser only. Download your answers at the end.',
    db: 'Saved on claude.ai for the owner.',
    failed: 'Not saved on claude.ai. Your answers stay in this browser: download them at the end.',
  };
  function drawSave() {
    const el = document.getElementById('save');
    if (el) el.textContent = SAVE_TEXT[S.save];
  }

  // ---------- the rail ----------
  function dotClass(step) {
    if (!S.answers[step.id]) return '';
    return problem(step) ? 'part' : 'done';
  }
  function drawRail() {
    rail.replaceChildren();
    rail.append(h('button', { type: 'button', class: 'dr-rail-title', onclick: () => go(-1) }, R.title));
    rail.append(h('p', { class: 'dr-count' }, closed() ? `Closed · round ${ROUND}` : `${answeredCount()} of ${STEPS.length} answered · round ${ROUND}`));
    let section = '';
    STEPS.forEach((step, i) => {
      if (step.section !== section) { section = step.section; rail.append(h('div', { class: 'overline' }, section)); }
      rail.append(h('button', { type: 'button', class: 'dr-rail-step', 'aria-current': i === S.at ? 'step' : null, onclick: () => go(i) },
        h('i', { class: 'dr-dot ' + dotClass(step), 'aria-hidden': 'true' }), h('span', {}, step.title)));
    });
    rail.append(h('button', { type: 'button', class: 'dr-rail-step dr-rail-sum', 'aria-current': S.at === STEPS.length ? 'step' : null, onclick: () => go(STEPS.length) },
      closed() ? 'Results' : 'Your answers'));
  }

  // ---------- the stage ----------
  function themeOf() {
    const t = document.documentElement.dataset.theme;
    return t || (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  }
  function tellTheme() {
    app.querySelectorAll('iframe').forEach((f) => { try { f.contentWindow.postMessage({ skillsawTheme: themeOf() }, '*'); } catch (e) { /* a cross-origin frame */ } });
  }
  document.addEventListener('skillsaw:theme', tellTheme);

  // A link that is not https, http to localhost or relative shows as text.
  const link = (href, attrs, ...kids) => C.linkOk(href) ? h('a', Object.assign({ href, target: '_blank', rel: 'noopener noreferrer' }, attrs), ...kids) : h('span', attrs, ...kids);
  // No allow-same-origin: the frame gets an opaque origin, so it cannot reach the page or its runtime.
  // A live app that needs its own cookies does not run in the frame: the link opens it in a new tab.
  const SANDBOX = { mockup: 'allow-scripts', url: 'allow-scripts allow-forms' };
  let fitter = null;
  function frameStage(stage) {
    const width = stage.width || (stage.kind === 'url' ? 1280 : 1200);
    const frame = h('iframe', { src: stage.src, title: 'The design of this variant', width, height: 760, sandbox: SANDBOX[stage.kind] });
    frame.addEventListener('load', tellTheme);
    const scale = h('div', { class: 'dr-scale', style: `width:${width}px` }, frame);
    const box = h('div', { class: 'dr-stage dr-frame' }, scale);
    box.link = link(stage.src, { class: 'dr-open' }, stage.kind === 'url' ? 'Open this app in a new tab ↗' : 'Open this design at full size ↗');
    const fit = () => {
      const s = Math.min(1, box.clientWidth / width);
      scale.style.transform = `scale(${s})`;
      box.style.height = Math.ceil(frame.height * s) + 'px';
    };
    box.fit = fit;
    box.frame = frame;
    if (fitter) fitter.disconnect();
    if ('ResizeObserver' in window) { fitter = new ResizeObserver(fit); fitter.observe(box); }
    return box;
  }
  window.addEventListener('message', (e) => {
    const height = e.data && e.data.skillsawHeight;
    const box = app.querySelector('.dr-frame');
    if (!height || !box || e.source !== box.frame.contentWindow) return;
    box.frame.height = Math.min(4000, Math.max(200, height));
    box.fit();
  });
  function stageOf(stage) {
    if (!stage) return h('div', { class: 'dr-stage dr-empty' }, 'This variant has no picture.');
    if ((stage.kind === 'mockup' || stage.kind === 'url') && !C.linkOk(stage.src)) return h('div', { class: 'dr-stage dr-empty' }, 'This link is not safe to open: ', String(stage.src));
    if (stage.kind === 'mockup' || stage.kind === 'url') return frameStage(stage);
    if (stage.kind === 'image') return h('div', { class: 'dr-stage dr-image' }, h('img', { src: stage.src, alt: stage.alt || 'The design of this variant' }));
    if (stage.kind === 'text') return h('div', { class: 'dr-stage dr-text' }, (stage.text || '').split(/\n\s*\n/).map((p) => h('p', {}, p)));
    // shortcut: Mermaid shows as its source; render it when a later version ships Mermaid with the page.
    const label = stage.kind === 'mermaid' ? h('p', { class: 'dr-small' }, 'Mermaid source') : null;
    return h('div', { class: 'dr-stage dr-code' }, label, h('pre', {}, h('code', {}, stage.text || '')));
  }
  const FLIP_KEY = { now: 'N', proposed: 'P', A: 'A', B: 'B', C: 'C', D: 'D' };
  const VARIANT_TEXT = { now: 'Now', proposed: 'Proposed', proposal: 'Proposal' };
  function variantBar(step) {
    if (step.variants.length < 2) return null;
    const at = S.variant[step.id] || 0;
    return h('div', { class: 'dr-seg', role: 'group', 'aria-label': 'Variant' }, step.variants.map((v, i) =>
      h('button', { type: 'button', 'aria-pressed': String(i === at), onclick: () => flip(step, i) },
        (VARIANT_TEXT[v.key] || v.key) + (v.label && !VARIANT_TEXT[v.key] ? ': ' + v.label : ''), ' ', h('kbd', {}, FLIP_KEY[v.key] || ''))));
  }
  function flip(step, i) {
    S.variant[step.id] = i;
    const old = app.querySelector('.dr-variant');
    if (old) old.replaceWith(variantView(step));
    app.querySelectorAll('.dr-seg button').forEach((b, j) => b.setAttribute('aria-pressed', String(j === i)));
    const box = app.querySelector('.dr-frame');
    if (box) box.fit();
  }
  function variantView(step) {
    const v = step.variants[S.variant[step.id] || 0];
    if (!v) return h('div', { class: 'dr-variant' });
    const flag = h('div', { class: 'dr-flag-variant ' + v.key }, (VARIANT_TEXT[v.key] || 'Option ' + v.key) + (v.label && v.label !== VARIANT_TEXT[v.key] ? ': ' + v.label : ''));
    const stage = stageOf(v.stage);
    const view = h('div', { class: 'dr-variant' }, flag, stage, stage.link || null);
    requestAnimationFrame(() => { const box = view.querySelector('.dr-frame'); if (box) box.fit(); });
    return view;
  }

  // ---------- the answer ----------
  function choiceButtons(step) {
    const a = S.answers[step.id] || {};
    const choices = C.choicesFor(R, step);
    const low = step.type === 'scale' && step.scale ? h('span', { class: 'dr-small' }, '1 = ' + step.scale.low + ' · 5 = ' + step.scale.high) : null;
    return h('div', { class: 'dr-choices' }, low, choices.map((c, i) =>
      h('button', { type: 'button', 'aria-pressed': String(String(a.value) === c.id), class: c.note ? 'needs-note' : '', onclick: () => choose(step, c.id) },
        c.label, ' ', h('kbd', {}, i < 9 ? String(i + 1) : ''))));
  }
  function choose(step, id) {
    const note = document.getElementById('note');
    answer(step.id, { value: step.type === 'scale' ? Number(id) : id, note: note ? note.value : '' });
    draw();
  }
  function rankList(step) {
    const a = S.answers[step.id];
    const order = a && Array.isArray(a.value) ? a.value.slice() : (step.choices || []).slice();
    const move = (i, d) => { const j = i + d; if (j < 0 || j >= order.length) return; [order[i], order[j]] = [order[j], order[i]]; answer(step.id, { value: order }); draw(); };
    return h('div', {},
      h('ol', { class: 'dr-rank' }, order.map((c, i) => h('li', {}, h('span', {}, c),
        h('button', { type: 'button', 'aria-label': 'Move ' + c + ' up', disabled: i === 0, onclick: () => move(i, -1) }, '↑'),
        h('button', { type: 'button', 'aria-label': 'Move ' + c + ' down', disabled: i === order.length - 1, onclick: () => move(i, 1) }, '↓')))),
      a ? null : h('button', { type: 'button', class: 'dr-go', onclick: () => { answer(step.id, { value: order }); draw(); } }, 'Use this order'));
  }
  function noteField(step) {
    const a = S.answers[step.id] || {};
    const isText = step.type === 'text';
    const msg = problem(step);
    const needed = /note is necessary/.test(msg);
    const area = h('textarea', { id: 'note', rows: isText ? 5 : 3, placeholder: isText ? 'Your answer' : needed ? 'Necessary: what must change, and why?' : 'Optional' });
    // The saved text is the default value, so keepNote knows a text that is not saved.
    area.defaultValue = isText ? (a.value || '') : (a.note || '');
    area.addEventListener('change', () => answer(step.id, isText ? { value: area.value } : { note: area.value }));
    const label = isText ? 'Your answer' : needed ? 'Note (necessary)' : 'Note (optional)';
    return h('div', { class: 'dr-note' + (needed ? ' needed' : '') }, h('label', { for: 'note' }, label), area,
      needed ? h('p', { class: 'dr-warn', role: 'status' }, 'Write a note: ' + msg.replace(/^a note is necessary for/, 'it is necessary for') + '.') : null);
  }
  function answerArea(step) {
    if (step.type === 'rank') return h('div', { class: 'dr-answer' }, rankList(step), noteField(step));
    if (step.type === 'text') return h('div', { class: 'dr-answer' }, noteField(step));
    return h('div', { class: 'dr-answer' }, choiceButtons(step), noteField(step));
  }

  // ---------- the views ----------
  function evidenceList(step) {
    const ev = step.evidence || [];
    if (!ev.length) return null;
    return h('ul', { class: 'dr-evidence' }, ev.map((e) => h('li', {},
      e.href ? link(e.href, {}, h('code', {}, e.ref)) : [h('code', {}, e.ref), e.path ? h('span', { class: 'dr-small' }, ' ' + e.path) : null])));
  }
  function stepView(i) {
    const step = STEPS[i];
    const help = step.variants.length > 1 ? 'Press the letter keys or the buttons to flip the variants. Press a number key to answer.' : 'Press a number key or a button to answer.';
    return h('article', { class: 'dr-step' },
      h('div', { class: 'dr-crumbs' }, h('button', { type: 'button', class: 'dr-menu', onclick: toggleMenu, 'aria-label': 'Show the steps' }, '☰ Steps'),
        `Step ${i + 1} of ${STEPS.length} · ${step.section}`),
      h('h2', { class: 'dr-title' }, step.title),
      h('p', { class: 'dr-prompt' }, step.prompt),
      h('p', { class: 'dr-small' }, help),
      variantBar(step),
      variantView(step),
      step.reason ? h('div', { class: 'dr-why' }, h('strong', {}, 'Why: '), step.reason, evidenceList(step)) : null,
      answerArea(step),
      h('div', { class: 'dr-nav' },
        h('button', { type: 'button', onclick: () => go(i - 1) }, '← Back'),
        h('span', { id: 'save', class: 'dr-small' }, SAVE_TEXT[S.save]),
        h('button', { type: 'button', class: 'dr-go', onclick: () => go(i + 1) }, i === STEPS.length - 1 ? 'Your answers →' : 'Next →')));
  }
  function toggleMenu() { document.body.classList.toggle('dr-menu-open'); }

  function factsList() {
    const minutes = C.estimateMinutes(STEPS);
    return h('dl', { class: 'dr-facts' },
      h('dt', {}, 'Who asked'), h('dd', {}, R.owner),
      h('dt', {}, 'Time'), h('dd', {}, `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}: ${STEPS.length} ${STEPS.length === 1 ? 'step' : 'steps'}${ROUND > 1 ? ` that changed since round ${ROUND - 1}` : ''}.`),
      h('dt', {}, 'Deadline'), h('dd', {}, R.deadline || 'None'),
      h('dt', {}, 'How to answer'), h('dd', {}, ['Look at each step and choose an answer.', C.noteText(R, STEPS), 'Keys: ← and → move, N and P or A to D flip the variants, the numbers choose.'].filter(Boolean).join(' ')),
      h('dt', {}, 'Who sees the answers'), h('dd', {}, S.db ? PRIVACY.claude : PRIVACY.folder, ' After the close, all reviewers see the summary.'));
  }
  function identityForm() {
    const signed = S.me && S.me.id;
    const name = h('input', { id: 'who-name', class: 'filter', autocomplete: 'name', placeholder: 'Your name' });
    name.value = (S.me && S.me.name) || '';
    const role = h('select', { id: 'who-role', class: 'filter' }, h('option', { value: '' }, 'Choose your role'),
      C.ROLES.map((r) => h('option', { value: r }, ROLE_TEXT[r])));
    role.value = (S.me && S.me.role) || '';
    const start = () => {
      const n = signed ? S.me.name : name.value.trim();
      if (!n && !signed) { name.focus(); return; }
      if (!role.value) { role.focus(); return; }
      setIdentity(n, role.value);
      go(0);
    };
    const nameRow = signed ? h('p', {}, 'You are signed in as ', h('strong', {}, S.me.name || 'a claude.ai user'), '.') : h('label', {}, 'Name ', name);
    return h('div', { class: 'dr-who' }, nameRow, h('label', {}, 'Role ', role),
      h('button', { type: 'button', class: 'dr-go', id: 'start', onclick: start }, S.answers && Object.keys(S.answers).length ? 'Continue' : 'Start the review'));
  }
  function ownerPanel() {
    if (!S.owner || !S.db) return null;
    const rows = (S.rows || []).map((r) => {
      const p = C.progressOf(R, r);
      return h('tr', {}, h('td', {}, displayName(r)), h('td', {}, ROLE_TEXT[r.role] || r.role), h('td', { class: 'num' }, `${p.answered} of ${p.total}`), h('td', { class: 'dr-wide' }, (r.updated || '').slice(0, 16).replace('T', ' ')));
    });
    const table = rows.length ? h('div', { class: 'table-wrap' }, h('table', { class: 'dr-progress' },
      h('thead', {}, h('tr', {}, h('th', {}, 'Reviewer'), h('th', {}, 'Role'), h('th', { class: 'num' }, 'Answered'), h('th', { class: 'dr-wide' }, 'Updated'))), h('tbody', {}, rows))) : h('p', {}, 'Nobody answered yet.');
    return h('section', { class: 'dr-owner', id: 'owner' }, h('h2', {}, 'Progress (owner view)'),
      h('p', { class: 'dr-small' }, 'This view shows who answered and how far, not the answers. The answers show here after you close the review.'),
      table, closed() ? null : h('button', { type: 'button', class: 'dr-danger', id: 'close', onclick: closeReview }, 'Close the review'));
  }
  function introView() {
    return h('div', { class: 'dr-intro' },
      closed() ? h('p', { class: 'callout ok' }, 'The owner closed this review. ', h('a', { href: '#results' }, 'See the results.')) : null,
      R.context ? h('p', { class: 'dr-context' }, R.context) : null,
      ownerPanel(), factsList(), closed() ? null : identityForm());
  }

  function answerLabel(step, a) {
    if (!a) return 'No answer';
    if (Array.isArray(a.value)) return a.value.join(' > ');
    const c = C.choicesFor(R, step).find((x) => x.id === String(a.value));
    return c ? c.label : String(a.value);
  }
  function download() {
    // A response file is always a typed name: `review merge` refuses a claude.ai id from a file.
    const name = (S.me && S.me.name) || 'reviewer';
    const rec = Object.assign(myRecord(), { review: DATA.id, reviewer: name, signedIn: false });
    const slug = C.reviewerSlug(name);
    const filename = `${DATA.id}-${slug}-r${ROUND}.json`;
    const text = JSON.stringify(rec, null, 2) + '\n';
    const fallback = () => {
      const a = h('a', { href: URL.createObjectURL(new Blob([text], { type: 'application/json' })), download: filename });
      document.body.append(a); a.click(); a.remove();
    };
    if (S.downloads) S.downloads.save({ filename, data: text }).catch(fallback); else fallback();
  }
  function mineView() {
    const rows = STEPS.map((s) => h('tr', {}, h('td', {}, h('a', { href: '#' + s.id }, s.title)), h('td', {}, answerLabel(s, S.answers[s.id])),
      h('td', { class: 'dr-note-cell' }, s.type === 'text' ? '' : (S.answers[s.id] && S.answers[s.id].note) || ''), h('td', {}, problem(s) ? h('span', { class: 'dr-warn' }, problem(s)) : 'Done')));
    return h('div', { class: 'dr-mine' }, h('div', { class: 'dr-crumbs' }, h('button', { type: 'button', class: 'dr-menu', onclick: toggleMenu }, '☰ Steps'), 'Your answers'),
      h('h2', { class: 'dr-title' }, `${answeredCount()} of ${STEPS.length} steps answered`),
      h('p', { id: 'save' }, SAVE_TEXT[S.save]),
      h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Step'), h('th', {}, 'Your answer'), h('th', {}, 'Note'), h('th', {}, 'State'))), h('tbody', {}, rows))),
      h('p', {}, h('button', { type: 'button', class: 'dr-go', id: 'download', onclick: download }, 'Download my answers (JSON)')),
      h('p', { class: 'dr-small' }, S.save === 'db'
        ? 'Your answers are saved on claude.ai. Do not send the file to the owner: the owner would count your answers two times. Keep it only as your copy.'
        : 'Send the file to the owner, or put it in responses/ of the review folder. With Claude Code: /skillsaw:design-review respond <this folder>.'));
  }

  // ---------- the results, after the close ----------
  // With the results/all snapshot, it is the copy of the signed-in records: responses.json can
  // have the same people as "Reviewer <n>", so its signed-in records stay out.
  function allRecords() {
    const repo = (DATA.responses || []).filter((r) => !(S.results && S.results.length && r.signedIn === true));
    return C.latest([].concat(repo, S.results || [])).records;
  }
  function countBars(step, sum) {
    const labels = step.type === 'rank' ? (step.choices || []).map((c) => ({ id: c, label: c + ' (first place)' })) : C.choicesFor(R, step);
    return h('div', { class: 'dr-bars' }, labels.map((c) => {
      const n = sum.counts[c.id] || 0;
      const pct = sum.total ? Math.round((n * 100) / sum.total) : 0;
      return h('div', { class: 'dr-bar' + (c.id === sum.top && n ? ' top' : '') }, h('span', {}, c.label), h('i', { style: `--w:${pct}%` }), h('b', {}, String(n)));
    }));
  }
  function textAnswers(sum, records) {
    const byId = (id) => records.find((r) => r.reviewer === id) || { reviewer: id };
    return h('ul', { class: 'dr-texts' }, sum.answers.map((a) => h('li', {}, h('strong', {}, displayName(byId(a.reviewer))), ` (${ROLE_TEXT[a.role] || a.role}): `, String(a.value))));
  }
  function notesByRole(step, sum, records) {
    const roles = Object.keys(sum.notes);
    if (!roles.length) return h('p', { class: 'dr-small' }, 'No notes.');
    const byId = (id) => records.find((r) => r.reviewer === id) || { reviewer: id };
    return h('div', { class: 'dr-notes' }, roles.map((role) => h('div', {}, h('h4', {}, ROLE_TEXT[role] || role),
      h('ul', {}, sum.notes[role].map((n) => h('li', {}, h('strong', {}, displayName(byId(n.reviewer))), ' · ', answerLabel(step, n), ': ', n.note))))));
  }
  function reviewerTable(records, sums) {
    const select = h('select', { class: 'filter', id: 'reviewer', 'aria-label': 'Reviewer' }, records.map((r, i) => h('option', { value: String(i) }, `${displayName(r)} (${ROLE_TEXT[r.role] || r.role}, round ${r.round})`)));
    select.value = S.pick || '0';
    const body = h('tbody');
    const fill = () => {
      S.pick = select.value;
      const r = records[Number(select.value)];
      body.replaceChildren(...R.steps.map((s) => h('tr', {}, h('td', {}, s.title), h('td', {}, answerLabel(s, r && r.answers[s.id])), h('td', {}, (r && r.answers[s.id] && r.answers[s.id].note) || ''))));
    };
    select.addEventListener('change', fill);
    fill();
    return h('section', { class: 'dr-each' }, h('h3', {}, 'The answers of each reviewer'), select,
      h('div', { class: 'table-wrap' }, h('table', {}, h('thead', {}, h('tr', {}, h('th', {}, 'Step'), h('th', {}, 'Answer'), h('th', {}, 'Note'))), body)));
  }
  function resultsView() {
    const records = allRecords();
    const sums = C.summarize(R, records);
    const splits = sums.filter((s) => s.split).length;
    const people = new Set(records.map((r) => r.reviewer)).size;
    return h('div', { class: 'dr-results' }, h('div', { class: 'dr-crumbs' }, h('button', { type: 'button', class: 'dr-menu', onclick: toggleMenu }, '☰ Steps'), 'Results'),
      h('h2', { class: 'dr-title' }, `${people} ${people === 1 ? 'reviewer' : 'reviewers'} · ${splits} ${splits === 1 ? 'split' : 'splits'}`),
      records.length ? null : h('p', {}, 'No answers are in the page yet.'),
      R.steps.map((step, i) => h('article', { class: 'dr-result card' + (sums[i].split ? ' split' : '') },
        h('h3', {}, step.title, sums[i].split ? h('span', { class: 'dr-flag' }, 'Reviewers disagree') : null),
        h('p', { class: 'dr-small' }, `${sums[i].total} ${sums[i].total === 1 ? 'answer' : 'answers'} · ${step.section}`),
        step.type === 'text' ? textAnswers(sums[i], records) : countBars(step, sums[i]),
        notesByRole(step, sums[i], records))),
      records.length ? reviewerTable(records, sums) : null);
  }

  // ---------- navigation ----------
  function draw() {
    const view = S.at < 0 ? 'intro' : S.at >= STEPS.length ? (closed() ? 'results' : 'mine') : 'step';
    document.body.dataset.view = view;
    document.body.classList.remove('dr-menu-open');
    drawRail();
    const make = { intro: introView, results: resultsView, mine: mineView, step: () => stepView(S.at) }[view];
    app.replaceChildren(make());
  }
  function keepNote() {
    const note = document.getElementById('note');
    if (note && note.value !== note.defaultValue) note.dispatchEvent(new Event('change'));
  }
  // Draws the view again while the reviewer possibly types: the text and the cursor of the note stay.
  function redraw() {
    const old = document.getElementById('note');
    const typing = old && document.activeElement === old;
    keepNote();
    draw();
    const note = typing && document.getElementById('note');
    if (!note) return;
    note.focus({ preventScroll: true });
    note.setSelectionRange(old.selectionStart, old.selectionEnd);
  }
  function canAnswer() { return S.me && S.me.role && (S.me.id || S.me.name); }
  function go(i) {
    keepNote();
    if (i >= 0 && i < STEPS.length && closed()) i = STEPS.length;
    if (i >= 0 && i < STEPS.length && !canAnswer()) i = -1;
    S.at = Math.max(-1, Math.min(STEPS.length, i));
    const hash = S.at < 0 ? 'intro' : S.at >= STEPS.length ? (closed() ? 'results' : 'summary') : STEPS[S.at].id;
    try { history.replaceState(null, '', '#' + hash); } catch (e) { /* file:// in some browsers */ }
    draw();
    window.scrollTo(0, 0);
  }
  function fromHash() {
    const id = location.hash.slice(1);
    if (id === 'summary' || id === 'results') return STEPS.length;
    const i = STEPS.findIndex((s) => s.id === id);
    return i >= 0 ? i : -1;
  }
  window.addEventListener('hashchange', () => { const i = fromHash(); if (i !== S.at) go(i); });
  document.addEventListener('keydown', (e) => {
    if (e.target.closest && e.target.closest('textarea, input, select') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'ArrowRight') return go(S.at + 1);
    if (e.key === 'ArrowLeft') return go(S.at - 1);
    const step = STEPS[S.at];
    if (!step || S.at < 0 || closed()) return;
    const k = e.key.toUpperCase();
    const flipTo = step.variants.findIndex((v) => FLIP_KEY[v.key] === k);
    if (flipTo >= 0 && step.variants.length > 1) return flip(step, flipTo);
    const choices = C.choicesFor(R, step);
    const n = Number(e.key);
    if (n >= 1 && n <= choices.length) choose(step, choices[n - 1].id);
  });

  // ---------- the claude.ai runtime ----------
  const within = (p, ms) => Promise.race([p, new Promise((ok) => setTimeout(() => ok(null), ms))]);
  const use = (name) => within(Promise.resolve(window.claude && window.claude.use ? window.claude.use(name) : null).catch(() => null), 10000);
  // The reviewer of a row is its document id, which the db rules verify, never a field of the body.
  function docRecords(doc) {
    const d = doc.data() || {};
    const rounds = d.rounds && typeof d.rounds === 'object' ? d.rounds : {};
    return Object.entries(rounds).map(([n, r]) => {
      const raw = Object.assign(record(doc.id, String(d.role || ''), (r && r.answers) || {}, Number(n), String((r && r.updated) || '')), { signedIn: true });
      return C.cleanRecord(R, raw, Date.now()).record;
    }).filter(Boolean);
  }
  async function resolveNames(ids) {
    if (!S.user || !ids.length) return;
    // The names are optional: with no names, the page shows a number for each reviewer.
    const found = await S.user.profiles(ids).catch(() => null) || {};
    for (const id of ids) if (found[id] && found[id].name) S.names[id] = found[id].name;
  }
  async function closeReview() {
    if (!confirm('Close the review? The reviewers cannot change their answers after the close, and each reviewer sees the summary.')) return;
    try {
      const snap = await S.db.collection('responses').get();
      const records = snap.docs.flatMap(docRecords);
      const closedAt = now();
      await S.db.doc('results/all').set({ records, closedAt });
      await S.db.doc('meta/state').set({ status: 'closed', round: ROUND, closedAt });
    } catch (e) {
      alert('The review is not closed: claude.ai did not save the results. Try again.');
    }
  }
  async function onState(doc) {
    const d = doc.exists ? doc.data() : null;
    if (!d || d.round !== ROUND) return;
    S.status = d.status;
    if (closed()) {
      const res = await S.db.doc('results/all').get().catch(() => null);
      const rows = res && res.exists && Array.isArray(res.data().records) ? res.data().records : [];
      S.results = rows.map((r) => C.cleanRecord(R, r, Date.now()).record).filter(Boolean);
      await resolveNames([...new Set(S.results.map((r) => r.reviewer))]);
      if (S.at >= 0) S.at = STEPS.length;
    }
    redraw();
  }
  // The newest answer of each step wins. Gives true when this browser has an answer that the row does not have.
  function mergeAnswers(theirs) {
    const isNew = (a, b) => !b || String(a.time || '') > String(b.time || '');
    for (const [id, a] of Object.entries(theirs)) if (a && isNew(a, S.answers[id])) S.answers[id] = a;
    store.set(answersKey(), S.answers);
    return Object.entries(S.answers).some(([id, a]) => a && isNew(a, theirs[id]));
  }
  function onMine(doc) {
    if (doc.metadata.hasPendingWrites) return;
    const first = !S.loaded;
    const step = STEPS[S.at];
    const shown = step && S.answers[step.id];
    S.loaded = true;
    const d = doc.exists ? doc.data() : null;
    const mine = d && d.rounds && d.rounds[ROUND];
    const unsent = first && !closed() && mergeAnswers((mine && mine.answers) || {});
    if (d) takeRow(d);
    if (step && S.answers[step.id] !== shown) redraw();
    if (unsent) flush();
  }
  function takeRow(d) {
    S.otherRounds = Object.assign({}, d.rounds || {});
    const mine = S.otherRounds[ROUND];
    delete S.otherRounds[ROUND];
    if (mine && !Object.keys(S.answers).length) { S.answers = mine.answers || {}; store.set(answersKey(), S.answers); }
    if (d.role && !S.me.role) S.me.role = d.role;
    S.save = 'db';
    if (S.at < 0 || S.at >= STEPS.length) draw(); else drawRail();
  }
  async function onRows(snap) {
    S.rows = snap.docs.flatMap(docRecords).filter((r) => r.round === ROUND);
    await resolveNames(S.rows.map((r) => r.reviewer).filter((id) => !S.names[id]));
    if (S.at < 0) draw();
  }
  async function signIn(user) {
    const me = await user.me();
    S.owner = me.isOwner || me.canEdit;
    if (!me.id) return;
    const typed = S.me;
    S.me = { id: me.id, name: me.name, role: store.get(KEY + ':role:' + me.id) || (typed && typed.role) || '' };
    S.answers = store.get(answersKey()) || {};
  }
  async function connect() {
    const [user, db, downloads] = await Promise.all([use('user'), use('db'), use('downloads')]);
    S.user = user; S.db = db; S.downloads = downloads;
    if (user) await signIn(user).catch(() => null); // with no user, the page works as in a folder
    if (!db) return redraw();
    const fail = () => { S.save = S.me && S.me.id ? 'failed' : 'local'; drawSave(); };
    db.doc('meta/state').onSnapshot(onState, fail);
    if (S.me && S.me.id) { db.doc('responses/' + S.me.id).onSnapshot(onMine, fail); S.save = 'db'; }
    if (S.owner) db.collection('responses').onSnapshot(onRows, fail);
    redraw();
  }

  loadIdentity();
  S.at = fromHash();
  if (S.at >= 0 && S.at < STEPS.length) S.at = closed() ? STEPS.length : canAnswer() ? S.at : -1;
  draw();
  connect();
})();
