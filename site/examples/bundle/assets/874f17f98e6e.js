// The runtime of a walkthrough page. `skillsaw walkthrough build` inlines this file.
// It opens a screenshot in a lightbox, and it keeps the results of the test script in the
// browser (localStorage) so that the tester can export them or print them.
(() => {
  const wt = document.querySelector('[data-walkthrough]');
  if (!wt) return;

  lightbox();
  const player = wt.querySelector('.wt-player');
  if (player) video(player, wt.querySelector('.wt-video'));
  const test = wt.querySelector('.wt-test');
  if (test) results(test);

  // ---------- lightbox ----------
  function lightbox() {
    const box = document.createElement('dialog');
    box.className = 'wt-lightbox';
    document.body.append(box);
    box.addEventListener('click', () => box.close());
    wt.addEventListener('click', (e) => {
      const shot = e.target.closest('.wt-shot');
      if (!shot || !box.showModal) return;
      const img = shot.querySelector('img');
      // The image is made here, with its source: an image with no source is a broken image.
      const big = document.createElement('img');
      big.src = img.currentSrc || img.src;
      big.alt = img.alt;
      box.replaceChildren(big);
      box.showModal();
    });
  }

  // ---------- video ----------
  // The player has preload="none": it loads the MP4 only when the user plays it. Git does not keep
  // the MP4, so when it is not there, the note with the command replaces the player.
  function video(player, panel) {
    const videoTab = wt.querySelector('.tabs button[data-tab="video"]');
    const chapters = [...panel.querySelectorAll('.wt-chapters li')];
    const timeOf = (li) => Number(li.querySelector('button').dataset.at);
    player.addEventListener('error', () => {
      player.hidden = true;
      panel.querySelector('.wt-video-missing').hidden = false;
    });
    const play = (at) => {
      player.currentTime = at;
      const started = player.play();
      if (started) started.catch(() => {});
    };
    panel.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-at]');
      if (b) play(Number(b.dataset.at));
    });
    // The chapter of the current time is marked.
    player.addEventListener('timeupdate', () => {
      const now = player.currentTime;
      let on = -1;
      chapters.forEach((li, i) => { if (timeOf(li) <= now + 0.05) on = i; });
      chapters.forEach((li, i) => li.classList.toggle('on', i === on));
    });
    // "Play this step in the video" on a step of the help guide.
    wt.addEventListener('click', (e) => {
      const b = e.target.closest('.wt-play');
      if (!b) return;
      if (videoTab) videoTab.click();
      const li = chapters.find((c) => c.dataset.step === b.dataset.step);
      if (li) play(timeOf(li));
      panel.scrollIntoView({ block: 'start' });
    });
  }

  // ---------- results of the test script ----------
  function results(test) {
    const KEY = 'skillsaw-walkthrough:' + wt.dataset.walkthrough;
    const part = (name) => test.querySelector(`[data-wt="${name}"]`);
    const steps = [...test.querySelectorAll('.wt-step')];
    let state = saved() || { tester: '', steps: {} };
    const entry = (id) => (state.steps[id] ||= { result: '', note: '' });

    function saved() {
      try {
        const old = JSON.parse(localStorage.getItem(KEY));
        if (old && typeof old.steps === 'object' && old.steps) return { tester: String(old.tester || ''), steps: old.steps };
      } catch (e) {}
      return null;
    }
    const save = () => { try { localStorage.setItem(KEY, JSON.stringify(state)); } catch (e) {} };

    /** Shows the result and the note of one step. Returns its result. */
    function showStep(el) {
      const { result, note } = entry(el.dataset.step);
      el.dataset.result = result;
      el.querySelectorAll('input[type="radio"]').forEach((r) => { r.checked = r.value === result; });
      const field = el.querySelector('input[type="text"]');
      if (field.value !== note) field.value = note;
      return result;
    }

    function show() {
      const count = { pass: 0, fail: 0, blocked: 0 };
      for (const el of steps) {
        const result = showStep(el);
        if (result in count) count[result]++;
      }
      const done = count.pass + count.fail + count.blocked;
      part('count').textContent = `${done} of ${steps.length} steps done: ${count.pass} pass, ${count.fail} fail, ${count.blocked} blocked`;
      return count;
    }

    test.addEventListener('input', (e) => {
      const el = e.target.closest('.wt-step');
      if (e.target === part('tester')) state.tester = e.target.value;
      else if (!el) return;
      else if (e.target.type === 'radio') entry(el.dataset.step).result = e.target.value;
      else entry(el.dataset.step).note = e.target.value;
      save();
      show();
    });

    const text = (el, sel) => (el.querySelector(sel)?.textContent || '').replace(/\s+/g, ' ').trim();
    function report() {
      const count = show();
      return {
        walkthrough: wt.dataset.walkthrough,
        title: document.title,
        tester: state.tester,
        exported: new Date().toISOString(),
        summary: { ...count, open: steps.length - count.pass - count.fail - count.blocked },
        steps: steps.map((el, i) => ({
          n: i + 1,
          id: el.dataset.step,
          title: text(el, '.wt-title'),
          expected: text(el, '.wt-expected'),
          result: entry(el.dataset.step).result || 'open',
          note: entry(el.dataset.step).note,
        })),
      };
    }

    const name = () => `${wt.dataset.walkthrough}-results`;
    part('json').addEventListener('click', () => download(name() + '.json', 'application/json', JSON.stringify(report(), null, 2) + '\n'));
    part('text').addEventListener('click', () => download(name() + '.txt', 'text/plain', asText(report())));
    part('print').addEventListener('click', () => window.print());
    part('clear').addEventListener('click', () => {
      if (!window.confirm('Remove the result and the note of each step?')) return;
      state = { tester: state.tester, steps: {} };
      save();
      show();
    });

    part('tester').value = state.tester;
    show();
  }

  function download(name, type, body) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([body], { type }));
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  function asText(r) {
    const s = r.summary;
    return [
      r.title,
      `Tester: ${r.tester || '-'}`,
      `Date: ${r.exported}`,
      `Result: ${s.pass} pass, ${s.fail} fail, ${s.blocked} blocked, ${s.open} open`,
      '',
      ...r.steps.map((x) => `${x.n}. [${x.result.toUpperCase()}] ${x.title}${x.note ? `\n   Note: ${x.note}` : ''}`),
      '',
    ].join('\n');
  }
})();

// ---------- the tour ----------
// One flow for each tab, and one step at a time in a flow. The other steps and the text of the
// other audience hide with a class, never with `hidden`: the Markdown view and the print keep them.
// A hash or a `go` to a step id shows that step and its flow. Back, Next and the arrow keys do not
// change the hash, because in a frame each hash change goes to the viewer.
(() => {
  const tour = document.querySelector('.wt-tour');
  if (!tour) return;
  tour.classList.add('wt-live');
  const tabs = [...tour.querySelectorAll('.tabs[data-group="flow"] button[data-tab]')];
  const panels = [...tour.querySelectorAll('.wt-flow')];
  const steps = (panel) => [...panel.querySelectorAll('.wt-tstep')];

  const showFlow = (name) => {
    tabs.forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === name)));
    panels.forEach((p) => { p.hidden = p.dataset.tab !== name; });
  };
  const show = (panel, at) => {
    const list = steps(panel);
    at = Math.max(0, Math.min(at, list.length - 1));
    list.forEach((s, i) => s.classList.toggle('wt-on', i === at));
    panel.querySelector('[data-wt="back"]').disabled = at === 0;
    panel.querySelector('[data-wt="next"]').disabled = at === list.length - 1;
  };
  const current = (panel) => steps(panel).findIndex((s) => s.classList.contains('wt-on'));
  panels.forEach((p) => show(p, 0));

  /** Shows the text of one audience. */
  const showAudience = (button) => {
    tour.dataset.aud = button.dataset.aud;
    tour.querySelectorAll('button[data-aud]').forEach((x) => x.setAttribute('aria-pressed', String(x === button)));
  };
  tour.addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const panel = b.closest('.wt-flow');
    if (b.dataset.wt === 'back') show(panel, current(panel) - 1);
    else if (b.dataset.wt === 'next') show(panel, current(panel) + 1);
    else if (b.dataset.aud) showAudience(b);
    else if (b.dataset.tab && tabs.includes(b)) showFlow(b.dataset.tab);
  });
  const MOVES = { ArrowRight: 1, ArrowLeft: -1 };
  tour.addEventListener('keydown', (e) => {
    const panel = e.target.closest && e.target.closest('.wt-flow');
    const d = Object.hasOwn(MOVES, e.key) ? MOVES[e.key] : 0;
    if (!panel || !d || e.target.matches('input, textarea, select')) return;
    e.preventDefault();
    show(panel, current(panel) + d);
  });

  // The step of the hash, or undefined for a hash that names no step of the tour.
  const hashStep = () => {
    let id = location.hash.slice(1);
    try { id = decodeURIComponent(id); } catch (e) {}
    const step = id && document.getElementById(id);
    return step && step.classList.contains('wt-tstep') && tour.contains(step) ? step : undefined;
  };
  // Shows the flow tab of the step, then the step. It is synchronous, so a `go` can scroll to it.
  const fromHash = () => {
    const step = hashStep();
    if (!step) return;
    const panel = step.closest('.wt-flow');
    showFlow(panel.dataset.tab);
    show(panel, steps(panel).indexOf(step));
  };
  addEventListener('hashchange', fromHash);
  showFlow((tabs[0] || {}).dataset ? tabs[0].dataset.tab : '');
  fromHash();
  // base.js selects the first tab when the page is ready: after it, show the tab of the hash again.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => {
      fromHash();
      const step = hashStep();
      if (step) step.scrollIntoView({ block: 'start' });
    });
  }
})();
