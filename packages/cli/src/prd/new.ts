import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { escapeHtml, parse } from '../core/html'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { DATE, SLUG } from '../core/repo'
import { buildPageText } from '../one-pager/one-pager'
import { buildPage } from './build'
import { prdConfig, regimeKey } from './check'
import { inside } from './diagrams'
import { backLink } from './links'
import { buildIdeaText } from '../idea/idea'

export interface NewPage {
  slug: string
  title: string
  owner: string
  /** YYYY-MM-DD. It names the folder and goes into the page. */
  date: string
}

/** Throws when the slug or the date of a new page is not safe as a folder name and as page text. */
export function checkNames({ slug, date }: NewPage): void {
  if (!SLUG.test(slug)) throw new UsageError(`slug must be kebab-case: ${JSON.stringify(slug)}`)
  if (!DATE.test(date)) throw new UsageError(`date must be YYYY-MM-DD: ${JSON.stringify(date)}`)
}

/**
 * Returns the header cell that links another page of the repo: `<a href="…">title</a>`, with a link
 * relative to the new page. The link text is the `h1` of the target, else its folder name.
 *
 * @param dir - The folder of the target page, relative to the repo root.
 * @throws UsageError when `<dir>/index.html` is not in the repo.
 */
export function pageLink(root: string, dir: string, from: string, what: string): string {
  const target = resolve(root, dir, 'index.html')
  if (!inside(target, root) || !existsSync(target) || !statSync(target).isFile()) {
    throw new UsageError(`no ${what} at ${join(dir, 'index.html')}`)
  }
  const h1 = parse(readFileSync(target, 'utf8'))
    .findAll('h1')[0]
    ?.text()
    .split(/\s+/)
    .filter(Boolean)
    .join(' ')
  const href = relative(dirname(from), target).split(sep).join('/')
  return `<a href="${escapeHtml(href)}">${escapeHtml(h1 || dirname(href).split('/').pop()!)}</a>`
}

/**
 * The notice for a PRD whose one-pager is not approved, or undefined. The plan can still change,
 * so the PRD stays a draft.
 */
export function onePagerNotice(root: string, dir: string): string | undefined {
  const status =
    parse(readFileSync(resolve(root, dir, 'index.html'), 'utf8'))
      .findAll('dd')
      .find(dd => dd.attrs['data-meta'] === 'status')?.attrs['data-status'] ?? ''
  return ['approved', 'building', 'shipped'].includes(status)
    ? undefined
    : `the one-pager ${dir} has the status ${status || '(none)'}: it is not approved. Keep the PRD in the status Draft until the user approves the one-pager.`
}

const REGIME_ROW = (name: string) =>
  `      <tr data-regime="${regimeKey(name)}" data-applies="tbd"><td>${escapeHtml(name)}</td><td><span class="tag">TBD</span></td>` +
  `<td>{{Does ${name} apply to this change, and why? If it applies, link the requirement that handles it.}}</td></tr>`

/**
 * Makes `<docs folder>/<date>-<slug>/index.html` from the template of the variant, with empty
 * runtime blocks, and writes the PRD index again. With a one-pager, it also writes the link to the new PRD into
 * `dd[data-meta="prd"]` of the one-pager and builds the one-pager. Returns the path of the new page.
 *
 * @throws UsageError when a name is bad, the page exists, or the one-pager is not there or has no PRD cell.
 */
export function newPrd(
  root: string,
  opts: NewPage & { greenfield?: boolean; onePager?: string; idea?: string },
): string {
  checkNames(opts)
  const pages = docsDir(loadConfig(root), 'prd')
  const path = join(root, pages, `${opts.date}-${opts.slug}`, 'index.html')
  if (existsSync(path)) throw new UsageError(`${relative(root, path)} exists`)
  const text = fillTemplate(root, path, opts)
  buildPage(text, root) // before mkdir: an error leaves no folder that stops a second try
  const back = { cell: 'prd', to: path, label: opts.title }
  const linksBack: (() => void)[] = []
  if (opts.onePager) {
    const build = (page: string) => buildPageText(page, root)
    linksBack.push(backLink(root, { ...back, dir: opts.onePager, build }))
  }
  if (opts.idea) {
    const dir = opts.idea
    const build = (page: string) => buildIdeaText(page, root, resolve(root, dir))
    linksBack.push(backLink(root, { ...back, dir, build }))
  }
  mkdirSync(dirname(path), { recursive: true })
  // The runtime blocks stay empty, so the first file that the author reads is small. `build` fills them.
  writeFileSync(path, text)
  for (const write of linksBack) write()
  updateIndex(root, 'prd')
  return path
}

type NewPrd = Parameters<typeof newPrd>[1]

/** The template of the variant. With no regime in the config, it has no compliance section. */
function templateOf(greenfield: boolean | undefined, regimes: string[]): string {
  const name = greenfield ? 'template-greenfield.html' : 'template.html'
  const template = readFileSync(assetDir('prd', name), 'utf8')
  return regimes.length
    ? template
    : template.replace(/<section id="compliance">[\s\S]*?<\/section>\n\n/, '')
}

/** The link to the one-pager as a chip of the summary. */
const chipOf = (link: string): string =>
  ' ' + link.replace('<a ', '<a class="chip" ').replace('">', '">One-pager: ')

/** The text of the new page at `path`, with its names, its links and its compliance rows. */
function fillTemplate(root: string, path: string, opts: NewPrd): string {
  const { regimes } = prdConfig(root)
  const template = templateOf(opts.greenfield, regimes)
  const onePager = opts.onePager && pageLink(root, opts.onePager, path, 'one-pager')
  const idea = opts.idea && pageLink(root, opts.idea, path, 'idea')
  return template
    .replaceAll('{{TITLE}}', () => escapeHtml(opts.title))
    .replaceAll('{{OWNER}}', () => escapeHtml(opts.owner))
    .replaceAll('{{DATE}}', opts.date)
    .replace('{{REGIMES}}', () => regimes.map(REGIME_ROW).join('\n'))
    .replace('{{ONE_PAGER}}', () => onePager || 'None')
    .replace('{{IDEA}}', () => idea || 'None')
    .replace('{{ONE_PAGER_CHIP}}', () => (onePager ? chipOf(onePager) : ''))
}
