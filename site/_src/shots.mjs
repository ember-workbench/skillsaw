// Renders the pictures of the site with headless Chromium:
//   site/social-card.png, site/apple-touch-icon.png, and site/images/<page>-<light|dark|phone>.png
//
//   node site/_src/shots.mjs
//
// Run it after a change of site/examples or of the landing page. Playwright comes from the CLI
// package, which has it as a dev dependency.
import { mkdirSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { renderCard } from '../../scripts/workbench-footer/card.mjs'

const site = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const require = createRequire(join(site, '../packages/cli/package.json'))
const { chromium } = require('playwright')

const PAGES = {
  'one-pager': 'examples/skillsaw/one-pagers/2026-12-02-coverage-command/index.html',
  mockup: 'examples/skillsaw/one-pagers/2026-12-02-coverage-command/ui/coverage-page.html',
  prd: 'examples/skillsaw/prd/2026-12-02-coverage-command/index.html',
  adr: 'examples/skillsaw/adr/0001-coverage-data-transport/index.html',
  quality: 'examples/skillsaw/quality/2026-12-02-feat-design-skill-03/index.html',
  walkthrough: 'examples/skillsaw/walkthroughs/2026-12-02-fetch-with-retries/index.html',
  tree: 'examples/skillsaw/index.html',
  'tree-crumbs': 'examples/skillsaw/prd/2026-12-02-coverage-command/index.html',
  // The project of the example branch, with the Polish row of its ladder.
  'tree-ladder': 'examples/skillsaw/index.html#p-quality-2026-12-02-feat-design-skill',
  // The bundle viewer with the PRD in its frame.
  bundle: 'examples/bundle/index.html#prd-2026-12-02-coverage-command',
}
// What a shot does after the load, before the picture.
const PREPARE = {
  bundle: page => page.waitForSelector('.kbv-stage iframe.on[data-ready="1"]'),
  // The heading of the pane under the top bar.
  'tree-ladder': page =>
    page.evaluate(() => {
      document.getElementById('p-quality-2026-12-02-feat-design-skill').scrollIntoView()
      window.scrollBy(0, -110)
    }),
}
// The design review copy runs in file mode. The page asks for a name and a role before the
// steps, so each shot of a step types "Guide reader" first. No shot gives an answer.
const REVIEW = 'examples/skillsaw/design-reviews/2026-12-02-coverage-choices/index.html'
const REVIEW_STEPS = {
  intro: 'intro',
  compare: 'screen-coverage-page',
  options: 'dec-4',
  scale: 'useful',
}
const VIEWS = {
  light: { viewport: { width: 1280, height: 800 }, colorScheme: 'light' },
  dark: { viewport: { width: 1280, height: 800 }, colorScheme: 'dark' },
  phone: { viewport: { width: 390, height: 844 }, colorScheme: 'light' },
}

// The hash stays a hash: pathToFileURL would encode it as a part of the file name.
const url = path => {
  const [file, hash] = path.split('#')
  return pathToFileURL(join(site, file)).href + (hash ? `#${hash}` : '')
}
mkdirSync(join(site, 'images'), { recursive: true })
const browser = await chromium.launch()

async function shot(path, file, options, clip, prepare) {
  const context = await browser.newContext({ reducedMotion: 'reduce', ...options })
  const page = await context.newPage()
  await page.goto(url(path), { waitUntil: 'networkidle' })
  if (prepare) await prepare(page)
  await page.screenshot({ path: join(site, file), clip })
  await context.close()
}

const landing = await browser.newPage({ viewport: { width: 1440, height: 900 } })
await landing.goto(url('index.html'), { waitUntil: 'networkidle' })
await renderCard(landing, join(site, 'social-card.png'))
await landing.close()
await shot(
  'favicon.svg',
  'apple-touch-icon.png',
  { viewport: { width: 180, height: 180 }, colorScheme: 'light' },
  { x: 0, y: 0, width: 180, height: 180 },
)
for (const [name, path] of Object.entries(PAGES))
  for (const [view, options] of Object.entries(VIEWS))
    await shot(path, `images/${name}-${view}.png`, options, undefined, PREPARE[name])

async function openStep(page, step) {
  if (step === 'intro') return
  await page.fill('#who-name', 'Guide reader')
  await page.selectOption('#who-role', 'engineer')
  await page.click('#start')
  await page.evaluate(id => (location.hash = id), step)
  await page.waitForSelector('.dr-step')
  const frame = page.locator('.dr-frame iframe')
  if (await frame.count())
    await (await frame.elementHandle()).contentFrame().then(f => f.waitForLoadState('load'))
  await page.waitForTimeout(500)
}
for (const [name, step] of Object.entries(REVIEW_STEPS))
  for (const [view, options] of Object.entries(VIEWS))
    await shot(REVIEW, `images/review-${name}-${view}.png`, options, undefined, page =>
      openStep(page, step),
    )

await browser.close()
console.log('shots: wrote the pictures of site/')
