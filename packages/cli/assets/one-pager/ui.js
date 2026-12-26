// Mock-up runtime for the pages in ui/. It gives these primitives, all from attributes:
//   data-set="key:value"    a click sets one state value; the element gets aria-pressed
//   data-start="k:v k:v"    on <body>: the state when the page opens
//   data-when="key:a|b"     the element (HTML or SVG) shows only when the state value is a or b
//   data-reset              a click puts each key back to its start value
//   data-toggle="#id"       a click shows or hides the element
//   data-open="#id"         a click opens the <dialog>; data-close closes the dialog around it
//   data-toast="text"       a click shows a short message
// One element can have more than one of these. A mock-up can also call window.skillsawUi.set(key, value).
// A link or an iframe can open the page in a chosen state: page.html#key=value&key=value.
(() => {
  const root = document.documentElement;
  const state = {};
  const pair = (text) => { const at = text.indexOf(':'); return [text.slice(0, at), text.slice(at + 1)]; };

  function apply() {
    document.querySelectorAll('[data-when]').forEach((el) => {
      const [key, values] = pair(el.dataset.when);
      // The attribute, not the `hidden` property: an SVG element does not have the property.
      el.toggleAttribute('hidden', !values.split('|').includes(state[key]));
    });
    document.querySelectorAll('[data-set]').forEach((el) => {
      const [key, value] = pair(el.dataset.set);
      el.setAttribute('aria-pressed', String(state[key] === value));
    });
  }
  function set(key, value) { state[key] = value; apply(); }

  // The start state: <body data-start="key:value key:value">, then the keys of the URL hash
  // (#key=value&key=value). A key that is in neither starts with the value of its first data-set element.
  function start() {
    Object.keys(state).forEach((key) => { delete state[key]; });
    (document.body.dataset.start || '').split(/\s+/).filter(Boolean).forEach((text) => { const [key, value] = pair(text); state[key] = value; });
    new URLSearchParams(location.hash.slice(1)).forEach((value, key) => { state[key] = value; });
    document.querySelectorAll('[data-set]').forEach((el) => {
      const [key, value] = pair(el.dataset.set);
      if (!(key in state)) state[key] = value;
    });
    apply();
  }
  start();
  window.addEventListener('hashchange', start);

  let toast, timer;
  function say(text) {
    if (!toast) {
      toast = document.createElement('div');
      toast.className = 'ui-toast';
      toast.setAttribute('role', 'status');
      document.body.append(toast);
    }
    toast.textContent = text;
    toast.hidden = false;
    clearTimeout(timer);
    timer = setTimeout(() => { toast.hidden = true; }, 2600);
  }

  // What a click does for each attribute, in this order. `el` is the element with the attribute.
  const ACTIONS = [
    ['close', (el) => { const d = el.closest('dialog'); if (d) d.close(); }],
    ['reset', start],
    ['set', (el) => set(...pair(el.dataset.set))],
    ['toggle', toggle],
    ['open', (el) => { const d = document.querySelector(el.dataset.open); if (d && d.showModal) d.showModal(); }],
    ['toast', (el) => say(el.dataset.toast)],
  ];
  function toggle(el) {
    const target = document.querySelector(el.dataset.toggle);
    if (!target) return;
    target.hidden = !target.hidden;
    el.setAttribute('aria-expanded', String(!target.hidden));
  }
  document.addEventListener('click', (e) => {
    // All the elements first: an action can change the page.
    const hits = ACTIONS.map(([name, run]) => [e.target.closest('[data-' + name + ']'), run]);
    hits.forEach(([el, run]) => { if (el) run(el); });
  });

  window.skillsawUi = { set, get: (key) => state[key], reset: start, toast: say };

  // In a one-pager: tell the height, and take the theme of the one-pager.
  function embed() {
    root.classList.add('embedded');
    let last = 0;
    const post = () => {
      const height = Math.ceil(document.body.getBoundingClientRect().height);
      if (height && height !== last) { last = height; window.parent.postMessage({ skillsawHeight: height }, '*'); }
    };
    if ('ResizeObserver' in window) new ResizeObserver(post).observe(document.body);
    window.addEventListener('load', post);
    window.addEventListener('message', (e) => {
      const theme = e.source === window.parent && e.data && e.data.skillsawTheme;
      if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
    });
  }
  if (window.parent !== window) embed();
})();
