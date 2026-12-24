/* PRD and ADR runtime. `skillsaw prd build` and `skillsaw adr build` inline this file after Mermaid and base.js.
   base.js makes the brand bar, the theme toggle and the contents rail. This file makes each
   <figure class="uml"> an interactive diagram: pan, zoom, full screen, an explanation for each element,
   a Current / Proposed toggle, diff colours and sequence steps. It also shows the facts of the work items.
   Markup contract: skills/prd/reference/diagrams.md */
(() => {
  'use strict';

  const root = document.documentElement;
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

  // ---------- colours ----------
  function colourSection() {
    // Resolve a CSS token to #rrggbb: Mermaid's colour maths and classDef syntax both reject `rgb(a b c)`.
    const probe = document.createElement('span');
    function token(name) {
      probe.style.color = `var(${name})`;
      if (!probe.isConnected) document.body.appendChild(probe);
      const m = getComputedStyle(probe).color.match(/\d+(\.\d+)?/g) || ['0', '0', '0'];
      return '#' + m.slice(0, 3).map((n) => Math.round(+n).toString(16).padStart(2, '0')).join('');
    }
    const isDark = () =>
      root.dataset.theme === 'dark' || (root.dataset.theme !== 'light' && matchMedia('(prefers-color-scheme: dark)').matches);

    function mermaidConfig() {
      const font = getComputedStyle(root).getPropertyValue('--font-sans').trim();
      return {
        startOnLoad: false,
        securityLevel: 'strict',
        theme: 'base',
        fontFamily: font,
        sequence: { mirrorActors: true }, // participant boxes at the top and bottom of every lifeline
        themeVariables: {
          darkMode: isDark(),
          fontFamily: font,
          fontSize: '14px',
          background: token('--surface-2'),
          primaryColor: token('--surface'),
          primaryTextColor: token('--ink'),
          primaryBorderColor: token('--accent'),
          secondaryColor: token('--accent-soft'),
          tertiaryColor: token('--surface-2'),
          lineColor: token('--muted'),
          textColor: token('--text'),
          edgeLabelBackground: token('--surface'),
          noteBkgColor: token('--warn-bg'),
          noteTextColor: token('--ink'),
          noteBorderColor: token('--warn'),
        },
      };
    }

    return { token, mermaidConfig };
  }
  const { token, mermaidConfig } = colourSection();

  // ---------- diagrams ----------
  const DIFF = ['added', 'changed', 'removed'];
  // Diagram types whose every element must carry an explanation (the same list as EXTRACTORS in src/prd/diagrams.ts).
  const ENFORCED = /^(flowchart|graph|classDiagram|erDiagram|stateDiagram(-v2)?|sequenceDiagram|gantt)$/;

  function dedent(text) {
    const lines = text.replace(/^\s*\n/, '').replace(/\s+$/, '').split('\n');
    const pad = Math.min(...lines.filter((l) => l.trim()).map((l) => l.match(/^\s*/)[0].length));
    return lines.map((l) => l.slice(pad)).join('\n');
  }

  // Give `:::added` / `class X changed` real colours from the theme, unless the author defined them.
  function withDiffClasses(code) {
    const used = DIFF.filter((c) => new RegExp(`(:::${c}\\b)|(^\\s*class\\s+.+\\s${c}\\s*;?$)|(cssClass\\s+.+\\s${c}\\b)`, 'm').test(code));
    if (!used.length) return { code, used };
    if (!DIFF_TYPES.test(code)) return { code, used: [] }; // no classDef support, so no colours to put in the legend
    const colours = {
      added: [token('--ok-bg'), token('--ok'), ''],
      changed: [token('--warn-bg'), token('--warn'), ''],
      removed: [token('--bad-bg'), token('--bad'), ',stroke-dasharray:5 4'],
    };
    const defs = used
      .filter((c) => !new RegExp(`classDef\\s+${c}\\b`).test(code))
      .map((c) => `  classDef ${c} fill:${colours[c][0]},stroke:${colours[c][1]},stroke-width:2px${colours[c][2]}`)
      .join('\n');
    return { code: defs ? code.replace(DIFF_TYPES, (line) => `${line}\n${defs}`) : code, used };
  }


  // ---------- sources ----------
  // skillsaw:pure
  // The declaration line of a diagram type that takes classDef diff colours. The word must end at whitespace or the
  // line's end, so a `flowchart:` key inside Mermaid's YAML front matter is not mistaken for it.
  const DIFF_TYPES = /^\s*(flowchart|graph|stateDiagram(-v2)?|classDiagram)(?=\s|$).*$/m;

  // Pure helpers, tested by tests/prd/diagrams.test.ts: keep them free of the DOM.

  // The source with no YAML front matter: `title: One` there is not a class with a member.
  const withoutFrontMatter = (code) => code.replace(/^\s*---[\s\S]*?\n\s*---\s*\n/, '');

  // ER and class diagrams: Mermaid's ER diagrams take no diff classes and class-diagram classes don't colour
  // reliably, so compare the two sources. An element only in the proposed source is added, one whose body
  // (attributes or members) differs is changed, one only in the current source is removed.
  const WORD = '[A-Za-z_][\\w-]*';
  const CLASS_LINK = '(?:<\\|--|\\*--|o--|-->|--\\*|--o|--\\|>|--|\\.\\.>|\\.\\.\\|>|<\\.\\.|\\.\\.)';
  const matches = (code, re) => code.matchAll(new RegExp(re, 'gm'));
  const oneLine = (body) => body.trim().split(/\s+/).join(' ');
  function erParts(code, add) {
    for (const m of matches(code, `^\\s*(${WORD})\\s+[|}{o.\\-]+\\s+(${WORD})\\s*:`)) { add(m[1]); add(m[2]); }
    for (const m of matches(code, `^\\s*(${WORD})(?:\\[[^\\]]*\\])?\\s*\\{([^}]*)\\}`)) add(m[1], oneLine(m[2]));
  }
  function classParts(code, add) {
    for (const m of matches(code, `^\\s*class\\s+(${WORD})(?:\\s*\\{([^}]*)\\})?`)) add(m[1], m[2] == null ? null : oneLine(m[2]));
    for (const m of matches(code, `^\\s*(${WORD})\\s*:\\s*(.+)$`)) add(m[1], m[2].trim());
    for (const m of matches(code, `^\\s*(${WORD})\\s*(?:"[^"]*"\\s*)?${CLASS_LINK}\\s*(?:"[^"]*"\\s*)?(${WORD})`)) { add(m[1]); add(m[2]); }
  }
  // The names in a source, and the body of each name that has one.
  function diagramParts(type, source) {
    const code = withoutFrontMatter(source);
    const names = new Set();
    const bodies = new Map();
    const add = (n, line) => {
      names.add(n);
      if (line != null) bodies.set(n, [bodies.get(n), line].filter(Boolean).join(' '));
    };
    if (type === 'erDiagram') erParts(code, add);
    else {
      classParts(code, add);
      names.delete('class');
      names.delete('cssClass');
    }
    return { names, bodies };
  }
  function diagramDiff(type, current, proposed) {
    const c = diagramParts(type, current);
    const p = diagramParts(type, proposed);
    const isChanged = (n) => c.names.has(n) && (c.bodies.get(n) || '') !== (p.bodies.get(n) || '');
    return {
      added: [...p.names].filter((n) => !c.names.has(n)),
      changed: [...p.names].filter(isChanged),
      removed: [...c.names].filter((n) => !p.names.has(n)),
    };
  }

  // Work items as a Mermaid gantt: one section per team, each bar as long as its days, starting after
  // the items it depends on. The dates are arbitrary; the page hides the axis because a PRD has no schedule.
  const ganttLabel = (t) => t.replace(/[:;#]/g, ' -').replace(/\s+/g, ' ').trim();
  function workGantt(items) {
    const gid = (id) => id.toLowerCase().replace(/[^a-z0-9]/g, '');
    const teams = [...new Set(items.map((i) => i.team || 'Unassigned'))];
    // Bars are as long as their days, too short for titles: label them by id; hover and the cards carry the rest.
    const lines = [
      '---', 'config:', '  gantt:', '    barHeight: 22', '    barGap: 6', '    fontSize: 13', '    sectionFontSize: 13',
      '    leftPadding: 110', '    rightPadding: 40', '    topPadding: 36', '    useWidth: 1100', '---',
      'gantt', '  dateFormat YYYY-MM-DD', '  axisFormat %d', '  todayMarker off',
    ];
    teams.forEach((team) => {
      lines.push(`  section ${ganttLabel(team)}`);
      items.filter((i) => (i.team || 'Unassigned') === team).forEach((i) => {
        const start = i.depends.length ? `after ${i.depends.map(gid).join(' ')}` : '2026-01-05';
        lines.push(`  ${i.id} :${gid(i.id)}, ${start}, ${Math.max(1, +i.estimate || 0)}d`);
      });
    });
    return lines.join('\n');
  }
  // /skillsaw:pure

  // ---------- figure data ----------
  function dataSection() {
    // The key of a message in a sequence is its number.
    const isStep = (key) => /^\d+$/.test(key);
    function sourcesOf(fig) {
      return [...fig.querySelectorAll('script[type="text/x-mermaid"]')].map((s) => ({
        state: s.dataset.state || 'current',
        code: dedent(s.textContent),
      }));
    }
    function detailsOf(fig) {
      const det = fig.querySelector('script.uml-details');
      try {
        return det ? JSON.parse(det.textContent) : {};
      } catch (e) {
        console.error(`skillsaw: ${fig.id} has invalid details JSON`, e);
        return {};
      }
    }

    // The name of a requirement on this page: its heading with no id.
    const reqName = (r) => document.getElementById(r)?.querySelector('h3')?.textContent.replace(r, '').trim() || '';
    function reqChip(r) {
      // In an ADR the requirement is in the linked PRD, so the link goes to that page.
      const prd = document.getElementById(r) ? '' : document.querySelector('dd[data-meta="prd"] a')?.getAttribute('href') || '';
      const name = reqName(r);
      return `<li><a href="${esc(prd)}#${esc(r)}"><code>${esc(r)}</code></a>${name ? ` ${esc(name)}` : ''}</li>`;
    }
    const textHtml = (body) => String(body || '').split(/\n{2,}/).filter(Boolean).map((p) => `<p>${esc(p)}</p>`).join('');
    function panelHtml(key, d, steps) {
      const line = (title) => `<div class="overline">${title}</div>`;
      const chips = (title, items) => (items.length ? `${line(title)}<ul class="chips">${items.join('')}</ul>` : '');
      const over = isStep(key) && steps ? line(`Step ${key} of ${steps}`) : '';
      return (
        `${over}<h4><span>${esc(d.title || key)}</span><button type="button" aria-label="Close details">Close</button></h4>` +
        (d.why ? `${line('Why')}<p class="why">${esc(d.why)}</p>` : '') +
        textHtml(d.body) +
        chips('Requirements', (d.reqs || []).map(reqChip)) +
        chips('Code', (d.paths || []).map((p) => `<li><code class="path">${esc(p)}</code></li>`))
      );
    }

    return { isStep, sourcesOf, detailsOf, reqName, panelHtml };
  }
  const { isStep, sourcesOf, detailsOf, reqName, panelHtml } = dataSection();

  // ---------- elements ----------
  function elementSection() {
    const messagesOf = (svg) => ({ lines: [...svg.querySelectorAll('.messageLine0, .messageLine1')], texts: [...svg.querySelectorAll('text.messageText')] });
    const FINDERS = new Map([
      ['flowchart', flowchartElements],
      ['graph', flowchartElements],
      ['classDiagram', (d, add) => nodeElements(d, add, 'classId')],
      ['erDiagram', (d, add) => nodeElements(d, add, 'entity')],
      ['stateDiagram', stateElements],
      ['gantt', ganttElements],
      ['sequenceDiagram', sequenceElements],
    ]);
    // Every element is clickable. Keys are the Mermaid id (participant label for sequences, "1", "2"... for
    // messages): the same keys that the check command needs in uml-details.
    function collectElements(d) {
      const out = new Map();
      const add = (key, el) => {
        if (!key || !el) return;
        if (!out.has(key)) out.set(key, []);
        out.get(key).push(el);
      };
      const find = FINDERS.get(d.type.startsWith('stateDiagram') ? 'stateDiagram' : d.type);
      if (find) find(d, add);
      Object.keys(d.details).forEach((key) => { if (!out.has(key)) addExplained(d, out, key); });
      return out;
    }
    // The id that the author gave: Mermaid puts the id of the render before it, and a kind and a number around it.
    function localId(d, g) {
      const pre = `${d.renderId}-`;
      return g.id.startsWith(pre) ? g.id.slice(pre.length) : g.id;
    }
    function idKey(d, g, kind) {
      return (localId(d, g).match(new RegExp(`^${kind}-(.+)-\\d+$`)) || [])[1];
    }
    function nodeElements(d, add, kind) {
      d.svg.querySelectorAll('g.node[id]').forEach((g) => add(idKey(d, g, kind), g));
    }
    function flowchartElements(d, add) {
      nodeElements(d, add, 'flowchart');
      d.svg.querySelectorAll('g.cluster[id]').forEach((g) => add(localId(d, g), g));
    }
    function stateElements(d, add) {
      const states = [...d.svg.querySelectorAll('g.node[id], g.statediagram-cluster[id]')].map((g) => [idKey(d, g, 'state'), g]).filter(([k]) => k);
      const names = new Set(states.map(([k]) => k));
      states.forEach(([k, g]) => {
        const m = k.match(/^(.+)_(start|end)$/);
        if (!(m && (m[1] === 'root' || names.has(m[1])))) add(k, g); // skip Mermaid's own [*] pseudo-states only
      });
    }
    function ganttElements(d, add) {
      // Each task's label is <id>-text next to its bar <id>; both open the task, keyed by its name.
      d.svg.querySelectorAll('text[id$="-text"]').forEach((tx) => {
        if (!/taskText/.test(tx.getAttribute('class') || '')) return;
        const key = tx.textContent.trim();
        add(key, tx);
        add(key, d.svg.querySelector(`#${CSS.escape(tx.id.slice(0, -'-text'.length))}`));
      });
      d.svg.querySelectorAll('text.sectionTitle').forEach((tx) => add(tx.textContent.trim(), tx));
    }
    function sequenceElements(d, add) {
      d.svg.querySelectorAll('text.actor').forEach((tx) => {
        const label = tx.textContent.trim();
        const g = tx.closest('g');
        add(d.aliases.get(label) || label, g && g.querySelectorAll('text').length <= 3 ? g : tx);
      });
      const { lines, texts } = messagesOf(d.svg);
      lines.forEach((l, i) => {
        add(String(i + 1), l);
        if (texts.length === lines.length) add(String(i + 1), texts[i]);
      });
    }
    // An explanation whose key is not the id of an element.
    function addExplained(d, out, key) {
      const id = d.aliases.get(key); // details keyed by a participant's label rather than its id
      if (id && out.has(id)) {
        out.set(key, out.get(id));
        out.delete(id);
        return;
      }
      if (ENFORCED.test(d.type)) return;
      // Gantt, C4, journey and the rest: only explained elements, found by id or visible label.
      const found = findTargets(d, key);
      if (found.length) out.set(key, found);
    }

    function findTargets(d, key) {
      const re = new RegExp(`(^|[-_])${escRe(key)}([-_]\\d+)*$`);
      let hits = [...d.svg.querySelectorAll('g[id]')].filter(
        (g) => re.test(g.id) && !g.closest('.edgeLabel, .edgeLabels, .edgePaths, .edgePath') && g !== d.svg.firstElementChild
      );
      if (!hits.length) hits = labelTargets(d, key);
      return [...new Set(hits)].filter((h) => !hits.some((o) => o !== h && o.contains(h)));
    }
    function labelTargets(d, key) {
      const has = (n) => n.textContent.trim() === key;
      const labels = [...d.svg.querySelectorAll('text, foreignObject span, foreignObject p')].filter(
        (n) => has(n) && ![...n.children].some((c) => has(c) && c.matches('span, p'))
      );
      return labels.map((n) => {
        const g = n.closest('g');
        return g && g.querySelectorAll('text, foreignObject').length <= 3 ? g : n;
      });
    }
    // One step for each message: its arrow and its label.
    function messageSteps(d) {
      const { lines, texts } = messagesOf(d.svg);
      if (texts.length !== lines.length) return lines.map((line) => ({ els: [line], label: '' }));
      return lines.map((line, i) => ({ els: [line, texts[i]], label: texts[i].textContent.trim() }));
    }

    return { collectElements, messageSteps };
  }
  const { collectElements, messageSteps } = elementSection();

  // ---------- figures ----------
  function figureSection() {
    let renderSeq = 0;
    let queue = Promise.resolve();
    const tip = document.createElement('div');
    tip.className = 'uml-tip';
    tip.hidden = true;

    class Diagram {
      constructor(fig) {
        this.fig = fig;
        this.sources = sourcesOf(fig);
        if (!this.sources.length) throw new Error('it has no <script type="text/x-mermaid"> source');
        this.details = detailsOf(fig);
        const wanted = fig.dataset.default;
        this.state = this.sources.some((s) => s.state === wanted) ? wanted : this.sources[0].state;
        this.k = 1; this.tx = 0; this.ty = 0; this.touched = false;
        this.step = 0; this.steps = []; this.all = true; // `all` is its own state: step n is also a real step
        this.build();
      }

      build() {
        const fig = this.fig;
        const cap = document.createElement('figcaption');
        cap.innerHTML = `<span class="uml-title">${esc(fig.dataset.title || '')}</span><div class="uml-bar"></div>`;
        const bar = cap.querySelector('.uml-bar');
        if (this.sources.length > 1) this.stateGroup = this.stateBar(bar);
        this.stepGroup = this.stepBar(bar);
        this.stepLabel = document.createElement('span');
        this.stepLabel.className = 'uml-step-label';
        this.stepLabel.hidden = true;
        bar.appendChild(this.stepLabel);
        this.zoomBar(bar);

        const body = document.createElement('div');
        body.className = 'uml-body';
        this.view = document.createElement('div');
        this.view.className = 'uml-view';
        this.view.tabIndex = 0;
        this.view.setAttribute('aria-label', `${fig.dataset.title || 'Diagram'}: drag to pan, plus and minus keys to zoom`);
        this.panel = document.createElement('aside');
        this.panel.className = 'uml-panel';
        this.panel.hidden = true;
        body.append(this.view, this.panel);
        this.legend = document.createElement('div');
        this.legend.className = 'uml-legend';
        fig.replaceChildren(cap, body, this.legend, ...fig.querySelectorAll('script'));
        this.bindView();
      }
      // A group of buttons in the bar. `onClick` gets the button that the reader clicks.
      group(bar, html, onClick) {
        const g = document.createElement('div');
        g.className = 'uml-group';
        g.innerHTML = html;
        bar.appendChild(g);
        g.addEventListener('click', (e) => {
          const b = e.target.closest('button');
          if (b) onClick(b);
        });
        return g;
      }
      stateBar(bar) {
        const name = (s) => (s === 'current' ? 'Current' : s === 'proposed' ? 'Proposed' : esc(s));
        const html = this.sources.map(({ state: s }) => `<button type="button" data-state="${esc(s)}">${name(s)}</button>`).join('');
        return this.group(bar, html, (b) => {
          if (b.dataset.state === this.state) return;
          this.state = b.dataset.state;
          this.touched = false;
          this.render();
        });
      }
      stepBar(bar) {
        const g = this.group(
          bar,
          '<button type="button" data-step="first" aria-label="First step">⏮</button><button type="button" data-step="prev" aria-label="Previous step">◀</button><button type="button" data-step="next" aria-label="Next step">▶</button><button type="button" data-step="all">All</button>',
          (b) => { if (this.steps.length) this.moveStep(b.dataset.step); }
        );
        g.hidden = true;
        return g;
      }
      zoomBar(bar) {
        this.group(
          bar,
          '<button type="button" data-z="out" aria-label="Zoom out">−</button><button type="button" data-z="fit">Fit</button><button type="button" data-z="in" aria-label="Zoom in">+</button><button type="button" data-z="full" aria-label="Toggle fullscreen">⛶</button>',
          (b) => {
            if (b.dataset.z === 'in') this.zoomCenter(1.25);
            if (b.dataset.z === 'out') this.zoomCenter(0.8);
            if (b.dataset.z === 'fit') this.reset();
            if (b.dataset.z === 'full') this.toggleFull();
          }
        );
      }

      render() {
        queue = queue.then(() => this.renderNow()).catch((e) => console.error(`skillsaw: ${this.fig.id} failed to render`, e));
        return queue;
      }

      async renderNow() {
        const src = this.sources.find((s) => s.state === this.state);
        if (this.stateGroup) this.stateGroup.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.state === this.state)));
        const { code, used } = withDiffClasses(src.code);
        this.renderId = `uml-svg-${++renderSeq}`;
        this.type = this.typeOf(code);
        // participant id -> label, so details can be keyed by either
        this.aliases = new Map([...code.matchAll(/^\s*(?:participant|actor)\s+(\S+)\s+as\s+(.+)$/gm)].map((m) => [m[2].trim(), m[1]]));
        try {
          const { svg } = await mermaid.render(this.renderId, code);
          this.view.innerHTML = svg;
        } catch (e) {
          this.showError(e);
          return;
        }
        this.svg = this.view.querySelector('svg');
        this.measure();
        this.isSequence = /^\s*sequenceDiagram\b/m.test(code);
        this.bindNodes();
        this.setupSteps();
        this.renderLegend([...new Set([...used, ...this.markDiff()])]);
        if (!this.touched) this.fit(); else this.apply();
        // Re-apply the selection only now that steps and layout belong to this render. Steps reset to All.
        if (this.canSelectAgain()) this.select(this.selected);
        else this.panel.hidden = true;
      }
      typeOf(code) {
        const first = withoutFrontMatter(code).split('\n').map((l) => l.trim()).find((l) => l && !l.startsWith('%%')) || '';
        return (first.match(/^[\w-]+/) || [''])[0];
      }
      showError(e) {
        this.view.innerHTML = `<div class="uml-error">This diagram did not render. Mermaid said:\n${esc(e.message || e)}</div>`;
        this.svg = null;
        document.querySelectorAll(`#d${this.renderId}, #${this.renderId}`).forEach((n) => n.remove());
        // The previous render's elements are gone: drop its steps, hits, panel and legend so nothing points at them.
        this.hits = new Map();
        this.steps = [];
        this.stepGroup.hidden = this.stepLabel.hidden = this.panel.hidden = true;
        this.legend.replaceChildren();
      }
      measure() {
        const vb = this.svg.viewBox.baseVal;
        this.w = vb && vb.width ? vb.width : this.svg.getBBox().width;
        this.h = vb && vb.height ? vb.height : this.svg.getBBox().height;
        this.svg.setAttribute('width', this.w);
        this.svg.setAttribute('height', this.h);
        this.svg.style.maxWidth = 'none';
      }
      canSelectAgain() {
        return this.selected && this.hits.has(this.selected) && !isStep(this.selected);
      }

      // Colour ER entities and classes by comparing this figure's current and proposed sources (see diagramDiff).
      markDiff() {
        const cur = this.sources.find((s) => s.state === 'current');
        const prop = this.sources.find((s) => s.state === 'proposed');
        if (!['erDiagram', 'classDiagram'].includes(this.type) || !cur || !prop) return [];
        const d = diagramDiff(this.type, cur.code, prop.code);
        const marks = this.state === 'proposed' ? { added: d.added, changed: d.changed } : { removed: d.removed };
        return Object.entries(marks).filter(([kind, names]) => {
          names.forEach((n) => (this.hits.get(n) || []).forEach((el) => el.classList.add(`uml-diff-${kind}`)));
          return names.some((n) => this.hits.has(n));
        }).map(([kind]) => kind);
      }

      renderLegend(used) {
        const items = used.map((c) => `<span class="${c}">${c[0].toUpperCase() + c.slice(1)}</span>`);
        if (this.hits.size) items.push('<span class="linked">Click any element for its explanation</span>');
        const missing = [...this.hits.keys()].filter((k) => !this.details[k]).length;
        if (missing) items.push(`<span class="missing">${missing} element${missing > 1 ? 's' : ''} without an explanation</span>`);
        this.legend.innerHTML = `${items.join('')}<em class="uml-hint">Double-click to expand · drag to pan · ⌘/Ctrl + scroll to zoom</em>`;
      }

      // ----- pan / zoom -----
      fit() {
        if (!this.svg) return;
        const full = this.isFull();
        const vw = this.view.clientWidth || this.fig.clientWidth;
        if (full) this.view.style.height = '';
        // Inline: fit both the width and the screen height (less the toolbar and legend), never upscaling, so the
        // whole diagram is visible at rest. Fullscreen: fill the screen, up to 3x.
        this.k = Math.min(full ? 3 : 1, vw / this.w, this.maxHeight(full) / this.h);
        this.minK = Math.min(0.2, this.k); // a huge diagram fits below 0.2; zooming out must never enlarge it
        if (!full) this.view.style.height = `${Math.max(160, this.h * this.k)}px`;
        const vh = this.view.clientHeight;
        this.tx = (vw - this.w * this.k) / 2;
        this.ty = Math.max(0, (vh - this.h * this.k) / 2);
        this.apply();
      }
      maxHeight(full) {
        const chrome = this.fig.offsetHeight - this.view.offsetHeight - (this.panel.hidden ? 0 : this.panel.offsetHeight);
        return full ? this.view.clientHeight : Math.max(200, window.innerHeight - chrome - 32);
      }
      isFull() {
        return this.fig.classList.contains('is-full');
      }
      // The whole diagram again, as at the start.
      reset() {
        this.touched = false;
        this.fit();
      }
      zoomCenter(factor) {
        const r = this.view.getBoundingClientRect();
        this.zoomAt(factor, r.width / 2, r.height / 2);
      }
      apply() {
        if (this.svg) this.svg.style.transform = `translate(${this.tx}px, ${this.ty}px) scale(${this.k})`;
      }
      zoomAt(factor, cx, cy) {
        const k = clamp(this.k * factor, this.minK ?? 0.2, 6);
        this.tx = cx - (cx - this.tx) * (k / this.k);
        this.ty = cy - (cy - this.ty) * (k / this.k);
        this.k = k;
        this.touched = true;
        this.apply();
      }
      pan(dx, dy) {
        this.tx += dx;
        this.ty += dy;
        this.touched = true;
        this.apply();
      }
      toggleFull(force) {
        const on = force ?? !this.isFull();
        this.fig.classList.toggle('is-full', on);
        document.body.style.overflow = on ? 'hidden' : '';
        this.touched = false;
        requestAnimationFrame(() => this.fit());
        if (on) {
          this.returnFocus = document.activeElement;
          this.view.focus();
        } else {
          this.endSteps();
          this.returnFocus?.focus({ preventScroll: true }); // preventScroll: a requirement link may have just jumped
          this.returnFocus = null;
        }
      }

      // Fullscreen is modal: Tab wraps within the diagram instead of reaching the page hidden underneath.
      trapFocus(e) {
        if (e.key !== 'Tab' || !this.isFull()) return;
        const items = [...this.fig.querySelectorAll('button, a[href], [tabindex]:not([tabindex="-1"])')].filter(
          (n) => !n.disabled && n.getClientRects().length
        );
        if (e.shiftKey) items.reverse();
        if (items.length && document.activeElement !== items.at(-1)) return;
        e.preventDefault();
        items[0]?.focus();
      }

      // Leaving a step-through (closing its panel or fullscreen) returns the diagram to All, undimmed.
      endSteps() {
        if (this.steps.length < 2 || this.all) return;
        this.all = true;
        this.step = this.steps.length;
        this.showStep();
      }

      // Light up every piece of one element (a message's arrow and label together), dimmed or not.
      hover(key, on) {
        (this.hits.get(key) || []).forEach((n) => n.classList.toggle('uml-hover', on));
      }

      bindView() {
        const v = this.view;
        this.bindDrag();
        v.addEventListener('dblclick', (e) => {
          e.preventDefault();
          this.toggleFull();
        });
        v.addEventListener('wheel', (e) => this.onWheel(e), { passive: false });
        v.addEventListener('keydown', (e) => this.onKey(e));
        this.fig.addEventListener('keydown', (e) => this.trapFocus(e));
        if ('ResizeObserver' in window) new ResizeObserver(() => { if (!this.touched) this.fit(); }).observe(this.view);
      }
      bindDrag() {
        const v = this.view;
        let start = null;
        v.addEventListener('pointerdown', (e) => {
          this.suppressClick = false; // a captured drag's click lands on the view, so a stale flag must not eat this one
          if (e.button !== 0) return;
          start = { x: e.clientX, y: e.clientY, tx: this.tx, ty: this.ty, id: e.pointerId, moved: false };
        });
        v.addEventListener('pointermove', (e) => {
          if (!start || e.pointerId !== start.id) return;
          if (e.buttons) this.drag(e, start);
          else start = null; // the button went up outside the view
        });
        const end = () => {
          if (start && start.moved) this.suppressClick = true;
          start = null;
          v.classList.remove('dragging');
        };
        v.addEventListener('pointerup', end);
        v.addEventListener('pointercancel', end);
      }
      drag(e, start) {
        const dx = e.clientX - start.x;
        const dy = e.clientY - start.y;
        if (!start.moved && Math.hypot(dx, dy) < 4) return;
        if (!start.moved) { start.moved = true; this.view.setPointerCapture(e.pointerId); this.view.classList.add('dragging'); }
        this.tx = start.tx + dx;
        this.ty = start.ty + dy;
        this.touched = true;
        this.apply();
      }
      onWheel(e) {
        const zoom = e.ctrlKey || e.metaKey;
        if (!zoom && !this.isFull()) return;
        e.preventDefault();
        const r = this.view.getBoundingClientRect();
        if (zoom) this.zoomAt(Math.exp(-e.deltaY * 0.0025), e.clientX - r.left, e.clientY - r.top);
        else this.pan(-e.deltaX, -e.deltaY);
      }
      onKey(e) {
        const keys = new Map([
          ['+', () => this.zoomCenter(1.25)],
          ['=', () => this.zoomCenter(1.25)],
          ['-', () => this.zoomCenter(0.8)],
          ['0', () => this.reset()],
          ['ArrowLeft', () => this.pan(40, 0)],
          ['ArrowRight', () => this.pan(-40, 0)],
          ['ArrowUp', () => this.pan(0, 40)],
          ['ArrowDown', () => this.pan(0, -40)],
          ['Escape', () => this.isFull() && this.toggleFull(false)],
        ]);
        if (e.target.closest('.uml-hit') && e.key === 'Enter') return;
        if (keys.has(e.key)) { e.preventDefault(); keys.get(e.key)(); }
      }

      // ----- explanations on hover / click -----
      // The explanation for a key, or a visible placeholder telling the author what to add.
      info(key) {
        if (this.details[key]) return this.details[key];
        const name = isStep(key) ? `Step ${key}` : key;
        return { title: name, summary: 'No explanation yet.', body: `Add "${key}" to this figure's uml-details.`, missing: true };
      }

      bindNodes() {
        this.hits = collectElements(this);
        this.hits.forEach((targets, key) => targets.forEach((t) => this.markHit(t, key)));
        const missing = [...this.hits.keys()].filter((k) => !this.details[k]);
        if (missing.length) console.warn(`skillsaw: ${this.fig.id} (${this.state}) has no explanation for: ${missing.join(', ')}`);
        const hitOf = (e) => e.target.closest && e.target.closest('.uml-hit');
        this.bindTip(hitOf);
        this.svg.addEventListener('click', (e) => {
          if (this.suppressClick) { this.suppressClick = false; return; }
          const h = hitOf(e);
          if (h) this.select(h.dataset.umlKey);
        });
        this.svg.addEventListener('keydown', (e) => {
          const h = hitOf(e);
          if (h && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); this.select(h.dataset.umlKey); }
        });
      }
      markHit(t, key) {
        const d = this.info(key);
        t.classList.add('uml-hit');
        t.classList.toggle('uml-missing', !!d.missing);
        t.dataset.umlKey = key;
        t.setAttribute('tabindex', '0');
        t.setAttribute('role', 'button');
        t.setAttribute('aria-label', d.title || key);
      }
      bindTip(hitOf) {
        const svg = this.svg;
        svg.addEventListener('pointerover', (e) => {
          const h = hitOf(e);
          if (!h) return;
          const d = this.info(h.dataset.umlKey);
          this.hover(h.dataset.umlKey, true);
          tip.innerHTML = `<b>${esc(d.title || h.dataset.umlKey)}</b>${d.summary ? esc(d.summary) : ''}`;
          tip.hidden = false;
        });
        svg.addEventListener('pointermove', (e) => {
          if (tip.hidden) return;
          tip.style.left = `${Math.min(e.clientX + 14, window.innerWidth - 300)}px`;
          tip.style.top = `${e.clientY + 14}px`;
        });
        svg.addEventListener('pointerout', (e) => {
          const h = hitOf(e);
          if (!h || h.contains(e.relatedTarget)) return;
          tip.hidden = true;
          this.hover(h.dataset.umlKey, false);
        });
      }

      select(key, fromStep = false) {
        // Clicking a message moves the step-through to it.
        if (!fromStep && isStep(key) && this.steps.length > 1) {
          this.step = +key;
          this.all = false;
          this.showStep();
          return;
        }
        this.selected = key;
        this.clearSelection();
        (this.hits.get(key) || []).forEach((n) => n.classList.add('uml-sel'));
        this.showPanel(key);
      }
      clearSelection() {
        this.svg.querySelectorAll('.uml-sel').forEach((n) => n.classList.remove('uml-sel'));
      }
      showPanel(key) {
        const d = this.info(key);
        this.panel.classList.toggle('is-missing', !!d.missing);
        this.panel.innerHTML = panelHtml(key, d, this.steps.length);
        this.panel.hidden = false;
        // A requirement link scrolls the page, so leave fullscreen first or the target stays under the overlay.
        this.panel.querySelectorAll('a[href^="#"]').forEach((link) =>
          link.addEventListener('click', () => { if (this.isFull()) this.toggleFull(false); })
        );
        this.panel.querySelector('button').addEventListener('click', () => this.closePanel());
      }
      closePanel() {
        // Hiding the focused Close button would drop focus to the body, where Tab escapes a fullscreen figure.
        if (this.panel.contains(document.activeElement)) this.view.focus({ preventScroll: true });
        this.panel.hidden = true;
        this.selected = null;
        this.clearSelection();
        this.endSteps();
      }

      // ----- sequence step-through -----
      setupSteps() {
        this.steps = this.isSequence ? messageSteps(this) : [];
        const on = this.steps.length > 1;
        this.stepGroup.hidden = !on;
        this.stepLabel.hidden = !on;
        this.step = this.steps.length;
        this.all = true;
        if (on) this.showStep();
      }
      moveStep(to) {
        const n = this.steps.length;
        const from = this.all ? 0 : this.step;
        this.all = to === 'all';
        if (this.all) this.step = n;
        else this.step = { first: 1, prev: Math.max(1, from - 1), next: Math.min(n, from + 1) }[to];
        this.showStep();
      }

      showStep() {
        const n = this.steps.length;
        this.steps.forEach((s, i) =>
          s.els.forEach((el) => {
            el.classList.toggle('uml-dim', !this.all && i >= this.step);
            el.classList.toggle('uml-now', !this.all && i === this.step - 1);
          })
        );
        const cur = this.steps[this.step - 1];
        this.stepLabel.textContent = !this.all ? `${this.step} / ${n}: ${cur.label}` : `${n} steps`;
        this.stepLabel.title = this.stepLabel.textContent;
        this.stepGroup.querySelector('[data-step="all"]').setAttribute('aria-pressed', String(this.all));
        if (!this.all) {
          this.reveal(cur.els[0]);
          this.select(String(this.step), true); // the panel narrates each step
        }
      }

      // Keep the current message inside the viewport while stepping.
      reveal(el) {
        const v = this.view.getBoundingClientRect();
        const r = el.getBoundingClientRect();
        if (r.top >= v.top + 8 && r.bottom <= v.bottom - 8) return;
        this.ty += v.top + v.height / 2 - (r.top + r.height / 2);
        this.touched = true;
        this.apply();
      }
    }

    return { tip, Diagram };
  }
  const { tip, Diagram } = figureSection();

  // ---------- facts ----------
  // A space-separated data-* attribute (data-reqs, data-depends) as a list of ids.
  const words = (el, name) => (el.dataset[name] || '').split(/\s+/).filter(Boolean);
  const idLinks = (ids) => ids.map((r) => `<a href="#${esc(r)}"><code>${esc(r)}</code></a>`).join(' ');
  const fact = (name, html) => `<div><dt>${name}</dt><dd>${html}</dd></div>`;
  // The facts of a card are its footer. A card with a fold gets them in the fold.
  function addFacts(el, html) {
    (el.querySelector('.more-body') || el).insertAdjacentHTML('beforeend', `<dl class="work-meta">${html}</dl>`);
  }

  // ---------- work items ----------
  function workSection() {
    // The title of a card: the h3 with no id chip, status pill or points (cardTitle in src/core/html.ts).
    const isChip = (n) => n.classList && (n.classList.contains('work-id') || n.classList.contains('pts') || n.hasAttribute('data-status'));
    const cardTitle = (el) => [...el.querySelector('h3')?.childNodes || []].filter((n) => !isChip(n)).map((n) => n.textContent).join('').replace(/\s+/g, ' ').trim();
    // The estimate with its range (Kiln Tracker FR-5), and the words of a state category (FR-8).
    // src/markdown/page.ts has the same two functions.
    function estimateText(el) {
      const { estimate, estimateMin: min, estimateMax: max } = el.dataset;
      if (!estimate) return 'No estimate';
      return `${estimate} days${min && max ? ` (range ${min} to ${max})` : ''}`;
    }
    function stateText(state) {
      const text = state.replace(/-/g, ' ');
      return text.charAt(0).toUpperCase() + text.slice(1);
    }
    const daysOf = (el) => +el.dataset.estimate || 0;
    function issueLink(issue) {
      if (!/^https:\/\//.test(issue)) return '<span class="work-new">No issue yet</span>';
      return `<a href="${esc(issue)}">${esc(issue.split(/[?#]/)[0].split('/').filter(Boolean).pop() || 'Issue')}</a>`;
    }
    // The footer of a card, from its data-* attributes (the check command validates them).
    function workFacts(el) {
      const { state, team, issue } = el.dataset;
      // A card with a status pill shows its state there.
      const stateFact = state && !el.querySelector('[data-status]') ? fact('State', esc(stateText(state))) : '';
      addFacts(el, fact('Covers', idLinks(words(el, 'reqs'))) + fact('Depends on', idLinks(words(el, 'depends')) || 'None') +
        fact('Estimate', esc(estimateText(el))) + stateFact + fact('Team', esc(team || '')) + fact('Issue', issueLink(issue || '')));
    }
    function teamDetails(team, data) {
      const own = data.filter((d) => ganttLabel(d.team) === team);
      return {
        title: `${team}`,
        summary: `${own.length} item${own.length === 1 ? '' : 's'} · ${own.reduce((n, d) => n + d.estimate, 0)} days`,
        body: own.map((d) => `${d.id} ${d.title}`).join('\n\n'),
      };
    }
    function itemDetails(el) {
      const reqs = words(el, 'reqs');
      const deps = words(el, 'depends');
      const { estimate, team } = el.dataset;
      const covers = reqs.length ? `\n\nCovers: ${reqs.map((r) => `${r} ${reqName(r)}`.trim()).join('; ')}` : '';
      return {
        title: `${el.id} · ${cardTitle(el)}`,
        summary: `${estimate ? `${estimate} days` : 'No estimate'} · ${team || ''}${deps.length ? ` · after ${deps.join(', ')}` : ''}`,
        body: [...el.querySelectorAll(':scope > p')].map((p) => p.textContent.trim()).join('\n\n') + covers,
        reqs,
      };
    }
    // The explanations of the chart. Its elements are keyed by their visible task text and section name (see collectElements).
    function chartDetails(code, items, data) {
      const details = {};
      code.split('\n').forEach((line) => {
        const task = line.match(/^\s+(WI-\d+) :/);
        const section = line.match(/^\s+section (.+)$/);
        if (section) details[section[1]] = teamDetails(section[1], data);
        if (task) details[task[1]] = itemDetails(items.find((i) => i.id === task[1]));
      });
      return details;
    }
    function script(type, className, text) {
      const s = document.createElement('script');
      s.type = type;
      if (className) s.className = className;
      s.textContent = text;
      return s;
    }
    // Turns the empty figure.work-graph into a normal interactive diagram of the dependencies.
    function workGraph(fig, items) {
      const data = items.map((el) => ({ id: el.id, title: cardTitle(el), team: el.dataset.team || 'Unassigned', estimate: daysOf(el), depends: words(el, 'depends') }));
      const code = workGantt(data);
      const details = chartDetails(code, items, data);
      const points = data.reduce((n, d) => n + d.estimate, 0);
      fig.classList.add('uml');
      fig.dataset.title = `${fig.dataset.title || 'Work items'} · ${items.length} items · ${points} days · bar length is days`;
      fig.append(script('text/x-mermaid', '', code), script('application/json', 'uml-details', JSON.stringify(details)));
    }
    function buildWorkItems() {
      const items = [...document.querySelectorAll('article.work')];
      if (!items.length) return;
      items.forEach(workFacts);
      document.querySelectorAll('figure.work-graph').forEach((fig) => workGraph(fig, items));
    }

    return { buildWorkItems };
  }
  const { buildWorkItems } = workSection();

  // ---------- future work and research ----------
  // Spikes and stretch goals carry their facts as data-* attributes, like work items; show them as a footer.
  function futureFacts(el) {
    const { kind, timebox } = el.dataset;
    addFacts(el, fact('Kind', kind === 'spike' ? 'Spike' : 'Stretch goal') + (timebox ? fact('Time box', esc(timebox)) : '') +
      fact('Covers', idLinks(words(el, 'reqs')) || 'None') + fact('After', idLinks(words(el, 'depends')) || 'None'));
  }

  // ---------- start ----------
  function addError(fig, html) {
    fig.insertAdjacentHTML('beforeend', `<div class="uml-error">${html}</div>`);
  }
  // A figure with an error (for example no Mermaid source) shows its own error and does not stop the others.
  function diagramOf(f) {
    try {
      return [new Diagram(f)];
    } catch (e) {
      console.error(`skillsaw: ${f.id} could not be set up`, e);
      addError(f, `This diagram could not be set up: ${esc(e.message || e)}. Run the check command of skillsaw on this file.`);
      return [];
    }
  }
  function watchPage(diagrams) {
    const fit = (d) => { if (!d.touched) d.fit(); };
    window.addEventListener('resize', () => diagrams.forEach(fit));
    // A diagram in a closed fold has no width, so it fits again when its fold opens.
    document.addEventListener('toggle', (e) => {
      if (e.target.open) diagrams.filter((d) => e.target.contains(d.fig)).forEach(fit);
    }, true);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') diagrams.forEach((d) => d.isFull() && d.toggleFull(false));
    });
  }
  function start() {
    buildWorkItems();
    document.querySelectorAll('article.future').forEach(futureFacts);
    const figs = [...document.querySelectorAll('figure.uml')];
    if (!figs.length) return;
    document.body.appendChild(tip);
    if (!window.mermaid) {
      figs.forEach((f) => addError(f, 'Mermaid is missing. Run the build command of skillsaw on this file.'));
      return;
    }
    mermaid.initialize(mermaidConfig());
    const diagrams = figs.flatMap(diagramOf);
    diagrams.forEach((d) => d.render());
    watchPage(diagrams);
    // Mermaid gets its colours as values, so a theme change needs a new render.
    const rerender = () => {
      mermaid.initialize(mermaidConfig());
      diagrams.forEach((d) => d.render());
    };
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', rerender);
    document.addEventListener('skillsaw:theme', rerender);
    // Mermaid measures the labels with the web fonts, so it renders again when they arrive.
    if (document.fonts) document.fonts.ready.then(rerender);
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
