// Feature one-pager runtime. It connects the page to the mock-up pages that it embeds:
// each mock-up tells its height, and the page tells each mock-up the light or dark theme.
(() => {
  const frames = [...document.querySelectorAll('.viewer iframe')];
  const tell = (frame) => {
    const theme = document.documentElement.dataset.theme;
    if (theme && frame.contentWindow) frame.contentWindow.postMessage({ skillsawTheme: theme }, '*');
  };
  window.addEventListener('message', (e) => {
    const frame = frames.find((f) => f.contentWindow === e.source);
    const height = frame && e.data && Number(e.data.skillsawHeight);
    if (!frame || !height) return;
    if (height > 100) frame.style.height = Math.min(height, 4000) + 'px';
    tell(frame); // a mock-up sends its height when it loads, so this also gives it the theme
  });
  document.addEventListener('skillsaw:theme', () => frames.forEach(tell));
})();

// The release stepper: a click or an arrow key selects a step, and its ships and rollback show below.
(() => {
  for (const list of document.querySelectorAll('ol.steps.stepper')) {
    const steps = [...list.children];
    const out = list.parentElement.querySelector('.step-detail');
    if (!out || !steps.length) continue;
    list.setAttribute('role', 'tablist');
    // The detail repeats the selected step, so the Markdown view leaves it out.
    out.dataset.md = 'skip';
    const pick = (li, focus) => {
      for (const s of steps) { s.setAttribute('aria-selected', String(s === li)); s.tabIndex = s === li ? 0 : -1; }
      // The title is text: set it with textContent, so an escaped tag in it stays text. The parts
      // are markup of the page, so they stay markup.
      const get = (part) => li.querySelector(`[data-part="${part}"]`)?.innerHTML ?? '';
      const text = (sel) => li.querySelector(sel)?.textContent ?? '';
      out.innerHTML = `<h3></h3><dl><dt>Ships</dt><dd>${get('ships')}</dd><dt>Rollback</dt><dd>${get('rollback')}</dd></dl>`;
      out.querySelector('h3').textContent = `${text('.dot')} ${text('.node b')}`.trim();
      if (focus) li.focus();
    };
    steps.forEach((li, i) => {
      li.setAttribute('role', 'tab');
      li.addEventListener('click', () => pick(li));
      li.addEventListener('keydown', (e) => {
        const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
        if (d) { e.preventDefault(); pick(steps[(i + d + steps.length) % steps.length], true); }
      });
    });
    pick(steps.find((s) => s.dataset.state === 'building') || steps[0]);
  }
})();
