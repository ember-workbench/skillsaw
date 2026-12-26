// The pages of the bundle: each page of the repo with no crumbs, with its runtime as assets, with
// its links to pages that stay out changed, and with its Markdown beside it.
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, posix } from 'node:path'
import { UsageError } from '../core/command'
import { stripCrumbs } from '../core/crumbs'
import { escapeHtml, parse, type Node } from '../core/html'
import type { Kind } from '../core/kinds'
import { inlineJs, inlineJson } from '../core/runtime'
import { itemMarkdown, pageMarkdown } from '../markdown/page'
import { ownFiles, TOP } from '../publish/publish'
import { TREE_KEY } from '../tree/core'
import { kbPath, linkedKey, type readRepo } from '../tree/tree'
import { CDN, integrity, vendorVersion, type Assets } from './assets'

export const OVERVIEW = 'overview.html'

const STYLE = /<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/
const SCRIPT = /<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/
const RECORDS = /(<script type="application\/json" id="records">)([\s\S]*?)(<\/script>)/

/** Where the full PRD is, for the last line of an item file. */
const FULL_IN_BUNDLE = 'the file `index.md` of the folder of the PRD'

/** The command that builds a page of each kind. */
const BUILD: Partial<Record<Kind, string>> = {
  'design-review': 'review build',
  quality: 'quality report',
}

/** What each page of one bundle needs. */
export interface Site {
  root: string
  repo: ReturnType<typeof readRepo>
  assets: Assets
  put(as: string, data: string | Buffer): void
  /** The key of each page by its repo path. */
  byPath: Map<string, string>
  /** Each page that stays out, with its public link when it has one. */
  out: Map<string, string | undefined>
}

/** One HTML file of the repo that goes into the bundle. */
export interface SourcePage {
  key: string
  /** The repo path. */
  from: string
  html: string
  /** The page link of the viewer. */
  link: string
}

/** What the viewer needs from a page of the bundle: its Markdown file and its sections. */
export interface AddedPage {
  md: string | undefined
  sections: { id: string; text: string }[]
}

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')

/** The id and the heading text of each section of the page, for the tree and the search. */
function sectionsOf(doc: Node): { id: string; text: string }[] {
  return doc
    .findAll('section')
    .filter(s => s.attrs.id)
    .flatMap(s => {
      const h2 = s.children.find((c): c is Node => typeof c !== 'string' && c.tag === 'h2')
      return h2 ? [{ id: s.attrs.id!, text: flat(h2.text()) }] : []
    })
}

/** True when the runtime blocks of the page are filled. */
const built = (html: string) =>
  STYLE.test(html) && (SCRIPT.exec(html)?.[0] ?? '').includes('<script')

/** The text of a page of the repo. Throws when the page is not built. */
export function readSource(root: string, key: string, from: string): string {
  const html = readFileSync(join(root, from), 'utf8')
  if (built(html)) return html
  const kind = key.split('/')[0] as Kind
  const cmd = BUILD[kind] ?? `${kind} build`
  throw new UsageError(`${from} is not built: run \`skillsaw ${cmd} ${posix.dirname(from)}\``)
}

/** The way from a file of the bundle to its root: `../` for each folder. */
const upFrom = (as: string) => '../'.repeat(as.split('/').length - 1)

/** The path of a repo file in the bundle: under the folder of the knowledge base. */
export function bundlePath({ dir }: Site['repo'], path: string): string {
  const rel = posix.relative(dir, path)
  if (rel.startsWith('..'))
    throw new UsageError(
      `${path} is not in the folder of the knowledge base (${dir}), so the bundle cannot have it`,
    )
  return rel
}

/** The script that sends a page opened alone (no viewer) to the viewer, at its page link and part. */
function redirect(viewer: string, link: string): string {
  const js =
    `(function(){if(window.parent!==window||/[?&]kb=1(&|$)/.test(location.search))return;` +
    `var p=location.hash.slice(1);location.replace(${JSON.stringify(viewer)}+` +
    (link ? `${JSON.stringify(`#${link}`)}+(p?'--'+p:''))})()` : `(p?'#'+p:''))})()`)
  return `<script>${inlineJs(js)}</script>\n`
}

/** The comment and the link that tell an agent where the Markdown of a page is. */
function pointer(items: string[]): string {
  const item = items.length
    ? ` The context of one work item is items/<id>.md, for example items/${items[0]}.md.`
    : ''
  return (
    '<link rel="alternate" type="text/markdown" href="index.md" title="This page as Markdown">\n' +
    `<!-- For an LLM: the file index.md of this folder is the text of this page as Markdown, with the Mermaid source of each diagram.${item} The file index.md at the root of the bundle lists each page. -->\n`
  )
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

/**
 * Each link to a page that stays out of the bundle gets the public link of the page, or becomes
 * text when the page has none. A kind index loses the rows of those pages.
 */
function cutExcluded(html: string, from: string, { byPath, out }: Site): string {
  if (!out.size) return html
  const target = (href: string) => {
    const key = linkedKey(from, href.replaceAll('&amp;', '&'), byPath)
    return key && out.has(key) ? { url: out.get(key) } : undefined
  }
  return html
    .replace(
      /<a\b([^>]*?)\shref="([^"]*)"([^>]*)>([\s\S]*?)<\/a>/g,
      (all, before: string, href: string, after: string, inner: string) => {
        const t = target(href)
        if (!t) return all
        if (!t.url) return `<span>${inner}</span>`
        const part = href.includes('#') ? href.slice(href.indexOf('#')) : ''
        return `<a${before} href="${escapeHtml(t.url + part)}"${after}>${inner}</a>`
      },
    )
    .replace(RECORDS, (all, open: string, json: string, close: string) => {
      const rows = readRows(json)
      if (!rows) return all
      const kept = rows.filter(r => !(typeof r?.href === 'string' && target(r.href)))
      return open + inlineJson(kept) + close
    })
}

/** The Markdown file of a link to a page: `index.md` in the folder of the page. */
function markdownHref(href: string): string {
  const cut = href.search(/[?#]/)
  const path = cut === -1 ? href : href.slice(0, cut)
  const rest = cut === -1 ? '' : href.slice(cut)
  const md = /\.html?$/i.test(path)
    ? path.replace(/[^/]*\.html?$/i, 'index.md')
    : `${path.replace(/\/+$/, '')}/index.md`
  return md + rest
}

/** True for a report page: a browser draws its text, so it has no Markdown. */
const isReport = (key: string) => key.startsWith('quality/') && key !== 'quality/index'

/**
 * The Markdown links: a link to a page of the bundle opens the Markdown of the page, and a link
 * to the knowledge base page opens the map. A quality report has no Markdown, so its link stays.
 */
function markdownLinks(html: string, from: string, { repo, byPath, out }: Site): string {
  const linkable = new Map(byPath).set(kbPath(repo.dir), TREE_KEY)
  return html.replace(
    /(<a\b[^>]*?\shref=")([^"]*)(")/g,
    (all, before: string, href: string, after: string) => {
      const raw = href.replaceAll('&amp;', '&')
      const key = linkedKey(from, raw, linkable)
      if (!key || out.has(key) || isReport(key)) return all
      return before + escapeHtml(markdownHref(raw)) + after
    },
  )
}

/** The place of a page in the bundle, for the links to its assets and its vendor files. */
interface Place {
  /** The way to the root of the bundle. */
  up: string
  /** The folder of the vendor files of its kind, in the repo. */
  vendor: string
}

/** Puts a vendor file into the bundle, and gives its link. Undefined: the file is not there. */
function vendorLink({ assets }: Site, { up, vendor }: Place, name: string): string | undefined {
  const file = join(vendor, name)
  return existsSync(file) ? up + assets.bytes(name, readFileSync(file)) : undefined
}

/** The tag of a vendor script from the CDN, at the version of the vendor file. The mode `cdn` only. */
function cdnTag({ assets }: Site, { vendor }: Place, name: string): string | undefined {
  if (assets.mode !== 'cdn') return undefined
  const lib = name.replace(/\.min\.js$/, '')
  const licence = join(vendor, name.replace(/\.min\.js$/, '.LICENSE.txt'))
  const version = vendorVersion(licence, lib)
  const file = join(vendor, name)
  if (!version || !existsSync(file)) return undefined
  return `<script src="${CDN}/${lib}@${version}/dist/${name}" integrity="${integrity(readFileSync(file))}" crossorigin="anonymous"></script>`
}

/** The tag of a vendor script: from the CDN, else a file of the bundle, else as it is. */
function vendorTag(site: Site, place: Place, tag: string, name: string): string {
  const cdn = cdnTag(site, place, name)
  if (cdn) return cdn
  const src = vendorLink(site, place, name)
  return src ? `<script src="${src}"></script>` : tag
}

/**
 * The page with the styles and the scripts of its runtime blocks as assets or CDN links.
 *
 * @param as the path of the page in the bundle.
 * @param pageDir the folder of the page in the repo.
 */
export function externalize(site: Site, html: string, as: string, pageDir: string): string {
  const { assets } = site
  const place: Place = { up: upFrom(as), vendor: join(pageDir, '..', '_assets') }
  const scripts = (block: string) =>
    block.replace(/<script>\n([\s\S]*?)<\/script>/g, (_all, js: string) =>
      assets.script(js, place.up),
    )
  return html
    .replace(STYLE, block =>
      scripts(block).replace(/<style>\n([\s\S]*?)<\/style>/g, (_all, css: string) =>
        assets.style(css, place.up),
      ),
    )
    .replace(SCRIPT, block =>
      scripts(block)
        .replace(/<script src="\.\.\/_assets\/([\w.-]+)"><\/script>/g, (all, name: string) =>
          vendorTag(site, place, all, name),
        )
        .replace(
          /\.\.\/_assets\/([\w.-]+)/g,
          (all, name: string) => vendorLink(site, place, name) ?? all,
        ),
    )
}

/** The ids of the work items of a page. */
function itemIds(doc: Node, from: string): string[] {
  const items = doc
    .findAll('article')
    .filter(a => a.classes().has('work') || a.classes().has('future'))
    .map(a => a.attrs.id ?? '')
    .filter(Boolean)
  // The id is the name of a file. A slash in it puts the file out of the bundle.
  const outside = items.find(id => /[\\/]/.test(id))
  if (outside !== undefined)
    throw new UsageError(`${from}: the id "${outside}" of a work item has a slash`)
  return items
}

/** The Markdown of a page, or undefined for a page whose text a browser draws. */
function markdownOf(html: string): string | undefined {
  try {
    return pageMarkdown(html)
  } catch (e) {
    if (!(e instanceof UsageError)) throw e
    return undefined
  }
}

/** Puts index.md and the file of each work item beside a page. Returns the path of index.md. */
function putMarkdown(site: Site, page: SourcePage, dir: string, items: string[]) {
  if (page.key === TREE_KEY) return undefined
  const source = markdownLinks(page.html, page.from, site)
  const md = markdownOf(source)
  if (md === undefined) return undefined
  const as = posix.join(dir, 'index.md')
  site.put(as, md)
  for (const id of items)
    site.put(posix.join(dir, 'items', `${id}.md`), itemMarkdown(source, id, FULL_IN_BUNDLE))
  return as
}

/** Puts one HTML file of the repo into the bundle, with its Markdown. */
export function addPage(site: Site, page: SourcePage): AddedPage {
  const { key, from, link } = page
  const as = key === TREE_KEY ? OVERVIEW : bundlePath(site.repo, from)
  const html = cutExcluded(stripCrumbs(page.html), from, site)
  const doc = parse(html)
  const items = itemIds(doc, from)
  // The Markdown, before the runtime moves: it reads the styles of the page.
  const md = putMarkdown(site, { ...page, html }, posix.dirname(as), items)
  const text = externalize(site, html, as, dirname(join(site.root, from)))
  const top = TOP.exec(text)![0].length
  const head = redirect(`${upFrom(as)}index.html`, link) + (md === undefined ? '' : pointer(items))
  site.put(as, text.slice(0, top) + head + text.slice(top))
  return { md, sections: sectionsOf(doc) }
}

/** Puts the files of the folder of a page that the page uses into the bundle. */
export function addOwnFiles({ root, repo, put }: Site, { from, html }: SourcePage): void {
  const pageDir = dirname(join(root, from))
  const dir = posix.dirname(bundlePath(repo, from))
  for (const rel of ownFiles(pageDir, html))
    put(posix.join(dir, rel), readFileSync(join(pageDir, ...rel.split('/'))))
}
