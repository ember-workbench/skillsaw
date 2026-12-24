import { createRequire } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { UsageError } from '../core/command'
import type { Driver, Mark, Resolved } from './capture'
import type { Target } from './steps'

// The parts of the Playwright API that the driver uses. `playwright` is an optional peer
// dependency that the host repo installs, so its types are not here.
interface Locator {
  nth(n: number): Locator
  click(): Promise<void>
  fill(value: string): Promise<void>
  press(key: string): Promise<void>
  selectOption(value: string): Promise<unknown>
  hover(): Promise<void>
  check(): Promise<void>
  uncheck(): Promise<void>
  waitFor(options?: { state: 'visible' | 'hidden' }): Promise<void>
  evaluate<A>(fn: (node: ScrollNode, arg: A) => unknown, arg: A): Promise<unknown>
  elementHandle(): Promise<{ waitForElementState(state: 'enabled' | 'disabled'): Promise<void> }>
  boundingBox(): Promise<Box | null>
}
export interface Box {
  x: number
  y: number
  width: number
  height: number
}
/** The box of a highlighted element, and the boxes of the elements that contain it, the nearest first. */
export interface Marked extends Box {
  around?: Box[]
}
/** The parts of a DOM element that the driver uses. The DOM types are not in this package. */
interface ScrollNode {
  scrollIntoView(options: { block: string; inline: string; behavior: string }): void
  style: { setProperty(name: string, value: string, priority: string): void }
  parentElement: ScrollNode | null
  getBoundingClientRect(): Box
}
interface Request {
  url(): string
  resourceType(): string
  failure(): { errorText: string } | null
}
interface Response {
  url(): string
  status(): number
  request(): Request
}
interface Page {
  on(event: 'response', handler: (response: Response) => void): void
  on(event: 'requestfailed', handler: (request: Request) => void): void
  goto(url: string): Promise<unknown>
  waitForLoadState(state: 'load'): Promise<void>
  getByRole(role: string, options: { name?: string; exact?: boolean }): Locator
  getByLabel(text: string, options: { exact?: boolean }): Locator
  getByText(text: string, options: { exact?: boolean }): Locator
  getByPlaceholder(text: string, options: { exact?: boolean }): Locator
  getByTestId(id: string): Locator
  locator(css: string): Locator
  keyboard: { press(key: string): Promise<void> }
  waitForTimeout(ms: number): Promise<void>
  evaluate(script: string): Promise<unknown>
  screenshot(options: {
    path: string
    animations: 'disabled'
    mask: Locator[]
    maskColor: string
  }): Promise<unknown>
  video(): { path(): Promise<string> } | null
}
interface Context {
  setDefaultTimeout(ms: number): void
  setDefaultNavigationTimeout(ms: number): void
  newPage(): Promise<Page>
  storageState(options: { path: string }): Promise<unknown>
  close(): Promise<void>
}
interface Browser {
  newContext(options: object): Promise<Context>
  close(): Promise<void>
}
export interface Playwright {
  chromium: { launch(options: { headless: boolean }): Promise<Browser> }
}

/** The entry file of `playwright`: from SKILLSAW_PLAYWRIGHT_FROM, the host repo, then this package. */
export function resolvePlaywright(root: string): string | undefined {
  for (const from of [process.env.SKILLSAW_PLAYWRIGHT_FROM, root, import.meta.dirname]) {
    if (!from) continue
    try {
      return createRequire(join(from, 'package.json')).resolve('playwright')
    } catch {
      // Not in this folder. Try the next folder.
    }
  }
  return undefined
}

/** Loads the `playwright` of the host repo. @throws UsageError with the install commands when it is not there. */
export async function loadPlaywright(root: string): Promise<Playwright> {
  const entry = resolvePlaywright(root)
  if (!entry) {
    throw new UsageError(
      'the capture needs Playwright, and this repo does not have it. Install it:\n' +
        '  npm install --save-dev playwright\n' +
        '  npx playwright install chromium\n' +
        'If it is in a different folder, set SKILLSAW_PLAYWRIGHT_FROM to that folder.',
    )
  }
  const mod = (await import(pathToFileURL(entry).href)) as Playwright & { default?: Playwright }
  return mod.chromium ? mod : mod.default!
}

/** Runs in the page: draws the outline and the numbered marker, in a layer that gets no pointer events. */
const DRAW = (m: { x: number; y: number; w: number; h: number; n: number; color: string }) =>
  `(() => {
  const m = ${JSON.stringify(m)};
  const layer = document.createElement('div');
  layer.id = 'skillsaw-mark';
  layer.style.cssText = 'position:fixed;inset:0;z-index:2147483647;pointer-events:none';
  const box = document.createElement('div');
  box.style.cssText = 'position:absolute;box-sizing:border-box;border:3px solid ' + m.color + ';border-radius:8px;box-shadow:0 0 0 3px rgba(255,255,255,.85),0 0 0 4px rgba(0,0,0,.25);left:' + (m.x - 6) + 'px;top:' + (m.y - 6) + 'px;width:' + (m.w + 12) + 'px;height:' + (m.h + 12) + 'px';
  const dot = document.createElement('div');
  dot.textContent = m.n;
  dot.style.cssText = 'position:absolute;width:26px;height:26px;border-radius:13px;background:' + m.color + ';color:#fff;font:700 14px/26px system-ui,sans-serif;text-align:center;box-shadow:0 0 0 2px #fff,0 1px 4px rgba(0,0,0,.4);left:' + Math.max(2, m.x - 19) + 'px;top:' + Math.max(2, m.y - 19) + 'px';
  layer.append(box, dot);
  document.documentElement.append(layer);
})()`
const CLEAR = `document.getElementById('skillsaw-mark')?.remove()`

export interface DriverOptions {
  headed: boolean
  width: number
  height: number
  scale: number
  locale: string
  /** The limit of one action, in milliseconds. */
  timeout: number
  /** The limit of one page load, in milliseconds. */
  navigationTimeout: number
  /** Absolute path of a storage state file to load, or empty. */
  storageState: string
  /** A folder: the driver records a video of the page into it, at the size of the viewport and 30 fps. */
  record?: string
  /** A URL to load one time, in a page that is not recorded, before the recording starts. */
  warm?: string
}

export interface PlaywrightDriver extends Driver {
  /** Writes the cookies and the local storage of the session to a file, for `signIn: storage-state`. */
  saveState(path: string): Promise<void>
  /** The wall-clock time of frame 0 of the recording: when the page opened. */
  startedAt: number
  /** The box of the element in the viewport, or `undefined` when it is not fully in view. */
  box(target: Target): Promise<Box | undefined>
  /** `keep`: the highlight stays on the page after the screenshot, until `clearMark`. Returns its box. */
  shot(path: string, mark?: Mark, keep?: boolean): Promise<Marked | undefined>
  clearMark(): Promise<void>
  /** Closes the browser. With `record`, returns the path of the video file. */
  close(): Promise<string | undefined>
}

/** The actions that work on one element. */
const ON_ELEMENT: Partial<
  Record<Resolved['kind'], (el: Locator, a: Resolved) => Promise<unknown>>
> = {
  click: el => el.click(),
  select: (el, a) => el.selectOption(a.value!),
  hover: el => el.hover(),
  check: el => el.check(),
  uncheck: el => el.uncheck(),
  scroll: (el, a) => scrollTo(el, a.block ?? 'center'),
  waitFor: (el, a) => waitForState(el, a.state ?? 'visible'),
}

/**
 * Puts the element at a position in the viewport, with no animation. The centre is the default:
 * there the element is clear of a sticky header, and the things round it are in view.
 */
function scrollTo(el: Locator, block: string): Promise<unknown> {
  return el.evaluate(
    (node, position) =>
      node.scrollIntoView({ block: position, inline: 'nearest', behavior: 'instant' }),
    block,
  )
}

async function waitForState(el: Locator, state: NonNullable<Resolved['state']>): Promise<void> {
  if (state === 'visible' || state === 'hidden') return el.waitFor({ state })
  await (await el.elementHandle()).waitForElementState(state)
}

/**
 * Runs in the page: waits until no animation and no transition runs, `ms` at most, then for one
 * animation frame, so that the last frame is on the screen. An animation that repeats with no end
 * does not count.
 */
const ANIMATIONS = (ms: number) => `(async () => {
  const end = Date.now() + ${ms};
  const running = () => document.getAnimations().filter(a =>
    a.playState === 'running' && a.effect && a.effect.getComputedTiming().endTime !== Infinity);
  for (let now = running(); now.length && Date.now() < end; now = running()) {
    await Promise.race([
      Promise.all(now.map(a => a.finished.catch(() => {}))),
      new Promise(done => setTimeout(done, Math.max(0, end - Date.now()))),
    ]);
  }
  // A page that is not visible gets no animation frame, thus the time limit.
  await new Promise(done => { requestAnimationFrame(() => done()); setTimeout(done, 250); });
})()`

/**
 * Runs in the page, after the `load` event: waits for the fonts and for the sheet of each
 * `link rel="stylesheet"`, `ms` at most. Returns the URL of each stylesheet link, and in `late`
 * the URL of the first one that has no sheet at the end, or ''.
 */
const STYLES = (ms: number) => `(async () => {
  const end = Date.now() + ${ms};
  const pause = (t) => new Promise(done => setTimeout(done, t));
  await Promise.race([document.fonts.ready, pause(${ms})]);
  const links = () => [...document.querySelectorAll('link[rel~="stylesheet" i]:not([rel~="alternate" i])')]
    .filter(l => l.href && !l.disabled);
  let open = links().filter(l => !l.sheet);
  for (; open.length && Date.now() < end; open = links().filter(l => !l.sheet)) await pause(50);
  return { late: open.length ? open[0].href : '', links: links().map(l => l.href) };
})()`

/**
 * Records each stylesheet request of the page that failed, with the reason. Chromium gives an
 * empty sheet to a stylesheet that did not load, so the page itself cannot tell.
 */
export function watchStyles(page: Pick<Page, 'on'>): Map<string, string> {
  const failed = new Map<string, string>()
  page.on('response', r => {
    if (r.request().resourceType() !== 'stylesheet') return
    if (r.status() >= 400) failed.set(r.url(), `HTTP ${r.status()}`)
    else failed.delete(r.url())
  })
  page.on('requestfailed', r => {
    // Chromium can fail the request of an error answer too (net::ERR_ABORTED). The status is the real reason.
    if (r.resourceType() === 'stylesheet' && !failed.get(r.url())?.startsWith('HTTP '))
      failed.set(r.url(), r.failure()?.errorText ?? 'no response')
  })
  return failed
}

/**
 * Waits until the page is ready for a screenshot: the `load` event, the fonts and each stylesheet.
 *
 * @throws Error with the URL of a stylesheet that did not load in the time of one page load.
 */
async function pageReady(s: Surface): Promise<void> {
  const styles = await stylesOf(s)
  const url = styles.links.find(href => s.failed.has(href)) ?? styles.late
  if (!url) return
  const why = s.failed.get(url) ?? `no answer in ${s.o.navigationTimeout} ms`
  const what = why.startsWith('HTTP ') ? `answered ${why}` : `did not load (${why})`
  throw new Error(`the stylesheet ${url} ${what}, so the page has no complete styles`)
}

/** The stylesheets of the page after its `load` event, as `STYLES` gives them. */
async function stylesOf({ page, o }: Surface): Promise<{ late: string; links: string[] }> {
  for (let tries = 0; ; tries++) {
    await page.waitForLoadState('load')
    try {
      return (await page.evaluate(STYLES(o.navigationTimeout))) as { late: string; links: string[] }
    } catch (e) {
      // A click before this wait can load a new page, which stops the script. Then wait again.
      if (tries >= 2 || !/context was destroyed|navigat/i.test((e as Error).message)) throw e
    }
  }
}

/** What an action runs on: the page, the fields to mask and the time limits. */
interface Surface {
  page: Page
  /** Each field that got a secret. Playwright puts a box on them in each screenshot. */
  masks: Locator[]
  o: DriverOptions
  /** The stylesheet requests that failed, with the reason. */
  failed: Map<string, string>
}

/** The actions that work on the page, not on one element. */
const ON_PAGE: Partial<
  Record<Resolved['kind'], (s: Surface, a: Resolved, el?: Locator) => Promise<unknown>>
> = {
  goto: ({ page }, a) => page.goto(a.url!),
  press: ({ page }, a, el) => (el ? el.press(a.key!) : page.keyboard.press(a.key!)),
  wait: ({ page }, a) => page.waitForTimeout(a.ms!),
  animations: ({ page, o }) => page.evaluate(ANIMATIONS(o.timeout)),
  ready: s => pageReady(s),
}

/**
 * Hides the text of a field in the page, before a secret goes into it: no frame of a recording then
 * shows the value. It changes only the paint inside the box of the field, which the mask of each
 * screenshot covers, so a screenshot does not change.
 */
const hideText = (el: Locator) =>
  el.evaluate(
    (node, color) =>
      [
        ['color', 'transparent'],
        ['caret-color', 'transparent'],
        ['text-shadow', 'none'],
        ['background', color],
      ].forEach(([k, v]) => node.style.setProperty(k!, v!, 'important')),
    MASK_COLOR,
  )
const MASK_COLOR = '#8a8f98'

/** Runs one action on the page. A field that gets a secret goes into `masks`. */
async function perform(s: Surface, a: Resolved, el: Locator | undefined): Promise<void> {
  if (a.kind === 'fill') {
    if (a.secret) {
      s.masks.push(el!)
      await hideText(el!)
    }
    await el!.fill(a.value ?? '')
    return
  }
  const onElement = ON_ELEMENT[a.kind]
  await (onElement ? onElement(el!, a) : ON_PAGE[a.kind]?.(s, a, el))
}

async function launch(pw: Playwright, o: DriverOptions): Promise<Browser> {
  try {
    return await pw.chromium.launch({ headless: !o.headed })
  } catch (e) {
    throw new UsageError(
      `Playwright did not start Chromium. Run \`npx playwright install chromium\`.\n${(e as Error).message}`,
    )
  }
}

type Finder = (page: Page, value: string, t: Target) => Locator
/** How Playwright finds each kind of target. */
const FINDERS: [key: 'role' | 'label' | 'text' | 'placeholder' | 'testId' | 'css', find: Finder][] =
  [
    ['role', (page, role, t) => page.getByRole(role, { name: t.name, exact: t.exact })],
    ['label', (page, label, t) => page.getByLabel(label, { exact: t.exact })],
    ['text', (page, text, t) => page.getByText(text, { exact: t.exact })],
    ['placeholder', (page, text, t) => page.getByPlaceholder(text, { exact: t.exact })],
    ['testId', (page, id) => page.getByTestId(id)],
    ['css', (page, css) => page.locator(css)],
  ]

function locate(page: Page, t: Target): Locator {
  const [key, find] = FINDERS.find(([k]) => t[k] !== undefined)!
  const found = find(page, t[key]!, t)
  return t.nth === undefined ? found : found.nth(t.nth)
}

/** The boxes of the elements that contain the element, the nearest first. The zoom of a video reads them. */
const containers = (el: Locator) =>
  el.evaluate(node => {
    const out: Box[] = []
    for (let n = node.parentElement; n; n = n.parentElement) {
      const r = n.getBoundingClientRect()
      if (r.width > 0 && r.height > 0)
        out.push({ x: r.x, y: r.y, width: r.width, height: r.height })
    }
    return out
  }, null) as Promise<Box[]>

/** Draws the mark of a step on the page, around the element of the target. Returns its box. */
async function drawMark(page: Page, el: Locator, mark: Mark): Promise<Marked> {
  // Always to the centre: an element at the edge of the viewport gets a cut outline, and a sticky
  // header can hide it.
  await scrollTo(el, 'center')
  const box = await el.boundingBox()
  if (!box)
    throw new Error(`the element to highlight is not visible: ${JSON.stringify(mark.target)}`)
  const around = await containers(el)
  await page.evaluate(
    DRAW({ x: box.x, y: box.y, w: box.width, h: box.height, n: mark.n, color: mark.color }),
  )
  return { ...box, around }
}

/** The context of the capture: the viewport, the session, the time limits and the recording. */
async function openContext(browser: Browser, o: DriverOptions): Promise<Context> {
  const size = { width: o.width, height: o.height }
  const context = await browser.newContext({
    viewport: size,
    deviceScaleFactor: o.scale,
    locale: o.locale,
    ...(o.storageState ? { storageState: o.storageState } : {}),
    ...(o.record ? { recordVideo: { dir: o.record, size, fps: 30 } } : {}),
  })
  context.setDefaultTimeout(o.timeout)
  // A page load has its own limit: a dev server compiles on the first load, which is slow.
  context.setDefaultNavigationTimeout(o.navigationTimeout)
  return context
}

/**
 * Loads a URL in a context that is not recorded, until the page is ready, then closes it. A dev
 * server compiles the first page slowly; after this, step 1 of the recording does not show a blank
 * page. A failure here is not an error: the capture then reports it at its step, with a hint.
 */
async function warmUp(browser: Browser, o: DriverOptions, url: string): Promise<void> {
  const context = await openContext(browser, { ...o, record: undefined })
  try {
    const page = await context.newPage()
    const surface: Surface = { page, masks: [], o, failed: watchStyles(page) }
    await page.goto(url)
    await pageReady(surface)
  } catch {
    // The step that loads this URL gives the error.
  } finally {
    await context.close()
  }
}

/** Starts Chromium and returns the driver that the capture uses. */
export async function playwrightDriver(
  pw: Playwright,
  o: DriverOptions,
): Promise<PlaywrightDriver> {
  const browser = await launch(pw, o)
  if (o.warm) await warmUp(browser, o, o.warm)
  const context = await openContext(browser, o)
  const page = await context.newPage()
  // Frame 0 of the recording is within some milliseconds of this time (measured: 15 ms).
  const startedAt = Date.now()
  const surface: Surface = { page, masks: [], o, failed: watchStyles(page) }
  const { masks } = surface
  const find = (t: Target): Locator => locate(page, t)

  return {
    async act(a: Resolved) {
      await perform(surface, a, a.target && find(a.target))
    },
    startedAt,
    async box(t: Target) {
      // No scroll here: the screenshots must be the same as in a capture with no video.
      const b = await find(t)
        .boundingBox()
        .catch(() => null)
      const inView =
        b && b.x >= 0 && b.y >= 0 && b.x + b.width <= o.width && b.y + b.height <= o.height
      return inView ? b : undefined
    },
    async shot(path: string, mark?: Mark, keep = false) {
      const box = mark && (await drawMark(page, find(mark.target), mark))
      try {
        await page.screenshot({ path, animations: 'disabled', mask: masks, maskColor: MASK_COLOR })
      } finally {
        if (mark && !keep) await page.evaluate(CLEAR).catch(() => {})
      }
      return box
    },
    clearMark: () => page.evaluate(CLEAR).then(() => {}),
    async saveState(path: string) {
      await context.storageState({ path })
    },
    async close() {
      const video = page.video()
      await context.close()
      await browser.close()
      return video ? video.path() : undefined
    },
  }
}
