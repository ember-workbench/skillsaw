// skillsaw share control. `skillsaw <kind> build` inlines this file into each document page, after
// the scripts of the kind. It adds a Share button to the header of the page (or to the top bar of a
// page with no header), and a link button to each section and each card with an id.
// The links come from script.sk-share, which `tree build` writes: { key, title, publicBase, links }.
// The knowledge base viewer gives a page in its frame other links with SkillsawShare.render(data).
(() => {
  const make = (tag, cls, text) => {
    const el = document.createElement(tag);
    if (cls) el.className = cls;
    if (text) el.textContent = text;
    return el;
  };

  // The browser copy of withPart in src/share/links.ts: keep the two the same.
  const withPart = (url, part) => {
    if (!part) return url;
    const at = url.indexOf('#');
    if (at === -1) return url + '#' + part;
    return at === url.length - 1 ? url + part : url + '--' + part;
  };
  const hostOf = (url) => {
    try { return new URL(url).hostname; } catch (e) { return ''; }
  };
  const NAMES = { team: 'Team link', public: 'Public link' };
  const WHO = {
    team: 'For the people who can open the artifact on claude.ai.',
    public: 'For anyone with the link.',
  };
  const PRESS = 'Press Ctrl+C or ⌘C to copy the selected link.';

  const read = () => {
    const el = document.querySelector('script.sk-share');
    try { return el ? JSON.parse(el.textContent) : null; } catch (e) { return null; }
  };
  let data = read() || { title: document.title, links: [] };

  // The link of the place where the reader is comes first: the public link on the public site.
  const links = () => {
    const all = (data.links || []).filter((l) => l && /^https?:\/\//.test(l.url));
    const onPublic = data.publicBase && location.href.startsWith(data.publicBase + '/');
    return onPublic ? all.filter((l) => l.kind === 'public').concat(all.filter((l) => l.kind !== 'public')) : all;
  };

  async function copy(text, field) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch (e) {
      // No clipboard access (an old browser, or a frame with no permission): select the text.
      if (field) {
        field.hidden = false;
        field.value = text;
        field.focus();
        field.select();
      }
      return false;
    }
  }

  // ---------- the toast of a link button ----------
  let toastEl = null;
  let quiet = 0;
  function toast(text, link) {
    if (!toastEl) {
      toastEl = make('div', 'sk-toast');
      toastEl.setAttribute('role', 'status');
      toastEl.dataset.md = 'skip';
      document.body.append(toastEl);
    }
    toastEl.textContent = text;
    clearTimeout(quiet);
    if (link) {
      const field = make('input', 'sk-toast-field');
      field.readOnly = true;
      field.setAttribute('aria-label', 'Link');
      toastEl.append(field);
      field.value = link;
      field.focus();
      field.select();
    } else quiet = setTimeout(() => (toastEl.textContent = ''), 3000);
    toastEl.classList.toggle('on', true);
    if (!link) setTimeout(() => toastEl.classList.toggle('on', Boolean(toastEl.textContent)), 3100);
  }

  // ---------- the Share button and its panel ----------
  const wrap = make('div', 'sk-share');
  wrap.dataset.md = 'skip';
  const btn = make('button', 'sk-share-btn', 'Share');
  btn.type = 'button';
  btn.setAttribute('aria-expanded', 'false');
  btn.setAttribute('aria-controls', 'sk-share-panel');
  const panel = make('div', 'sk-share-panel');
  panel.id = 'sk-share-panel';
  panel.hidden = true;
  panel.setAttribute('role', 'group');
  panel.setAttribute('aria-label', 'Share this page');
  wrap.append(btn, panel);

  let said;
  let mdField;
  function fill() {
    panel.textContent = '';
    const list = links();
    panel.append(make('p', 'sk-share-title', 'Share “' + (data.title || document.title) + '”'));
    list.forEach((l, i) => {
      const id = 'sk-share-' + i;
      const label = make('label', 'sk-share-label', NAMES[l.kind] + ' · ' + hostOf(l.url));
      label.htmlFor = id;
      const row = make('div', 'sk-share-row');
      const field = make('input');
      field.id = id;
      field.readOnly = true;
      field.value = l.url;
      const go = make('button', '', 'Copy');
      go.type = 'button';
      go.dataset.copy = String(i);
      go.setAttribute('aria-label', 'Copy the ' + NAMES[l.kind].toLowerCase());
      row.append(field, go);
      panel.append(label, make('p', 'sk-share-who', WHO[l.kind]), row);
    });
    // A page alone on claude.ai cannot know its own claude.ai link: the menu of claude.ai has it.
    const inClaude = !!(window.claude && typeof window.claude.use === 'function');
    if (inClaude && !list.some((l) => l.kind === 'team'))
      panel.append(make('p', 'sk-share-claude',
        'Team link: use Copy link in the claude.ai menu. It keeps the part of the page that you see.'));
    if (!list.length && !inClaude)
      panel.append(make('p', 'sk-share-none',
        'This page has no link yet. Publish it to claude.ai, or set tracker.pagesUrl in the config of skillsaw.'));
    const md = make('button', 'sk-share-md', 'Copy as Markdown link');
    md.type = 'button';
    md.hidden = !list.length;
    mdField = make('input', 'sk-share-mdtext');
    mdField.readOnly = true;
    mdField.hidden = true;
    mdField.setAttribute('aria-label', 'Markdown link');
    said = make('p', 'sk-share-said');
    said.setAttribute('role', 'status');
    panel.append(md, mdField, said);
  }

  const say = (text) => {
    said.textContent = text;
  };
  const markdownLink = (url) => '[' + String(data.title || document.title).replace(/([[\]])/g, '\\$1') + '](' + url + ')';

  function show(open) {
    if (open) fill();
    panel.hidden = !open;
    btn.setAttribute('aria-expanded', String(open));
    if (open) {
      const first = panel.querySelector('[data-copy], .sk-share-none');
      if (first && first.localName === 'button') first.focus();
    }
  }
  btn.addEventListener('click', () => show(panel.hidden));
  panel.addEventListener('click', async (e) => {
    const go = e.target.closest('[data-copy]');
    const list = links();
    if (go) {
      const l = list[Number(go.dataset.copy)];
      if (!l) return;
      const field = panel.querySelector('#sk-share-' + go.dataset.copy);
      say((await copy(l.url, field)) ? NAMES[l.kind] + ' copied.' : PRESS);
    } else if (e.target.closest('.sk-share-md') && list[0]) {
      say((await copy(markdownLink(list[0].url), mdField)) ? 'Markdown link copied.' : PRESS);
    }
  });
  wrap.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape' || panel.hidden) return;
    show(false);
    btn.focus();
  });
  document.addEventListener('click', (e) => {
    if (!panel.hidden && !wrap.contains(e.target)) show(false);
  });

  function place() {
    // A kind index keeps the Share button in the top bar, as the knowledge base does.
    const header = document.querySelector('main.sheet:not(.sk-index) > header');
    if (header && !header.hidden && getComputedStyle(header).display !== 'none') {
      header.classList.add('sk-has-share');
      header.prepend(wrap);
      return;
    }
    const tools = document.querySelector('.sk-top .sk-tools');
    wrap.classList.add('in-bar');
    if (tools) tools.prepend(wrap);
    else (document.querySelector('main.sheet') || document.body).prepend(wrap);
  }

  // ---------- the link button of each section and card ----------
  const nameOf = (h) => [...h.childNodes].map((n) => n.textContent.trim()).filter(Boolean).join(' ');
  function partLinks() {
    const sheet = document.querySelector('main.sheet');
    if (!sheet) return;
    const heads = sheet.querySelectorAll('section[id] > h2, article[id] > h3, details[id] > summary');
    for (const h of heads) {
      if (h.querySelector(':scope > .sk-part-link')) continue;
      const id = h.parentElement.id;
      const a = make('a', 'sk-part-link');
      a.href = '#' + id;
      a.dataset.md = 'skip';
      a.setAttribute('aria-label', 'Copy the link to ' + (nameOf(h) || id));
      h.append(a);
    }
    sheet.addEventListener('click', async (e) => {
      const a = e.target.closest && e.target.closest('a.sk-part-link');
      if (!a) return;
      e.preventDefault();
      e.stopPropagation();
      const id = a.getAttribute('href').slice(1);
      const first = links()[0];
      const name = nameOf(a.parentElement) || id;
      const copied = first ? copy(withPart(first.url, id)) : Promise.resolve(null);
      // In the viewer, replace: the viewer adds the history entry when it hears of the hashchange.
      const inViewer = document.documentElement.hasAttribute('data-sk-embed');
      if (location.hash !== '#' + id) inViewer ? location.replace('#' + id) : (location.hash = id);
      const ok = await copied;
      if (ok === null) toast('This page has no link yet. Open Share to see why.');
      else if (ok) toast('The link to ' + name + ' is copied.');
      else toast(PRESS + ' ', withPart(first.url, id));
    });
  }

  // The viewer (or a test) gives the page its links again.
  window.SkillsawShare = {
    withPart,
    render(next) {
      if (next) data = next;
      if (!panel.hidden) fill();
    },
  };

  const start = () => {
    place();
    partLinks();
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})();
