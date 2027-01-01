// The quality report. `skillsaw quality report` inlines this file after the base runtime.
// It draws the score, the matrix, the finding cards, the trend chart and the coupling graph from
// the JSON in #quality-data. All text goes in with textContent, and the charts are inline SVG.
(() => {
  const source = document.getElementById('quality-data');
  if (!source) return;
  const data = JSON.parse(source.textContent);
  const m = data.m;
  const SVG = 'http://www.w3.org/2000/svg';

  const isSet = (v) => v !== undefined && v !== null;
  function put(node, key, value) {
    if (!isSet(value)) return;
    if (key === 'text') node.textContent = value;
    else node.setAttribute(key, value);
  }
  function fill(node, attrs, kids) {
    for (const [k, v] of Object.entries(attrs)) put(node, k, v);
    node.append(...kids.filter(isSet));
    return node;
  }
  const el = (tag, attrs = {}, ...kids) => fill(document.createElement(tag), attrs, kids);
  const s = (tag, attrs, ...kids) => fill(document.createElementNS(SVG, tag), attrs, kids);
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
  const rich = (text) => String(text).split('`').map((part, i) => {
    if (i % 2 === 0) return document.createTextNode(part);
    const code = document.createElement('code');
    code.textContent = part;
    return code;
  });
  const when = (r) => new Date(r.time).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
  // The commit date of the measured head. A run of an earlier version has only the time of the build.
  const commitOf = (r) => new Date(r.commitTime || r.time);
  const sha = (r) => String(r.head).slice(0, 7);
  const empty = (text) => el('p', { class: 'q-empty', text });
  const count = (n, one) => `${n} ${n === 1 ? one : one + 's'}`;
  // The colour of a change: `gain` is above 0 when the change is good.
  const gainClass = (gain) => (gain > 0 ? 'q-up' : gain < 0 ? 'q-down' : 'q-same');

  // ---------- score ----------
  function score() {
    function meter(sc) {
      const x = (v) => 8 + (v / 100) * 584;
      const mark = (cls, v, y1, y2) => s('line', { class: cls, x1: x(v), x2: x(v), y1, y2 });
      return s('svg', { class: 'q-meter', viewBox: '0 0 600 36', role: 'img', 'aria-label': `Health ${sc.after} of 100` },
        s('rect', { class: 'track', x: 8, y: 6, width: 584, height: 10, rx: 5 }),
        s('rect', { class: 'fill', x: 8, y: 6, width: Math.max(4, x(sc.after) - 8), height: 10, rx: 5 }),
        sc.before !== null && sc.before !== sc.after ? mark('was', sc.before, 1, 21) : null,
        mark('goal', data.healthy, 2, 20),
        s('text', { x: x(data.healthy), y: 33, 'text-anchor': 'middle', text: `healthy: ${data.healthy}` }),
        s('text', { x: 8, y: 33, text: '0' }),
        s('text', { x: 592, y: 33, 'text-anchor': 'end', text: '100' }));
    }
    function deltaText(sc) {
      if (sc.delta === null) return 'New code only: there is no score at the base.';
      if (sc.delta === 0) return `No change from the base (${sc.before}).`;
      return `${signed(sc.delta)} from the base (${sc.before}). The dashed line is the base.`;
    }
    function lastRunText(sc) {
      // The history has this run as its last point. The point before it is the last run.
      const last = data.history.filter((r) => r.score !== null).at(-2);
      return last ? el('p', { text: `${signed(sc.after - last.score)} from the last run of this branch (${last.score}).` }) : null;
    }
    function totals() {
      const accepted = data.findings.filter((f) => f.status === 'accepted').length;
      return `${count(m.violations.length, 'limit')} broken by the changed code. ${count(m.files.length, 'file')} measured.${accepted ? ` ${accepted} accepted ${accepted === 1 ? 'finding' : 'findings'}.` : ''}`;
    }
    const deduction = (d) => el('li', {},
      el('code', { text: d.name }), ' in ', el('code', { text: `${d.file}:${d.line}` }), `: ${d.id} is ${d.value}, the limit is ${d.limit}. Score ${d.health}.`);

    const sc = m.score;
    const box = $('q-score');
    if (sc.after === null) {
      box.append(empty('No function was measured, so there is no score. See "Not measured".'));
      return;
    }
    box.className = 'q-score wide';
    box.append(
      el('div', {}, el('div', { class: 'q-num' }, String(sc.after), el('small', { text: '/ 100' })), pill(sc.direction)),
      el('div', {}, el('p', { text: deltaText(sc) }), lastRunText(sc), meter(sc), el('p', { text: totals() })));
    if (!m.deductions.length) return;
    // The fold is in the template, hidden: a report with no deduction does not show it.
    $('q-deductions').closest('details').hidden = false;
    $('q-deductions').append(el('ol', {}, ...m.deductions.map(deduction)));
  }

  // ---------- matrix ----------
  function matrix() {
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
    // The dot of a cell: `worse` is above 0 when the value is worse than at the base.
    const WORSE = { '1': 'Worse', '0': 'No change', '-1': 'Better' };
    const cellDot = (worse) => el('span', { class: `q-dot ${gainClass(-worse)}`, title: WORSE[worse] });
    function pairCell(before, after, better, cls) {
      const td = el('td', { class: cls });
      if (!isSet(after)) {
        td.append(el('span', { class: 'q-na', title: 'Not measured', text: 'n/a' }));
        return td;
      }
      if (better && isSet(before)) td.append(cellDot(Math.sign(after - before) * better));
      td.append(!isSet(before) || before === after ? String(after) : `${before} → ${after}`);
      return td;
    }
    // Each row shows the hover card of its metric (base.js). A row with no ID link takes the focus itself.
    const rowHead = (id, label) => el('th', { class: 'row', scope: 'row', 'data-tip': `tip-${id || label.toLowerCase()}`, tabindex: id ? undefined : 0 }, id ? el('a', { class: 'id', href: `#g-${id}`, text: id }) : null, label);
    const mark = (text) => el('span', { class: 'q-test', text });
    function matrixHead() {
      const names = short(m.files.map((f) => f.path));
      const fileHead = (f, i) => el('th', { class: 'col', title: f.path }, names[i], f.test ? mark('test') : null, f.added ? mark('new') : null);
      return el('thead', {}, el('tr', {}, el('th', { text: 'Metric' }), el('th', { class: 'all', text: 'Overall' }), ...m.files.map(fileHead)));
    }
    function lintRow(row) {
      const counts = m.files.map((f) => (f.lint && row.lint in f.lint ? f.lint[row.lint] : null));
      const known = counts.filter((c) => c !== null);
      return el('tr', {}, rowHead(row.id, row.label),
        pairCell(null, known.length ? known.reduce((a, b) => a + b, 0) : null, 0, 'all'), ...counts.map((c) => pairCell(null, c, 0)));
    }
    const metricRow = (row) => el('tr', {}, rowHead(row.id, row.label),
      pairCell(m.overall.base?.[row.key], m.overall.head[row.key], row.better, 'all'),
      ...m.files.map((f) => pairCell(f.base?.[row.key], f.head[row.key], row.better)));

    const table = $('q-matrix');
    if (!m.files.length) {
      table.replaceWith(empty('No changed file of a language that skillsaw measures.'));
      return;
    }
    table.append(matrixHead(), el('tbody', {},
      el('tr', {}, rowHead('', 'Direction'), el('td', { class: 'all' }, pill(m.score.direction)), ...m.files.map((f) => el('td', {}, pill(f.direction)))),
      el('tr', {}, rowHead('CQ-HEALTH', 'Health'), pairCell(m.score.before, m.score.after, HIGHER, 'all'), ...m.files.map((f) => pairCell(f.health.before, f.health.after, HIGHER))),
      ...ROWS.map((row) => (row.lint ? lintRow(row) : metricRow(row)))));
  }

  // ---------- findings ----------
  function findings() {
    // An accepted finding is not open: it has its own filter, and it is not in the count of its level.
    const group = (f) => (f.status === 'accepted' ? 'Accepted' : f.level);
    const TAG = { Important: 'q-down', Nit: 'q-same', Good: 'q-up' };
    const label = (text) => el('span', { class: 'q-label', text });
    const levelPill = (f) => (f.status ? el('span', { class: 'q-pill q-new', text: `Accepted (${f.level})` }) : el('span', { class: `q-pill ${TAG[f.level]}`, text: f.level }));
    // A metric ID shows the hover card of its metric.
    const idTag = (f) => el('span', { class: 'id', text: f.id, ...($(`tip-${f.id}`) ? { 'data-tip': `tip-${f.id}`, tabindex: 0 } : {}) });
    function excerpt(f) {
      const lines = f.excerpt?.lines || [];
      if (!lines.length) return null;
      const codeLine = (text, i) => el('span', { 'data-n': f.excerpt.start + i, class: f.excerpt.start + i === f.line ? 'hl' : undefined, text: text || ' ' });
      return el('pre', { class: 'q-excerpt' }, el('code', {}, ...lines.map(codeLine)));
    }
    // The end of a card: the fix of an open finding, or the reason of an accepted one.
    function outcome(f) {
      if (f.status) return el('p', {}, label(`Accepted by ${f.by}`), ...rich(f.reason));
      return f.fix ? el('p', {}, label('Fix'), ...rich(f.fix)) : null;
    }
    // One row: the title line, then a fold with the code, the reason and the fix. The base
    // runtime opens the fold from the title.
    const findingCard = (f) => el('article', { class: 'card q-card', 'data-level': group(f), 'data-file': f.file },
      el('h3', {}, levelPill(f), idTag(f), whereEl(f), f.measured ? el('span', { class: 'q-measured', text: f.measured }) : null),
      el('details', { class: 'more' }, el('summary', { text: 'Show the finding' }), el('div', { class: 'more-body' },
        excerpt(f),
        el('p', {}, label(f.level === 'Good' ? 'What is good' : 'Reason'), ...rich(f.evidence)),
        outcome(f),
        el('p', { class: 'q-na' }, f.source === 'tool' ? 'Found by a tool.' : 'Found in the review.'))));
    function fileFilter(all) {
      const files = [...new Set(all.map((f) => f.file))].sort();
      return el('select', { class: 'filter', 'aria-label': 'Filter by file' }, el('option', { value: '', text: `All files (${files.length})` }), ...files.map((f) => el('option', { value: f, text: f })));
    }
    function levelFilter(level, all, off, apply) {
      const button = el('button', { type: 'button', 'aria-pressed': 'true', text: `${level} (${all.filter((f) => group(f) === level).length})` });
      button.addEventListener('click', () => {
        off.has(level) ? off.delete(level) : off.add(level);
        button.setAttribute('aria-pressed', String(!off.has(level)));
        apply();
      });
      return button;
    }

    const all = data.findings;
    if (!all.length) {
      $('q-findings').append(empty('No finding. The changed code breaks no limit, and the review found nothing.'));
      return;
    }
    const off = new Set();
    const levels = ['Important', 'Nit', 'Good', 'Accepted'].filter((l) => l !== 'Accepted' || all.some((f) => f.status));
    const select = fileFilter(all);
    const cards = all.map((f) => ({ f, card: findingCard(f) }));
    const none = empty('No finding matches the filters.');
    none.hidden = true;
    const isHidden = (f) => off.has(group(f)) || (select.value !== '' && select.value !== f.file);
    const apply = () => {
      for (const { f, card } of cards) card.hidden = isHidden(f);
      none.hidden = cards.some(({ card }) => !card.hidden);
    };
    select.addEventListener('change', apply);
    $('q-filters').append(...levels.map((level) => levelFilter(level, all, off, apply)), select);
    $('q-findings').append(...cards.map((c) => c.card), none);
  }

  // ---------- trend ----------
  function trend() {
    // In the order of the commits. Two runs of one commit stay in the order of the builds.
    const trendRuns = () => data.history.filter((r) => r.score !== null).map((r, i) => ({ r, i })).sort((a, b) => commitOf(a.r) - commitOf(b.r) || a.i - b.i).map(({ r }) => r);
    const commitWhen = (r) => commitOf(r).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' });
    const W = 720, H = 254, L = 36, R = 16, T = 12, B = 48;
    const trendX = (i, n) => (n === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (n - 1));
    const trendY = (v) => T + ((100 - v) * (H - T - B)) / 100;
    const level = (v, cls) => s('line', { class: cls, x1: L, x2: W - R, y1: trendY(v), y2: trendY(v) });
    const trendGrid = () => [0, 25, 50, 75, 100].flatMap((v) => [
      level(v, v ? 'q-grid' : 'q-axis'), s('text', { x: L - 8, y: trendY(v) + 4, 'text-anchor': 'end', text: String(v) })]);
    const trendGoal = () => [
      level(data.healthy, 'q-goal'), s('text', { x: W - R, y: trendY(data.healthy) - 5, 'text-anchor': 'end', text: 'healthy' })];
    const trendLine = (runs) => (runs.length > 1 ? [s('polyline', { class: 'q-line', points: runs.map((r, i) => `${trendX(i, runs.length)},${trendY(r.score)}`).join(' ') })] : []);
    // The colour of a point is its own change from the point before it, so a line that goes up is green.
    function trendPoint(r, i, runs) {
      const gain = i ? r.score - runs[i - 1].score : 0;
      const from = i ? `, ${signed(gain)} from the point before` : '';
      return s('circle', { class: `q-point ${i ? gainClass(gain) : 'q-new'}`, cx: trendX(i, runs.length), cy: trendY(r.score), r: 5 },
        s('title', { text: `${sha(r)}, commit of ${commitWhen(r)}: ${r.score}${from} (${r.direction} from the base), ${r.important} Important, ${r.nit} Nit. Report built ${when(r)}.` }));
    }
    function trendAnchor(i, n) {
      if (n > 1 && i === 0) return 'start';
      return n > 1 && i === n - 1 ? 'end' : 'middle';
    }
    // The label of a point: the commit, and below it the commit date (the time, when all commits are of one day).
    function stampOf(runs) {
      const day = (r) => commitOf(r).toDateString();
      return runs.every((r) => day(r) === day(runs[0]))
        ? (r) => commitOf(r).toLocaleTimeString(undefined, { timeStyle: 'short' })
        : (r) => commitOf(r).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
    function trendPoints(runs) {
      const last = runs.length - 1, step = Math.ceil(runs.length / 8), stamp = stampOf(runs);
      return runs.flatMap((r, i) => {
        const point = trendPoint(r, i, runs);
        // The last point always has its label: the label of a point near it would be under it.
        if (i !== last && (i % step !== 0 || last - i < step)) return [point];
        const text = (y, t) => s('text', { x: trendX(i, runs.length), y, 'text-anchor': trendAnchor(i, runs.length), text: t });
        return [point, text(H - 24, sha(r)), text(H - 10, stamp(r))];
      });
    }
    const num = (n) => el('td', { class: 'num', text: String(n) });
    const trendRow = (r) => el('tr', {},
      el('td', {}, el('code', { text: sha(r) })), el('td', { text: commitWhen(r) }), el('td', {}, r.id ? el('a', { href: `../${r.id}/index.html`, text: when(r) }) : when(r)), num(r.score),
      el('td', {}, pill(r.direction)), num(r.important), num(r.nit));
    const trendTable = (runs) => el('div', { class: 'table-wrap', tabindex: '0' }, el('table', {},
      el('thead', {}, el('tr', {}, ...['Commit', 'Commit date', 'Report built', 'Health', 'From the base', 'Important', 'Nit'].map((t) => el('th', { text: t })))),
      el('tbody', {}, ...runs.slice(-10).reverse().map(trendRow))));

    const fig = $('q-trend');
    const runs = trendRuns();
    if (!runs.length) {
      fig.append(empty('No run of this branch has a score.'));
      return;
    }
    fig.append(
      s('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Health of ${count(runs.length, 'run')}: ${runs.map((r) => r.score).join(', ')}` },
        ...trendGrid(), ...trendGoal(), ...trendLine(runs), ...trendPoints(runs)),
      el('figcaption', { text: runs.length === 1 ? 'One run. The trend starts with the next run of this report.' : 'Each point is one run, in the order of the commits. The label is the commit and its date. The colour of a point is its change from the point before it: green is up, red is down, yellow is no change. Hold the pointer on a point for its numbers.' }),
      trendTable(runs));
  }

  // ---------- coupling graph ----------
  const change = (p) => (p.before === null || p.before === p.after ? String(p.after) : `${p.before} → ${p.after}`);
  const gone = (p) => (p.before === null ? 'n/a' : `${p.before} → removed`);
  const ratio = (p) => (p.after === null ? gone(p) : change(p));
  const noGraph = (c) => (c ? 'The changed modules have no import in the project and no importer.' : 'The coupling was not measured for this change. See "Not measured".');
  function graph() {
    const c = m.coupling;
    const MAX = 14, GAP = 46, T = 34, RAD = 9;
    const X = [250, 430, 610];
    const LABEL = [{ dx: -16, dy: 4, anchor: 'end' }, { dx: 0, dy: -15, anchor: 'middle' }, { dx: 16, dy: 4, anchor: 'start' }];
    const lines = [];
    const groups = new Map();
    // The importers of a changed module, the changed modules, and the modules that they import.
    // The modules with the most imports come first, so the limit of each column cuts the lone ones.
    function columns() {
      const degree = (n) => c.edges.filter((e) => e.from === n.id || e.to === n.id).length;
      const changed = c.nodes.filter((n) => n.changed).sort((a, b) => degree(b) - degree(a));
      const others = c.nodes.filter((n) => !n.changed);
      const imports = (n) => c.edges.some((e) => e.from === n.id && changed.some((x) => x.id === e.to));
      return [others.filter(imports), changed, others.filter((n) => !imports(n))];
    }
    function placesOf(cols, rows) {
      const top = (col) => T + GAP / 2 + ((rows - col.length) * GAP) / 2;
      return new Map(cols.flatMap((col, ci) => col.map((n, i) => [n.id, { x: X[ci], y: top(col) + i * GAP, col: ci }])));
    }
    function edge(e, a, b) {
      const same = a.col === b.col;
      const dir = same ? -1 : Math.sign(b.x - a.x);
      const out = same ? 1 : dir;
      const x1 = a.x + out * RAD, x2 = b.x - dir * (RAD + 7);
      const bend = same ? 70 + Math.abs(b.y - a.y) / 4 : Math.abs(x2 - x1) / 2;
      const path = s('path', { class: `q-edge ${e.state}`, d: `M${x1},${a.y} C${x1 + out * bend},${a.y} ${x2 - dir * bend},${b.y} ${x2},${b.y}` }, s('title', { text: `${e.from} imports ${e.to} (${e.state})` }));
      const tip = s('polygon', { class: `q-head ${e.state}`, points: `${x2 + dir * 7},${b.y} ${x2},${b.y - 4} ${x2},${b.y + 4}` });
      return [path, tip];
    }
    function edges(pos) {
      for (const e of c.edges) {
        const a = pos.get(e.from), b = pos.get(e.to);
        if (a && b) lines.push({ e, parts: edge(e, a, b) });
      }
      return lines.flatMap((l) => l.parts);
    }
    function fact(name, p, lower) {
      const dd = el('dd');
      if (p.after === null) dd.append(el('span', { class: 'q-na', text: ratio(p) }));
      else dd.append(...(lower && p.before !== null ? [el('span', { class: `q-dot ${gainClass(p.before - p.after)}` })] : []), ratio(p));
      return el('div', {}, el('dt', { text: name }), dd);
    }
    function pick(n) {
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
    }
    function node(n, p, name) {
      const at = LABEL[p.col];
      const g = s('g', { class: `q-node${n.changed ? ' changed' : ''}`, tabindex: 0, role: 'button', 'aria-pressed': 'false', 'aria-label': `${n.id}: ${n.ce.after ?? 0} imports out, ${n.ca.after ?? 0} imports in` },
        s('circle', { cx: p.x, cy: p.y, r: RAD }),
        s('text', { x: p.x + at.dx, y: p.y + at.dy, 'text-anchor': at.anchor, text: name }),
        s('title', { text: n.id }));
      groups.set(n.id, g);
      return g;
    }
    function drawing(all) {
      const cols = all.map((col) => col.slice(0, MAX));
      const rows = Math.max(...cols.map((col) => col.length), 1);
      const height = T + rows * GAP + 26;
      const pos = placesOf(cols, rows);
      const names = short(c.nodes.map((n) => n.id));
      const nameOf = new Map(c.nodes.map((n, i) => [n.id, names[i]]));
      const title = (text, i, y) => s('text', { x: X[i], y, 'text-anchor': 'middle', text });
      return s('svg', { viewBox: `0 0 860 ${height}`, role: 'group', 'aria-label': 'Coupling graph of the changed modules' },
        ...['Imports a changed module', 'Changed', 'Imported by a changed module'].map((t, i) => title(t, i, 14)),
        ...edges(pos),
        ...cols.flat().map((n) => node(n, pos.get(n.id), nameOf.get(n.id))),
        ...all.map((col, i) => (col.length > MAX ? title(`and ${col.length - MAX} more`, i, height - 8) : null)));
    }
    const key = (cls, text) => el('span', {}, s('svg', { viewBox: '0 0 34 10' }, s('path', { class: `q-edge ${cls}`, d: 'M1,5 L33,5' })), text);

    if (!c || !c.nodes.length) {
      $('q-graph').append(empty(noGraph(c)));
      return;
    }
    const cols = columns();
    const svg = drawing(cols);
    const select = (n) => { svg.classList.add('picked'); pick(n); };
    groups.forEach((g, id) => {
      const n = c.nodes.find((x) => x.id === id);
      g.addEventListener('click', () => select(n));
      g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); select(n); } });
    });
    $('q-graph').append(svg, el('figcaption', { class: 'q-legend' }, key('added', 'New import'), key('kept', 'Import with no change'), key('removed', 'Removed import')));
    if (cols[1][0]) select(cols[1][0]);
  }

  // ---------- Markdown ----------
  // The Markdown view of the page (base.js) cannot read a drawn graph: it gets the coupling graph
  // as a Mermaid flowchart, with the numbers of each module. The module that is picked is in it.
  function graphMarkdown() {
    const c = m.coupling;
    if (!c || !c.nodes.length) return noGraph(c);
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
