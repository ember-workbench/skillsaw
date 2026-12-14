// A page as a Linear document. The text is the Markdown of the page (`skillsaw markdown`), in the
// form that the Linear editor reads: the title is the title of the document, a callout links the
// live page for the interactive parts, each mock-up is a picture, and the interview record and the
// changelog are collapsible sections. The CLI calls no network: the agent uploads the pictures,
// saves the document with its Linear tool, then runs `tree publish-record <key> --linear <url>`.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, extname, join, posix } from 'node:path'
import { pathToFileURL } from 'node:url'
import { UsageError } from '../core/command'
import { parse, type Node } from '../core/html'
import { pageUrl } from '../core/tracker'
import { pageMarkdown } from '../markdown/page'
import { LINEAR_URL, TREE_KEY } from '../tree/core'
import { absHref, bundleUrl, keyOf, linkedKey, readRepo, readTree, sha256 } from '../tree/tree'
import { loadPlaywright, resolvePlaywright } from '../walkthrough/playwright'
import { PUBLISH_DIR } from './publish'

/** The start of the address of a picture before its upload. The agent replaces it. */
export const UPLOAD = 'skillsaw-upload:'

export interface LinearOptions {
  /** The URL of the interactive page, if it has one. */
  live?: string
  /** The URL of a link of the page that is not absolute, or undefined: then only its text stays. */
  link(href: string): string | undefined
  /** The URL of a file of the page folder, such as `ui/place-hold.html`, or undefined. */
  file(href: string): string | undefined
  /** The Markdown of the picture of a mock-up or a local image, or undefined when it has none. */
  media(href: string, alt: string): string | undefined
}

const FENCE = /^\s*(```|~~~)/
const LINK = /(!?)\[((?:\\.|[^\]\\])*)\]\((<[^>]*>|[^)\s]*)\)/g
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const FOLDED = new Set(['interview record', 'changes', 'changelog'])

const unwrap = (href: string) => (href.startsWith('<') ? href.slice(1, -1) : href)

/** The callout at the top of the document. */
function callout(live: string | undefined, source: string | undefined): string[] {
  const where = live
    ? `Open [the live page](${live}) to use the tabs, the mock-ups and the buttons.`
    : `The interactive page is ${source ? `\`${source}/index.html\`` : 'the page'} in the repo.`
  return [
    '> [!NOTE]',
    `> skillsaw wrote this document from a page of the repo. ${where} Change the page in the repo, not this text: the next publish replaces it.`,
    '',
  ]
}

/** One line of text out of a code block: the links and the pictures. */
function lineOf(line: string, o: LinearOptions): string | undefined {
  const whole = /^\s*\[(Embedded page)(?:: ((?:\\.|[^\]\\])*))?\]\((<[^>]*>|[^)\s]*)\)\s*$/.exec(
    line,
  )
  if (whole) {
    const alt = whole[2] ?? 'Mock-up'
    const picture = o.media(unwrap(whole[3]!), alt)
    if (picture) return picture
    return o.live ? `*Mock-up: ${alt}. Open the live page to use it.*` : `*Mock-up: ${alt}.*`
  }
  const full = /^\s*\[Open full page\]\((<[^>]*>|[^)\s]*)\)\s*$/.exec(line)
  if (full) {
    const href = unwrap(full[1]!)
    if (SCHEME.test(href)) return line
    const url = o.file(href)
    return url ? `[Open full page](${url})` : undefined
  }
  return line.replace(LINK, (all, bang: string, text: string, raw: string) => {
    const href = unwrap(raw)
    if (SCHEME.test(href)) return all
    if (bang) return o.media(href, text) ?? (text ? `[Image: ${text}]` : '')
    if (href.startsWith('#')) return text
    const url = o.link(href)
    return url ? `[${text}](${url})` : text
  })
}

/**
 * The Markdown of a page as the text of a Linear document. Pure.
 *
 * @param md the Markdown of the page, as `skillsaw markdown` gives it.
 * @param source the folder of the page in the repo, for the callout when there is no live page.
 */
export function linearMarkdown(
  md: string,
  o: LinearOptions,
  source?: string,
): { title: string; content: string } {
  const lines = md.replace(/\r\n/g, '\n').split('\n')
  const first = lines.findIndex(l => /^# /.test(l))
  const title = first < 0 ? '' : lines[first]!.slice(2).trim()
  if (first >= 0) lines.splice(first, 1)
  while (lines.length && lines[0]!.trim() === '') lines.shift()

  const out: string[] = callout(o.live, source)
  let fence: string | undefined
  let folded = false
  const close = () => {
    if (!folded) return
    while (out.length && out[out.length - 1]!.trim() === '') out.pop()
    out.push('', '>>>', '')
    folded = false
  }
  for (const line of lines) {
    const mark = FENCE.exec(line)?.[1]
    if (fence) {
      out.push(line)
      if (mark === fence) fence = undefined
      continue
    }
    if (mark) {
      fence = mark
      out.push(line)
      continue
    }
    const h2 = /^## (.+)$/.exec(line)
    if (h2) {
      close()
      if (FOLDED.has(h2[1]!.trim().toLowerCase())) {
        out.push(`>>> ## ${h2[1]!.trim()}`)
        folded = true
        continue
      }
    }
    const next = lineOf(line, o)
    if (next !== undefined) out.push(next)
  }
  close()
  const content = out
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trimEnd()
  return { title, content: content + '\n' }
}

// ---------- the folder ----------

/** One picture to make: a mock-up page `from`, as a PNG file `to`. */
export interface Shot {
  from: string
  to: string
}

/** Makes the pictures of the mock-ups. Tests give a fake; the CLI uses Playwright. */
export type Shoot = (shots: Shot[]) => Promise<void>

export interface Upload {
  /** The address in document.md that the agent replaces with the URL of the upload. */
  placeholder: string
  path: string
  contentType: string
  size: number
}

export interface LinearFolder {
  key: string
  /** The folder: `.skillsaw/publish/<key>/linear/`. */
  dir: string
  title: string
  /** The absolute path of document.md, the text of the document. */
  document: string
  /** The Linear project of the document, or null: then the agent asks. */
  project: string | null
  /** The URL of the interactive page, or null. */
  live: string | null
  uploads: Upload[]
  /** The recorded document of the page, or null: then the agent makes a new document. */
  existing: { url: string; id: string; stale: boolean } | null
  warnings: string[]
}

const TYPES: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.svg': 'image/svg+xml',
}

/** The project link of the tracker cell of a header, when it is a Linear URL. */
function projectCell(doc: Node): string | undefined {
  const dd = doc
    .findAll('dd')
    .find(d => d.attrs['data-meta'] === 'tracker' && d.attrs['data-tracker'] === 'project')
  const href = dd?.findAll('a')[0]?.attrs.href
  return href && LINEAR_URL.test(href) ? href : undefined
}

/**
 * Writes the Linear form of a page into `.skillsaw/publish/<key>/linear/`: `document.md` and the
 * pictures in `images/`. It removes the files of an earlier run there.
 *
 * @param target a key, a page folder or a page file.
 * @param deps.shoot makes the pictures of the mock-ups; undefined: no pictures.
 * @throws UsageError when the target is not a page, or the page is not built.
 */
export async function linearFolder(
  root: string,
  target: string,
  deps: { shoot: Shoot | undefined; warnings?: string[] },
): Promise<LinearFolder> {
  const repo = readRepo(root)
  const key = keyOf(repo, target)
  if (key === TREE_KEY || key.endsWith('/index'))
    throw new UsageError('only a page goes to Linear, not an index or the knowledge base')
  const tree = readTree(root, repo.dir)
  const from = repo.files.get(key)!
  const file = join(root, from)
  const pageDir = dirname(file)
  const html = readFileSync(file, 'utf8')
  if (!/<!-- skillsaw:script -->[\s\S]*?<script/.test(html))
    throw new UsageError(
      `${from} is not built: run \`skillsaw ${key.split('/')[0]} build ${posix.dirname(from)}\``,
    )
  const doc = parse(html)

  const dir = join(root, PUBLISH_DIR, ...key.split('/'), 'linear')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(dir, { recursive: true })
  if (!existsSync(join(root, PUBLISH_DIR, '.gitignore')))
    writeFileSync(join(root, PUBLISH_DIR, '.gitignore'), '*\n')

  const tracker = repo.config.raw.tracker as Record<string, unknown> | undefined
  const pagesUrl = typeof tracker?.pagesUrl === 'string' ? tracker.pagesUrl : undefined
  const byPath = new Map([...repo.files].map(([k, p]) => [p, k]))

  // The live page: the own claude.ai link, the bundle that has the page, else under pagesUrl.
  const inBundle = !!tree.published[TREE_KEY]?.pages?.[key]
  const live =
    (tree.published[key]?.url ? absHref(repo, tree, key) : undefined) ??
    (inBundle ? bundleUrl(repo.config, tree, key) : undefined) ??
    absHref(repo, tree, key) ??
    null

  // The project: the page, the one-pager of a PRD, else tracker.docsProject.
  let project = projectCell(doc)
  if (!project && key.startsWith('prd/')) {
    const cell = doc.findAll('dd').find(d => d.attrs['data-meta'] === 'one-pager')
    for (const a of cell?.findAll('a') ?? []) {
      const other = linkedKey(from, a.attrs.href ?? '', byPath)
      const path = other && repo.files.get(other)
      if (path && existsSync(join(root, path)))
        project ??= projectCell(parse(readFileSync(join(root, path), 'utf8')))
    }
  }
  if (!project && typeof tracker?.docsProject === 'string' && LINEAR_URL.test(tracker.docsProject))
    project = tracker.docsProject

  const shots: Shot[] = []
  const uploads: Upload[] = []
  const names = new Set<string>()
  const media = (href: string, alt: string): string | undefined => {
    let rel: string
    try {
      rel = posix.normalize(decodeURIComponent(href.split('#')[0]!.split('?')[0]!))
    } catch {
      return undefined
    }
    if (rel.startsWith('..') || rel.startsWith('/')) return undefined
    const src = join(pageDir, ...rel.split('/'))
    if (!existsSync(src) || !statSync(src).isFile()) return undefined
    const ext = extname(rel).toLowerCase()
    const isPage = ext === '.html' || ext === '.htm'
    if (isPage && !deps.shoot) return undefined
    if (!isPage && !TYPES[ext]) return undefined
    const base = posix.basename(rel, ext).replace(/[^\w.-]+/g, '-')
    let name = `${base}${isPage ? '.png' : ext}`
    for (let n = 2; names.has(name); n++) name = `${base}-${n}${isPage ? '.png' : ext}`
    names.add(name)
    const to = join(dir, 'images', name)
    if (isPage) shots.push({ from: src, to })
    else {
      mkdirSync(dirname(to), { recursive: true })
      copyFileSync(src, to)
    }
    const placeholder = `${UPLOAD}images/${name}`
    uploads.push({ placeholder, path: to, contentType: TYPES[isPage ? '.png' : ext]!, size: 0 })
    return `![${alt}](${placeholder})`
  }

  const { title, content } = linearMarkdown(
    pageMarkdown(html),
    {
      ...(live ? { live } : {}),
      link: href => {
        const other = linkedKey(from, href, byPath)
        if (!other) return undefined
        return tree.linear?.[other]?.url ?? absHref(repo, tree, other)
      },
      file: href =>
        pagesUrl && !SCHEME.test(href) && !href.startsWith('/')
          ? pageUrl(root, posix.join(posix.dirname(from), href), pagesUrl)
          : undefined,
      media,
    },
    posix.dirname(from),
  )
  if (shots.length) await deps.shoot!(shots)
  for (const u of uploads) u.size = statSync(u.path).size
  const document = join(dir, 'document.md')
  writeFileSync(document, content)

  const record = tree.linear?.[key]
  const existing = record
    ? {
        url: record.url,
        id: record.url
          .replace(/[?#].*$/, '')
          .replace(/\/+$/, '')
          .split('/')
          .pop()!,
        stale: record.hash !== sha256(file),
      }
    : null
  return {
    key,
    dir,
    title,
    document,
    project: project ?? null,
    live,
    uploads,
    existing,
    warnings: deps.warnings ?? [],
  }
}

// ---------- the pictures, with Playwright ----------

interface ShotPage {
  goto(url: string): Promise<unknown>
  waitForLoadState(state: 'load'): Promise<void>
  evaluate(script: string): Promise<unknown>
  screenshot(options: { path: string; fullPage: boolean; animations: 'disabled' }): Promise<unknown>
}
interface ShotBrowser {
  newContext(options: object): Promise<{ newPage(): Promise<ShotPage>; close(): Promise<void> }>
  close(): Promise<void>
}

/**
 * The pictures of the mock-ups, with the Playwright of the host repo: one full-page PNG of each
 * mock-up at 1280 × 800. Undefined, with a warning, when the repo has no Playwright.
 */
export function playwrightShoot(root: string, warnings: string[]): Shoot | undefined {
  if (!resolvePlaywright(root)) {
    warnings.push(
      'no Playwright in this repo, so the mock-ups have no pictures. Install it (npm install --save-dev playwright, then npx playwright install chromium), or use --no-shots.',
    )
    return undefined
  }
  return async shots => {
    const pw = await loadPlaywright(root)
    const browser = (await pw.chromium.launch({ headless: true })) as unknown as ShotBrowser
    try {
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
      const page = await context.newPage()
      for (const s of shots) {
        await page.goto(pathToFileURL(s.from).href)
        await page.waitForLoadState('load')
        await page.evaluate('document.fonts.ready')
        mkdirSync(dirname(s.to), { recursive: true })
        await page.screenshot({ path: s.to, fullPage: true, animations: 'disabled' })
      }
      await context.close()
    } finally {
      await browser.close()
    }
  }
}
