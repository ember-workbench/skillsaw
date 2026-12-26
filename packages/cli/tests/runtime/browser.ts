import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { resolvePlaywright } from '../../src/walkthrough/playwright'

// The real browser, for the tests of the page scripts: they are DOM code.
export const found = resolvePlaywright(process.cwd())
export const reason = found ? '' : ' (SKIPPED: cannot resolve `playwright`)'

export interface Page {
  goto(url: string): Promise<unknown>
  reload(): Promise<unknown>
  click(selector: string): Promise<void>
  fill(selector: string, value: string): Promise<void>
  press(selector: string, key: string): Promise<void>
  evaluate<T>(script: string): Promise<T>
  waitForFunction(script: string): Promise<unknown>
  addInitScript(script: string): Promise<void>
  route(url: string, use: (route: { abort(): Promise<void> }) => unknown): Promise<unknown>
  on(event: 'pageerror', use: (e: Error) => void): void
}
export interface Browser {
  newPage(o?: object): Promise<Page>
  close(): Promise<void>
}

export async function launch(): Promise<Browser> {
  const mod = (await import(pathToFileURL(found!).href)) as {
    chromium?: { launch(): Promise<Browser> }
    default?: { chromium: { launch(): Promise<Browser> } }
  }
  return (mod.chromium ?? mod.default!.chromium).launch()
}

/** Writes a page into a new folder and gives its URL. */
export function urlOf(html: string): string {
  const file = join(mkdtempSync(join(tmpdir(), 'skillsaw-page-')), 'index.html')
  writeFileSync(file, html)
  return pathToFileURL(file).href
}

/** Keeps each effect that leaves the page in `__log`: a copy, a download, a question, a print, a video. */
export const EFFECTS = `
  window.__log = []; const log = (...a) => __log.push(a.join(' '));
  Object.defineProperty(navigator, 'clipboard', { configurable: true, value: {
    writeText: async t => { if (window.__deny) throw new Error('no'); log('copy', t) } } });
  window.confirm = t => { log('confirm', t); return !window.__no };
  window.print = () => log('print');
  URL.createObjectURL = b => { b.text().then(t => log('blob', b.type, t)); return 'blob:x' };
  HTMLAnchorElement.prototype.click = function () { log('download', this.download) };
  HTMLMediaElement.prototype.play = function () { log('play', this.currentTime) };`
