// The quality report. `skillsaw quality report` inlines this file after the base runtime.
// It draws the score, the matrix, the finding cards, the trend chart and the coupling graph from
// the JSON in #quality-data. All text goes in with textContent, and the charts are inline SVG.
(() => {
  const source = document.getElementById('quality-data');
  if (!source) return;
  const data = JSON.parse(source.textContent);
  const m = data.m;
  const SVG = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, ...kids) {
    const node = tag === 'svg' || attrs?.svg ? document.createElementNS(SVG, tag) : document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) {
      if (k === 'svg' || v === undefined || v === null) continue;
      if (k === 'text') node.textContent = v;
      else node.setAttribute(k, v);
    }
    node.append(...kids.filter((kid) => kid !== null && kid !== undefined));
    return node;
  }
  const s = (tag, attrs, ...kids) => el(tag, { ...attrs, svg: true }, ...kids);
  const $ = (id) => document.getElementById(id);
  const CLS = { UP: 'q-up', DOWN: 'q-down', SAME: 'q-same', NEW: 'q-new' };
  const WORD = { UP: '▲ UP', DOWN: '▼ DOWN', SAME: '■ No change', NEW: '● NEW' };
  const pill = (dir) => el('span', { class: `q-pill ${CLS[dir]}`, text: WORD[dir] });
  // The shortest end of each path that no other path has, with 4 parts at most.
  const short = (paths) => paths.map((p) => {
    const parts = p.split('/');
    for (let n = 1; n < 4; n++) {
      const tail = parts.slice(-n).join('/');
      if (paths.filter((q) => q === tail || q.endsWith('/' + tail)).length === 1) return tail;
    }
    return parts.slice(-4).join('/');
  });
  const where = (f) => (f.line ? `${f.file}:${f.line}` : f.file);
  // The file name and the line stay together: a narrow page breaks the path, not `name.ts:145`.
  const whereEl = (f) => {
    const at = f.file.lastIndexOf('/') + 1;
    return el('code', {}, f.file.slice(0, at), el('span', { class: 'q-nowrap', text: where(f).slice(at) }));
  };
  const signed = (n) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${Math.abs(n)}`;
  // Text with a code element for each part in backticks.
  const rich = (text) => String(text).split('`').map((part, i) => (i % 2 ? el('code', { text: part }) : part));
  const when = (r) => new Date(r.time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  // The commit date of the measured head. A run of an earlier version has only the time of the build.
  const commitOf = (r) => new Date(r.commitTime || r.time);
  const sha = (r) => String(r.head).slice(0, 7);

  // ---------- score ----------
  function score() {
    const sc = m.score;
    const box = $('q-score');
    if (sc.after === null) {
      box.append(el('p', { class: 'q-empty', text: 'No function was measured, so there is no score. See "Not measured".' }));
      return;
    }
    const x = (v) => 8 + (v / 100) * 584;
    const meter = s('svg', { class: 'q-meter', viewBox: '0 0 600 36', role: 'img', 'aria-label': `Health ${sc.after} of 100` },
      s('rect', { class: 'track', x: 8, y: 6, width: 584, height: 10, rx: 5 }),
      s('rect', { class: 'fill', x: 8, y: 6, width: Math.max(4, x(sc.after) - 8), height: 10, rx: 5 }),
      sc.before !== null && sc.before !== sc.after ? s('line', { class: 'was', x1: x(sc.before), x2: x(sc.before), y1: 1, y2: 21 }) : null,
      s('line', { class: 'goal', x1: x(data.healthy), x2: x(data.healthy), y1: 2, y2: 20 }),
      s('text', { x: x(data.healthy), y: 33, 'text-anchor': 'middle', text: `healthy: ${data.healthy}` }),
      s('text', { x: 8, y: 33, text: '0' }),
      s('text', { x: 592, y: 33, 'text-anchor': 'end', text: '100' }));
    // The history has this run as its last point. The point before it is the last run.
    const scored = data.history.filter((r) => r.score !== null);
    const last = scored.length > 1 ? scored[scored.length - 2] : null;
    const accepted = data.findings.filter((f) => f.status === 'accepted').length;
    const delta = sc.delta === null ? 'New code only: there is no score at the base.' : sc.delta === 0 ? `No change from the base (${sc.before}).` : `${sc.delta > 0 ? '+' : '−'}${Math.abs(sc.delta)} from the base (${sc.before}). The dashed line is the base.`;
    box.className = 'q-score wide';
    box.append(
      el('div', {}, el('div', { class: 'q-num' }, String(sc.after), el('small', { text: '/ 100' })), pill(sc.direction)),
      el('div', {}, el('p', { text: delta }),
        last ? el('p', { text: `${signed(sc.after - last.score)} from the last run of this branch (${last.score}).` }) : null, meter,
        el('p', { text: `${m.violations.length} ${m.violations.length === 1 ? 'limit' : 'limits'} broken by the changed code. ${m.files.length} ${m.files.length === 1 ? 'file' : 'files'} measured.${accepted ? ` ${accepted} accepted ${accepted === 1 ? 'finding' : 'findings'}.` : ''}` })));
    if (m.deductions.length) {
      // The fold is in the template, hidden: a report with no deduction does not show it.
      $('q-deductions').closest('details').hidden = false;
      $('q-deductions').append(
        el('ol', {}, ...m.deductions.map((d) => el('li', {},
          el('code', { text: d.name }), ' in ', el('code', { text: `${d.file}:${d.line}` }), `: ${d.id} is ${d.value}, the limit is ${d.limit}. Score ${d.health}.`))));
    }
  }

  // ---------- matrix ----------
  const LOWER = 1, HIGHER = -1;
  const ROWS = [
    { id: 'CQ-CC', label: 'Highest complexity', key: 'cc', better: LOWER },
    { id: 'CQ-FLOC', label: 'Longest function', key: 'floc', better: LOWER },
    { id: 'CQ-PARAM', label: 'Most parameters', key: 'param', better: LOWER },
    { id: 'CQ-NEST', label: 'Deepest nesting', key: 'nest', better: LOWER },
    { id: 'CQ-LOC', label: 'Code lines', key: 'loc' },
    { id: '', label: 'Functions', key: 'functions' },
    { id: 'CQ-BRANCH', label: 'New linter findings', lint: 'CQ-BRANCH' },
    { id: 'CQ-SIMP', label: 'New linter findings', lint: 'CQ-SIMP' },
    { id: 'CQ-COUP', label: 'Ce: imports out', key: 'ce' },
    { id: 'CQ-COUP', label: 'Ca: imports in', key: 'ca' },
    { id: 'CQ-COUP', label: 'Instability', key: 'instability', better: LOWER },
  ];
  function pairCell(before, after, better, cls) {
    const td = el('td', { class: cls });
    if (after === null || after === undefined) {
      td.append(el('span', { class: 'q-na', title: 'Not measured', text: 'n/a' }));
      return td;
    }
    if (better && before !== null && before !== undefined) {
      const sign = Math.sign(after - before) * better;
      td.append(el('span', { class: `q-dot ${sign > 0 ? 'q-down' : sign < 0 ? 'q-up' : 'q-same'}`, title: sign > 0 ? 'Worse' : sign < 0 ? 'Better' : 'No change' }));
    }
    td.append(before === null || before === undefined || before === after ? String(after) : `${before} → ${after}`);
    return td;
  }
  function matrix() {
    const table = $('q-matrix');
    if (!m.files.length) {
      table.replaceWith(el('p', { class: 'q-empty', text: 'No changed file of a language that skillsaw measures.' }));
      return;
    }
    const names = short(m.files.map((f) => f.path));
    table.append(el('thead', {}, el('tr', {},
      el('th', { text: 'Metric' }), el('th', { class: 'all', text: 'Overall' }),
      ...m.files.map((f, i) => el('th', { class: 'col', title: f.path }, names[i], f.test ? el('span', { class: 'q-test', text: 'test' }) : null, f.added ? el('span', { class: 'q-test', text: 'new' }) : null)))));
    const body = el('tbody');
    // Each row shows the hover card of its metric (base.js). A row with no ID link takes the focus itself.
    const head = (id, label) => el('th', { class: 'row', scope: 'row', 'data-tip': `tip-${id || label.toLowerCase()}`, tabindex: id ? undefined : 0 }, id ? el('a', { class: 'id', href: `#g-${id}`, text: id }) : null, label);
    body.append(
      el('tr', {}, head('', 'Direction'), el('td', { class: 'all' }, pill(m.score.direction)), ...m.files.map((f) => el('td', {}, pill(f.direction)))),
      el('tr', {}, head('CQ-HEALTH', 'Health'), pairCell(m.score.before, m.score.after, HIGHER, 'all'), ...m.files.map((f) => pairCell(f.health.before, f.health.after, HIGHER))));
    for (const row of ROWS) {
      if (row.lint) {
        const counts = m.files.map((f) => (f.lint && row.lint in f.lint ? f.lint[row.lint] : null));
        const known = counts.filter((c) => c !== null);
        body.append(el('tr', {}, head(row.id, row.label),
          pairCell(null, known.length ? known.reduce((a, b) => a + b, 0) : null, 0, 'all'), ...counts.map((c) => pairCell(null, c, 0))));
      } else {
        body.append(el('tr', {}, head(row.id, row.label),
          pairCell(m.overall.base?.[row.key], m.overall.head[row.key], row.better, 'all'),
          ...m.files.map((f) => pairCell(f.base?.[row.key], f.head[row.key], row.better))));
      }
    }
    table.append(body);
  }

  // ---------- findings ----------
  function findings() {
    const list = $('q-findings');
    const bar = $('q-filters');
    const all = data.findings;
    if (!all.length) {
      list.append(el('p', { class: 'q-empty', text: 'No finding. The changed code breaks no limit, and the review found nothing.' }));
      return;
    }
    const off = new Set();
    // An accepted finding is not open: it has its own filter, and it is not in the count of its level.
    const group = (f) => (f.status === 'accepted' ? 'Accepted' : f.level);
    const levels = ['Important', 'Nit', 'Good', 'Accepted'].filter((l) => l !== 'Accepted' || all.some((f) => f.status));
    const TAG = { Important: 'q-down', Nit: 'q-same', Good: 'q-up' };
    const files = [...new Set(all.map((f) => f.file))].sort();
    const select = el('select', { class: 'filter', 'aria-label': 'Filter by file' }, el('option', { value: '', text: `All files (${files.length})` }), ...files.map((f) => el('option', { value: f, text: f })));
    const cards = all.map((f) => {
      const lines = f.excerpt?.lines || [];
      // One row: the title line, then a fold with the code, the reason and the fix. The base
      // runtime opens the fold from the title. A metric ID shows the hover card of its metric.
      const card = el('article', { class: 'card q-card', 'data-level': group(f), 'data-file': f.file },
        el('h3', {},
          f.status ? el('span', { class: 'q-pill q-new', text: `Accepted (${f.level})` }) : el('span', { class: `q-pill ${TAG[f.level]}`, text: f.level }),
          el('span', document.getElementById(`tip-${f.id}`) ? { class: 'id', text: f.id, 'data-tip': `tip-${f.id}`, tabindex: 0 } : { class: 'id', text: f.id }),
          whereEl(f),
          f.measured ? el('span', { class: 'q-measured', text: f.measured }) : null),
        el('details', { class: 'more' }, el('summary', { text: 'Show the finding' }), el('div', { class: 'more-body' },
          lines.length ? el('pre', { class: 'q-excerpt' }, el('code', {}, ...lines.map((text, i) => el('span', { 'data-n': f.excerpt.start + i, class: f.excerpt.start + i === f.line ? 'hl' : undefined, text: text || ' ' })))) : null,
          el('p', {}, el('span', { class: 'q-label', text: f.level === 'Good' ? 'What is good' : 'Reason' }), ...rich(f.evidence)),
          f.fix && !f.status ? el('p', {}, el('span', { class: 'q-label', text: 'Fix' }), ...rich(f.fix)) : null,
          f.status ? el('p', {}, el('span', { class: 'q-label', text: `Accepted by ${f.by}` }), ...rich(f.reason)) : null,
          el('p', { class: 'q-na' }, f.source === 'tool' ? 'Found by a tool.' : 'Found in the review.'))));
      return { f, card };
    });
    const empty = el('p', { class: 'q-empty', text: 'No finding matches the filters.', hidden: '' });
    const apply = () => {
      let shown = 0;
      for (const { f, card } of cards) {
        card.hidden = off.has(group(f)) || (select.value !== '' && select.value !== f.file);
        if (!card.hidden) shown++;
      }
      empty.hidden = shown > 0;
    };
    for (const level of levels) {
      const count = all.filter((f) => group(f) === level).length;
      const button = el('button', { type: 'button', 'aria-pressed': 'true', text: `${level} (${count})` });
      button.addEventListener('click', () => {
        off.has(level) ? off.delete(level) : off.add(level);
        button.setAttribute('aria-pressed', String(!off.has(level)));
        apply();
      });
      bar.append(button);
    }
    select.addEventListener('change', apply);
    bar.append(select);
    list.append(...cards.map((c) => c.card), empty);
  }

  // ---------- trend ----------
  function trend() {
    const fig = $('q-trend');
    // In the order of the commits. Two runs of one commit stay in the order of the builds.
    const runs = data.history.filter((r) => r.score !== null).map((r, i) => ({ r, i })).sort((a, b) => commitOf(a.r) - commitOf(b.r) || a.i - b.i).map(({ r }) => r);
    if (!runs.length) {
      fig.append(el('p', { class: 'q-empty', text: 'No run of this branch has a score.' }));
      return;
    }
    const W = 720, H = 254, L = 36, R = 16, T = 12, B = 48;
    const x = (i) => (runs.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (runs.length - 1));
    const y = (v) => T + ((100 - v) * (H - T - B)) / 100;
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Health of ${runs.length} ${runs.length === 1 ? 'run' : 'runs'}: ${runs.map((r) => r.score).join(', ')}` });
    for (const v of [0, 25, 50, 75, 100]) {
      svg.append(s('line', { class: v ? 'q-grid' : 'q-axis', x1: L, x2: W - R, y1: y(v), y2: y(v) }), s('text', { x: L - 8, y: y(v) + 4, 'text-anchor': 'end', text: String(v) }));
    }
    svg.append(s('line', { class: 'q-goal', x1: L, x2: W - R, y1: y(data.healthy), y2: y(data.healthy) }), s('text', { x: W - R, y: y(data.healthy) - 5, 'text-anchor': 'end', text: 'healthy' }));
    if (runs.length > 1) svg.append(s('polyline', { class: 'q-line', points: runs.map((r, i) => `${x(i)},${y(r.score)}`).join(' ') }));
    const step = Math.ceil(runs.length / 8);
    const day = (r) => commitOf(r).toDateString();
    const oneDay = runs.every((r) => day(r) === day(runs[0]));
    // The label of a point: the commit, and below it the commit date (the time, when all commits are of one day).
    const stamp = (r) => (oneDay ? commitOf(r).toLocaleTimeString(undefined, { timeStyle: 'short' }) : commitOf(r).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }));
    const commitWhen = (r) => commitOf(r).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    // The colour of a point is its own change from the point before it, so a line that goes up is green.
    const own = (i) => (i === 0 ? 'q-new' : runs[i].score > runs[i - 1].score ? 'q-up' : runs[i].score < runs[i - 1].score ? 'q-down' : 'q-same');
    runs.forEach((r, i) => {
      svg.append(s('circle', { class: `q-point ${own(i)}`, cx: x(i), cy: y(r.score), r: 5 }, s('title', { text: `${sha(r)}, commit of ${commitWhen(r)}: ${r.score}${i ? `, ${signed(r.score - runs[i - 1].score)} from the point before` : ''} (${r.direction} from the base), ${r.important} Important, ${r.nit} Nit. Report built ${when(r)}.` })));
      // The last point always has its label: the label of a point near it would be under it.
      if (i === runs.length - 1 || (i % step === 0 && runs.length - 1 - i >= step)) {
        const anchor = runs.length === 1 ? 'middle' : i === 0 ? 'start' : i === runs.length - 1 ? 'end' : 'middle';
        svg.append(s('text', { x: x(i), y: H - 24, 'text-anchor': anchor, text: sha(r) }), s('text', { x: x(i), y: H - 10, 'text-anchor': anchor, text: stamp(r) }));
      }
    });
    fig.append(svg, el('figcaption', { text: runs.length === 1 ? 'One run. The trend starts with the next run of this report.' : 'Each point is one run, in the order of the commits. The label is the commit and its date. The colour of a point is its change from the point before it: green is up, red is down, yellow is no change. Hold the pointer on a point for its numbers.' }));
    fig.append(el('div', { class: 'table-wrap', tabindex: '0' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['Commit', 'Commit date', 'Report built', 'Health', 'From the base', 'Important', 'Nit'].map((t) => el('th', { text: t })))),
      el('tbody', {}, ...runs.slice(-10).reverse().map((r) => el('tr', {},
        el('td', {}, el('code', { text: sha(r) })), el('td', { text: commitWhen(r) }), el('td', {}, r.id ? el('a', { href: `../${r.id}/index.html`, text: when(r) }) : when(r)), el('td', { class: 'num', text: String(r.score) }),
        el('td', {}, pill(r.direction)), el('td', { class: 'num', text: String(r.important) }), el('td', { class: 'num', text: String(r.nit) })))))));
  }

  // ---------- coupling graph ----------
  function graph() {
    const fig = $('q-graph');
    const c = m.coupling;
    if (!c || !c.nodes.length) {
      fig.append(el('p', { class: 'q-empty', text: c ? 'The changed modules have no import in the project and no importer.' : 'The coupling was not measured for this change. See "Not measured".' }));
      return;
    }
    const MAX = 14;
    // The modules with the most imports come first, so the limit of each column cuts the lone ones.
    const degree = (n) => c.edges.filter((e) => e.from === n.id || e.to === n.id).length;
    const changed = c.nodes.filter((n) => n.changed).sort((a, b) => degree(b) - degree(a));
    const others = c.nodes.filter((n) => !n.changed);
    const imports = (n) => c.edges.some((e) => e.from === n.id && changed.some((x) => x.id === e.to));
    const cols = [others.filter(imports), changed, others.filter((n) => !imports(n))];
    const more = cols.map((col) => Math.max(0, col.length - MAX));
    cols.forEach((col, i) => { cols[i] = col.slice(0, MAX); });
    const rows = Math.max(...cols.map((col) => col.length), 1);
    const W = 860, GAP = 46, T = 34, H = T + rows * GAP + 26, X = [250, 430, 610], RAD = 9;
    const pos = new Map();
    cols.forEach((col, ci) => col.forEach((n, i) => pos.set(n.id, { x: X[ci], y: T + GAP / 2 + i * GAP + ((rows - col.length) * GAP) / 2, col: ci })));
    const names = short(c.nodes.map((n) => n.id));
    const name = new Map(c.nodes.map((n, i) => [n.id, names[i]]));
    const svg = s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'group', 'aria-label': 'Coupling graph of the changed modules' });
    ['Imports a changed module', 'Changed', 'Imported by a changed module'].forEach((t, i) => svg.append(s('text', { x: X[i], y: 14, 'text-anchor': 'middle', text: t })));
    const lines = [];
    for (const e of c.edges) {
      const a = pos.get(e.from), b = pos.get(e.to);
      if (!a || !b) continue;
      const same = a.col === b.col;
      const dir = same ? -1 : Math.sign(b.x - a.x);
      const x1 = a.x + (same ? RAD : dir * RAD), x2 = b.x - dir * (RAD + 7);
      const bend = same ? 70 + Math.abs(b.y - a.y) / 4 : Math.abs(x2 - x1) / 2;
      const path = s('path', { class: `q-edge ${e.state}`, d: `M${x1},${a.y} C${x1 + (same ? bend : dir * bend)},${a.y} ${x2 - dir * bend},${b.y} ${x2},${b.y}` }, s('title', { text: `${e.from} imports ${e.to} (${e.state})` }));
      const tip = s('polygon', { class: `q-head ${e.state}`, points: `${x2 + dir * 7},${b.y} ${x2},${b.y - 4} ${x2},${b.y + 4}` });
      svg.append(path, tip);
      lines.push({ e, parts: [path, tip] });
    }
    const groups = new Map();
    const fact = (label, p, lower) => {
      const dd = el('dd');
      if (p.after === null) dd.append(el('span', { class: 'q-na', text: p.before === null ? 'n/a' : `${p.before} → removed` }));
      else {
        if (lower && p.before !== null) dd.append(el('span', { class: `q-dot ${p.after > p.before ? 'q-down' : p.after < p.before ? 'q-up' : 'q-same'}` }));
        dd.append(p.before === null || p.before === p.after ? String(p.after) : `${p.before} → ${p.after}`);
      }
      return el('div', {}, el('dt', { text: label }), dd);
    };
    const pick = (n) => {
      svg.classList.add('picked');
      const near = new Set([n.id]);
      for (const { e, parts } of lines) {
        const on = e.from === n.id || e.to === n.id;
        parts.forEach((p) => p.classList.toggle('on', on));
        if (on) near.add(e.from).add(e.to);
      }
      groups.forEach((g, id) => { g.classList.toggle('on', id === n.id); g.classList.toggle('near', near.has(id)); g.setAttribute('aria-pressed', String(id === n.id)); });
      $('q-node').replaceChildren(
        el('h3', {}, el('code', { text: n.id }), n.changed ? ' (changed)' : ''),
        el('dl', { class: 'q-facts' }, fact('Ce: imports out', n.ce), fact('Ca: imports in', n.ca), fact('Instability', n.instability, true)));
    };
    for (const n of cols.flat()) {
      const p = pos.get(n.id);
      const label = p.col === 0 ? { x: p.x - 16, anchor: 'end' } : p.col === 2 ? { x: p.x + 16, anchor: 'start' } : { x: p.x, anchor: 'middle', dy: -15 };
      const g = s('g', { class: `q-node${n.changed ? ' changed' : ''}`, tabindex: 0, role: 'button', 'aria-pressed': 'false', 'aria-label': `${n.id}: ${n.ce.after ?? 0} imports out, ${n.ca.after ?? 0} imports in` },
        s('circle', { cx: p.x, cy: p.y, r: RAD }),
        s('text', { x: label.x, y: p.y + (label.dy ?? 4), 'text-anchor': label.anchor, text: name.get(n.id) }),
        s('title', { text: n.id }));
      g.addEventListener('click', () => pick(n));
      g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); pick(n); } });
      groups.set(n.id, g);
      svg.append(g);
    }
    more.forEach((count, i) => { if (count) svg.append(s('text', { x: X[i], y: H - 8, 'text-anchor': 'middle', text: `and ${count} more` })); });
    const key = (cls, text) => el('span', {}, s('svg', { viewBox: '0 0 34 10' }, s('path', { class: `q-edge ${cls}`, d: 'M1,5 L33,5' })), text);
    fig.append(svg, el('figcaption', { class: 'q-legend' }, key('added', 'New import'), key('kept', 'Import with no change'), key('removed', 'Removed import')));
    if (changed[0]) pick(changed[0]);
  }

  // ---------- Markdown ----------
  // The Markdown view of the page (base.js) cannot read a drawn graph: it gets the coupling graph
  // as a Mermaid flowchart, with the numbers of each module. The module that is picked is in it.
  const ratio = (p) => (p.after === null ? (p.before === null ? 'n/a' : `${p.before} → removed`) : p.before === null || p.before === p.after ? String(p.after) : `${p.before} → ${p.after}`);
  function graphMarkdown() {
    const c = m.coupling;
    if (!c) return 'The coupling was not measured for this change. See "Not measured".';
    if (!c.nodes.length) return 'The changed modules have no import in the project and no importer.';
    const ids = new Map(c.nodes.map((n, i) => [n.id, `m${i + 1}`]));
    const arrow = { added: '==>|new|', removed: '-.->|removed|' };
    const lines = [
      'flowchart LR',
      ...c.nodes.map((n) => `  ${ids.get(n.id)}["${n.id.replace(/"/g, '#quot;')}"]${n.changed ? ':::changed' : ''}`),
      ...c.edges.filter((e) => ids.has(e.from) && ids.has(e.to)).map((e) => `  ${ids.get(e.from)} ${arrow[e.state] || '-->'} ${ids.get(e.to)}`),
      '  classDef changed stroke-width:3px',
    ];
    const rows = c.nodes.map((n) => `| \`${n.id}\` | ${n.changed ? 'Yes' : 'No'} | ${ratio(n.ce)} | ${ratio(n.ca)} | ${ratio(n.instability)} |`);
    return [
      'A thick arrow is a new import. A dotted arrow is a removed import.',
      ['```mermaid', ...lines, '```'].join('\n'),
      ['| Module | Changed | Ce: imports out | Ca: imports in | Instability |', '| --- | --- | --- | --- | --- |', ...rows].join('\n'),
    ].join('\n\n');
  }
  if (window.SKILLSAW && window.SKILLSAW.markdownFor) {
    window.SKILLSAW.markdownFor('#q-graph', graphMarkdown);
    window.SKILLSAW.markdownFor('#q-node', () => '');
  }

  for (const part of [score, matrix, findings, trend, graph]) part();
})();
