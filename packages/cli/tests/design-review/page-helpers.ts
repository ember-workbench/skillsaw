import { readFileSync, writeFileSync } from 'node:fs'
import { pathToFileURL } from 'node:url'
import type { Browser, Page } from 'playwright'
import { buildReview } from '../../src/design-review/build'
import type { Review } from '../../src/design-review/core'
import { inlineJson } from '../../src/core/runtime'
import { makeRepo, sample, writeSample } from './helpers'

/** What the test changes in the data of the built page: the round, the active steps, the responses. */
export type PageData = {
  round?: number
  active?: string[]
  responses?: object[]
  review?: Partial<Review>
}

/** Builds the page of a review, changes its data, and gives its URL. */
export function pageUrl(over: Partial<Review> = {}, data: PageData = {}): string {
  const root = makeRepo()
  const dir = writeSample(root, sample({ status: 'open', ...over }))
  buildReview(root, dir)
  const file = `${dir}/index.html`
  const html = readFileSync(file, 'utf8')
  const found = /(<script[^>]*id="review-data"[^>]*>)([\s\S]*?)(<\/script>)/.exec(html)!
  const old = JSON.parse(found[2]!) as { review: object }
  const next = { ...old, ...data, review: { ...old.review, ...data.review } }
  writeFileSync(
    file,
    html.replace(found[0], () => found[1]! + inlineJson(next) + found[3]!),
  )
  return pathToFileURL(file).href
}

/** A claude.ai runtime in the page, with a part that is slow or that fails. */
export interface Runtime {
  /** The documents of the store at the start. */
  docs?: Record<string, object>
  /** The first snapshot of the row waits for `__rt.release()`. */
  hold?: boolean
  /** The copies of documents from an earlier visit, which come first. `null`: the copy has no document. */
  cache?: Record<string, object | null>
  /** `use` waits for `__rt.connect()`. */
  slow?: boolean
  me?: object
  /** Each call that fails: `set <path>`, `get <path>`, `watch <path>`, `profiles`, `me`. */
  fail?: string[]
}

const RUNTIME = (r: Runtime) => `(() => {
  const R = ${JSON.stringify({ docs: {}, cache: {}, fail: [], me: { id: 'u_ana', name: 'Ana Lee' }, ...r })};
  const rt = window.__rt = { docs: R.docs, sets: [], alerts: [], fail: new Set(R.fail) };
  const copy = v => v === undefined ? v : JSON.parse(JSON.stringify(v));
  const wait = on => { let go; const p = new Promise(ok => { go = ok }); return [on ? p : Promise.resolve(), go] };
  const [held, release] = wait(R.hold); rt.release = release;
  const [ready, connect] = wait(R.slow); rt.connect = connect;
  const check = what => { if (rt.fail.has(what)) throw new Error('no ' + what) };
  const snap = path => { const d = copy(rt.docs[path]); return { id: path.split('/').pop(), exists: d !== undefined, data: () => d, metadata: { hasPendingWrites: false } } };
  const list = path => ({ docs: Object.keys(rt.docs).filter(k => k.startsWith(path + '/')).map(snap) });
  const watchers = [];
  const watch = (path, read, next, fail) => {
    if (rt.fail.has('watch ' + path)) { setTimeout(() => fail(new Error('no')), 0); return }
    const tell = () => next(read());
    if (path in R.cache) {
      const d = R.cache[path] || undefined;
      Promise.resolve().then(() => next({ id: path.split('/').pop(), exists: !!d, data: () => d, metadata: { hasPendingWrites: false, fromCache: true } }));
    }
    (path.startsWith('responses/') ? held : Promise.resolve()).then(() => { watchers.push(tell); tell() });
  };
  rt.put = (path, d) => { rt.docs[path] = d; watchers.forEach(f => f()) };
  const doc = path => ({
    get: async () => { check('get ' + path); return snap(path) },
    set: async d => { check('set ' + path); rt.sets.push(path); rt.put(path, copy(d)) },
    onSnapshot: (next, fail) => watch(path, () => snap(path), next, fail),
  });
  const db = { doc, collection: path => ({ get: async () => list(path), onSnapshot: (next, fail) => watch(path, () => list(path), next, fail) }) };
  const user = {
    me: async () => { check('me'); return R.me },
    profiles: async ids => { check('profiles'); return Object.fromEntries(ids.map(id => [id, { name: 'Name of ' + id }])) },
  };
  window.claude = { use: async name => { await ready; return { db, user }[name] || null } };
  window.confirm = () => true;
  window.alert = t => { rt.alerts.push(t) };
})();`

/** Opens the page with a runtime and with the saved values of this browser. */
export async function openWith(
  browser: Browser,
  url: string,
  runtime: Runtime | null,
  saved: Record<string, unknown> = {},
): Promise<{ page: Page; errors: string[] }> {
  const page = await browser.newPage()
  const errors: string[] = []
  page.on('pageerror', e => errors.push(e.message))
  const store = Object.entries(saved).map(([k, v]) => [
    `skillsaw-review:2026-12-02-shelf:${k}`,
    JSON.stringify(v),
  ])
  await page.addInitScript(
    `if (window === top) { for (const [k, v] of ${JSON.stringify(store)}) localStorage.setItem(k, v); ${runtime ? RUNTIME(runtime) : ''} }`,
  )
  await page.goto(url)
  return { page, errors }
}
