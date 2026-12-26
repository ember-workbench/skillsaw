// The publish folder of a page: the files that go to claude.ai as one artifact with several files.
// The page keeps its text and moves the styles and the scripts of the runtime into files, so an
// agent that reads the artifact gets a small index.html. index.md is the text of the page as
// Markdown, and items/<id>.md is the context of one work item of a PRD: an agent reads those, not
// the HTML. The page in the repo does not change.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { parse } from '../core/html'
import { inlineJson } from '../core/runtime'
import { itemMarkdown, pageMarkdown } from '../markdown/page'
import { TREE_KEY } from '../tree/core'
import { hrefOf, kbPath, keyOf, linkedKey, readRepo, readTree } from '../tree/tree'

/** The folder of the publish folders, in the config folder of the repo. */
export const PUBLISH_DIR = '.skillsaw/publish'

/** Where the full PRD is, for the last line of an item file. */
export const FULL_IN_ARTIFACT = 'the file `index.md` of the same artifact'

const STYLE = /<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/
const SCRIPT = /<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/
const RECORDS = /(<script type="application\/json" id="records">)([\s\S]*?)(<\/script>)/
const HTTP = /^https?:\/\//
export const TOP =
  /^\s*(?:<!doctype[^>]*>\s*)?(?:<html\b[^>]*>\s*)?(?:<head\b[^>]*>\s*)?(?:<meta\s+charset[^>]*>\n?)?/i
const SCHEME = /^[a-z][a-z0-9+.-]*:/i

export interface PublishFile {
  /** The path of the file in the artifact, such as `assets/skillsaw.css`. */
  as: string
  /** The absolute path of the file on the disk. */
  path: string
}

export interface Published {
  /** The key of the page in the tree, such as `prd/2026-12-01-slug`, `prd/index` or `tree`. */
  key: string
  /** The absolute path of the publish folder. */
  dir: string
  /** index.html, index.md, then the other files in the order of their path. */
  files: PublishFile[]
}

/**
 * Each link to a page of the repo that has a link outside the repo (its claude.ai link, or a URL
 * under `tracker.pagesUrl`) gets that link. The anchor stays. A link with no such URL stays as it is.
 * The rows of a kind index are data (`script#records`), not links: each `href` there gets the same.
 */
function relink(html: string, from: string, root: string): string {
  const repo = readRepo(root)
  const tree = readTree(root, repo.dir)
  const byPath = new Map([...repo.files].map(([k, p]) => [p, k]))
  byPath.set(kbPath(repo.dir), TREE_KEY)
  const outside = (href: string): string | undefined => {
    const key = linkedKey(from, href, byPath)
    if (!key) return undefined
    const url = hrefOf(repo, tree, key, from)
    if (!HTTP.test(url)) return undefined
    return url + (href.includes('#') ? href.slice(href.indexOf('#')) : '')
  }
  return html
    .replace(
      /(<a\b[^>]*?\shref=")([^"]*)(")/g,
      (all, before: string, href: string, after: string) => {
        const url = outside(href.replaceAll('&amp;', '&'))
        return url ? `${before}${url.replaceAll('&', '&amp;')}${after}` : all
      },
    )
    .replace(RECORDS, (all, open: string, json: string, close: string) => {
      const rows = readRows(json)
      if (!rows) return all
      for (const row of rows) {
        const url = typeof row?.href === 'string' ? outside(row.href) : undefined
        if (url) row.href = url
      }
      return open + inlineJson(rows) + close
    })
}

/** The rows of a kind index, or undefined when the text is not a JSON list. */
function readRows(json: string): Record<string, unknown>[] | undefined {
  try {
    const rows: unknown = JSON.parse(json)
    return Array.isArray(rows) ? rows : undefined
  } catch {
    return undefined
  }
}

/** The path in the folder of the page of a reference at `at`, or undefined: it cannot be decoded. */
function pathOf(ref: string, at: string): string | undefined {
  try {
    return posix.normalize(posix.join(at, decodeURIComponent(ref)))
  } catch {
    return undefined
  }
}

/** True for a path that never goes: out of the folder, the page itself, or data. */
function neverGoes(rel: string): boolean {
  const parts = rel.split('/')
  return (
    rel.startsWith('..') ||
    rel === 'index.html' ||
    parts.some(p => p.startsWith('.')) ||
    /\.json$/i.test(rel) ||
    parts[0] === 'responses'
  )
}

/** The path of the file that a quoted string names, or undefined: it names no file of the folder. */
function fileRef(quoted: string, at: string): string | undefined {
  const ref = quoted.split('#')[0]!.split('?')[0]!
  if (!ref || SCHEME.test(ref) || ref.startsWith('/')) return undefined
  const rel = pathOf(ref, at)
  return rel === undefined || neverGoes(rel) ? undefined : rel
}

const isFile = (path: string) => existsSync(path) && statSync(path).isFile()

/**
 * The files in the folder of the page that the page uses: each attribute value or quoted string
 * that is a relative path to a file in the folder, and the same in each HTML file that it copies.
 * A data file (`.json`) and a response (`responses/`) never go: the page has what it shows of
 * them, and a raw response can have the name of a reviewer that the page does not show.
 */
export function ownFiles(
  dir: string,
  html: string,
  found = new Set<string>(),
  at = '',
): Set<string> {
  for (const m of html.matchAll(/(["'])([^"'\s<>{}()]+?)\1/g)) {
    const rel = fileRef(m[2]!, at)
    if (rel === undefined || found.has(rel)) continue
    const file = join(dir, ...rel.split('/'))
    if (!isFile(file)) continue
    found.add(rel)
    if (/\.html?$/i.test(rel)) ownFiles(dir, readFileSync(file, 'utf8'), found, posix.dirname(rel))
  }
  return found
}

/** The comment and the link that tell an agent where the Markdown is. */
function pointer(items: string[]): string {
  const item = items.length
    ? ` The context of one work item is items/<id>.md, for example items/${items[0]}.md.`
    : ''
  return (
    '<link rel="alternate" type="text/markdown" href="index.md" title="This page as Markdown">\n' +
    `<!-- For an LLM: the file index.md of this folder is the text of this page as Markdown, with the Mermaid source of each diagram.${item} -->\n`
  )
}

/** The page text. Throws when the runtime blocks are empty: `build` did not run. */
function readBuilt(root: string, from: string, kind: string): string {
  const source = readFileSync(join(root, from), 'utf8')
  const script = SCRIPT.exec(source)?.[0] ?? ''
  if (!STYLE.test(source) || !script.includes('<script'))
    throw new UsageError(
      `${from} is not built: run \`skillsaw ${kind} build ${posix.dirname(from)}\``,
    )
  return source
}

/** A publish folder that is open for writing. */
interface Folder {
  dir: string
  /** The path of each file that it has now. */
  written: Set<string>
  put(as: string, data: string | Buffer): void
}

/** Makes the publish folder of a key empty. */
function openFolder(root: string, key: string): Folder {
  const base = join(root, PUBLISH_DIR)
  const dir = join(base, ...key.split('/'))
  mkdirSync(base, { recursive: true })
  writeFileSync(join(base, '.gitignore'), '*\n')
  rmSync(dir, { recursive: true, force: true })
  mkdirSync(join(dir, 'assets'), { recursive: true })
  const written = new Set<string>()
  const put = (as: string, data: string | Buffer) => {
    const path = join(dir, ...as.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
    written.add(as)
  }
  return { dir, written, put }
}

/** The Markdown of the page, from the page with its styles. A quality report has none with no browser. */
function markdownOf(html: string): string | undefined {
  try {
    return pageMarkdown(html)
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    return undefined
  }
}

/** The ids of the work items of the page. */
function itemIds(html: string, from: string): string[] {
  const items = parse(html)
    .findAll('article')
    .filter(a => a.classes().has('work') || a.classes().has('future'))
    .map(a => a.attrs.id ?? '')
    .filter(Boolean)
  // The id is the name of a file. A slash in it writes the file out of the publish folder.
  const outside = items.find(id => /[\\/]/.test(id))
  if (outside !== undefined)
    throw new UsageError(`${from}: the id "${outside}" of a work item has a slash`)
  return items
}

/** Writes index.md and the file of each work item. Returns the pointer to them for the page. */
function putMarkdown(folder: Folder, html: string, from: string): string {
  const markdown = markdownOf(html)
  const items = itemIds(html, from)
  if (markdown === undefined) return ''
  folder.put('index.md', markdown)
  for (const id of items) folder.put(`items/${id}.md`, itemMarkdown(html, id, FULL_IN_ARTIFACT))
  return pointer(items)
}

/** Moves the head script and the styles of the style block into files. */
const moveStyle = (block: string, folder: Folder): string =>
  block
    .replace(/<script>\n([\s\S]*?)<\/script>/, (_all, js: string) => {
      // The embed mark of the head (embed-head.js) stays in the head: it runs before the body.
      folder.put('assets/skillsaw-head.js', js)
      return '<script src="assets/skillsaw-head.js"></script>'
    })
    .replace(/<style>\n([\s\S]*?)<\/style>/, (_all, css: string) => {
      folder.put('assets/skillsaw.css', css)
      return '<link rel="stylesheet" href="assets/skillsaw.css">'
    })

/** Copies a vendor file of `../_assets` and its licence to `assets/`. False: the file is not there. */
function putVendor(folder: Folder, assets: string, name: string): boolean {
  const vendor = join(assets, name)
  if (!existsSync(vendor)) return false
  folder.put(`assets/${name}`, readFileSync(vendor))
  const licence = name.replace(/\.min\.js$/, '.LICENSE.txt')
  const notice = join(assets, licence)
  if (licence !== name && existsSync(notice)) folder.put(`assets/${licence}`, readFileSync(notice))
  return true
}

/** Moves each script of the script block into a file, in the same order. */
function moveScripts(block: string, folder: Folder, assets: string): string {
  let n = 0
  return block
    .replace(/<script>\n([\s\S]*?)<\/script>/g, (_all, js: string) => {
      const as = `assets/skillsaw-${++n}.js`
      folder.put(as, js)
      return `<script src="${as}"></script>`
    })
    .replace(/\.\.\/_assets\/([\w.-]+)/g, (all, name: string) =>
      putVendor(folder, assets, name) ? `assets/${name}` : all,
    )
}

/** Copies the files of the folder of the page that the page uses: mock-ups, screenshots, data. */
function copyOwn(folder: Folder, pageDir: string, source: string): void {
  for (const rel of ownFiles(pageDir, source)) {
    if (folder.written.has(rel)) continue
    const to = join(folder.dir, ...rel.split('/'))
    mkdirSync(dirname(to), { recursive: true })
    copyFileSync(join(pageDir, ...rel.split('/')), to)
    folder.written.add(rel)
  }
}

const FIRST = ['index.html', 'index.md']
const rank = (as: string) => (FIRST.includes(as) ? FIRST.indexOf(as) : FIRST.length)

/** index.html, index.md, then the other files in the order of their path. */
function byRank(a: string, b: string): number {
  if (rank(a) !== rank(b)) return rank(a) - rank(b)
  return a < b ? -1 : 1
}

/**
 * Writes the publish folder of a page, a kind index or the knowledge base into
 * `.skillsaw/publish/<key>/`, and removes the files of an earlier publish there.
 *
 * @param target a key (`prd/2026-12-01-slug`, `prd/index`, `tree`), a page folder or a page file.
 * @throws UsageError when the target is not a page of the tree, or when the page is not built.
 */
export function publishFolder(root: string, target: string): Published {
  const repo = readRepo(root)
  const key = keyOf(repo, target)
  if (key === TREE_KEY)
    throw new UsageError('the knowledge base goes to claude.ai as one bundle: run `publish tree`')
  const from = repo.files.get(key)!
  const source = readBuilt(root, from, key.split('/')[0]!)
  const folder = openFolder(root, key)
  const pageDir = dirname(join(root, from))

  const html = relink(source, from, root)
  const hint = putMarkdown(folder, html, from)
  // The styles and the scripts of the runtime, as files. A vendor file in ../_assets goes to assets/.
  const page = html
    .replace(STYLE, block => moveStyle(block, folder))
    .replace(SCRIPT, block => moveScripts(block, folder, join(pageDir, '..', '_assets')))
  // After the doctype, the <html> and <head> tags and the charset: a tag before the doctype puts
  // the page in quirks mode, and the charset must stay in the first bytes.
  const at = TOP.exec(page)![0].length
  folder.put('index.html', page.slice(0, at) + hint + page.slice(at))
  if (!key.endsWith('/index')) copyOwn(folder, pageDir, source)

  const files = [...folder.written]
    .sort(byRank)
    .map(as => ({ as, path: join(folder.dir, ...as.split('/')) }))
  return { key, dir: folder.dir, files }
}

/** The total size of the files, in bytes. */
export const sizeOf = (files: PublishFile[]): number =>
  files.reduce((sum, f) => sum + statSync(f.path).size, 0)

/** The path of the folder, relative to the root, with forward slashes. */
export const shownDir = (root: string, dir: string): string =>
  relative(resolve(root), dir).split(sep).join('/')
