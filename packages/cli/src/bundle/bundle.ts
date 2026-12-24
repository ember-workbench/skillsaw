// The bundle of the knowledge base: one artifact for each page of the knowledge base. `publish tree`
// writes it to .skillsaw/publish/tree/ (or --out):
//   index.html             the viewer: the tree, the crumbs, the search and the frames of the pages
//   tree.json              the data of the viewer: groups, projects, pages, sections and links
//   index.md, llms.txt     the Markdown map, for an agent
//   overview.html          the knowledge base page, which the viewer shows as its overview
//   <kind>/<folder>/       each page at its path under the docs folder, with index.md, items/<id>.md
//                          and the files of the page folder that the page uses
//   <kind>/index.html      each kind index
//   assets/                each style and script one time, named by its hash (or jsDelivr links)
// A page in the bundle has no crumbs block: the viewer gives the tree and the links. The pages in
// the repo do not change.
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join, posix, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { stripCrumbs } from '../core/crumbs'
import { escapeHtml, parse, type Node } from '../core/html'
import { KINDS, type Kind } from '../core/kinds'
import { assetDir } from '../core/paths'
import { buildText, inlineJs, inlineJson } from '../core/runtime'
import { itemMarkdown, pageMarkdown } from '../markdown/page'
import { ownFiles, PUBLISH_DIR, TOP } from '../publish/publish'
import { pageLink } from '../share/links'
import { maintenanceReports, techTree, TREE_KEY, type Page, type TreeNode } from '../tree/core'
import {
  kbPath,
  linkedKey,
  MAINTENANCE,
  overviewText,
  readRepo,
  readTree,
  treeGroups,
  viewerLadders,
} from '../tree/tree'
import { Assets, CDN, cliVersion, integrity, vendorVersion, type AssetMode } from './assets'
import { docsOf, type ViewerData, type ViewerDoc, type ViewerIndex } from './data'
import { mapText } from './map'
import { precheck } from './precheck'

/** The mark of a bundle viewer: `tree publish-record tree` reads only a folder that has it. */
export const BUNDLE_MARK = '<meta name="skillsaw:bundle" content="1">'
export const OVERVIEW = 'overview.html'
export const BUNDLE_DIR = `${PUBLISH_DIR}/tree`

const STYLE = /<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/
const SCRIPT = /<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/
const RECORDS = /(<script type="application\/json" id="records">)([\s\S]*?)(<\/script>)/
const HTTP = /^https?:\/\//
const DATE = /^\d{4}-\d{2}-\d{2}$/

/** Where the full PRD is, for the last line of an item file. */
const FULL_IN_BUNDLE = 'the file `index.md` of the folder of the PRD'

/** The command that builds a page of each kind. */
const BUILD: Partial<Record<Kind, string>> = {
  'design-review': 'review build',
  quality: 'quality report',
}

export interface BundleOptions {
  /** Where the runtime comes from. Default: `bundle.assets` of tree.json, else `cdn`. */
  assets?: AssetMode
  /** The folder to write, relative to the root or absolute. Default: .skillsaw/publish/tree. */
  out?: string
}

export interface Plan {
  /** The absolute path of the folder of the bundle. */
  dir: string
  mode: AssetMode
  cli: string
  /** Each file of the bundle by its path in the bundle, in the order of the build. */
  files: Map<string, string | Buffer>
  data: ViewerData
  warnings: string[]
}

const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')

/** The date of the last change of a page, else its date. */
const lastDate = (p: Page) =>
  p.changes
    .map(c => c.date)
    .filter(d => DATE.test(d))
    .sort()
    .at(-1) ?? p.date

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

/**
 * Each link to a page that stays out of the bundle gets the public link of the page, or becomes
 * text when the page has none. A kind index loses the rows of those pages.
 */
function cutExcluded(
  html: string,
  from: string,
  byPath: Map<string, string>,
  out: Map<string, string | undefined>,
): string {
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
      let rows: unknown
      try {
        rows = JSON.parse(json)
      } catch {
        return all
      }
      if (!Array.isArray(rows)) return all
      const kept = (rows as Record<string, unknown>[]).filter(
        r => !(typeof r?.href === 'string' && target(r.href)),
      )
      return open + inlineJson(kept) + close
    })
}

/** The bundle in memory. It writes nothing. */
export function planBundle(root: string, opts: BundleOptions = {}): Plan {
  const repo = readRepo(root)
  if (!repo.pages.length)
    throw new UsageError('the repo has no pages: the bundle needs one or more')
  const tree = readTree(root, repo.dir)
  const mode = opts.assets ?? tree.bundle?.assets ?? 'cdn'
  const cli = cliVersion()
  const exclude = new Set(tree.bundle?.exclude ?? [])
  const warnings: string[] = []
  for (const key of exclude)
    if (!repo.files.has(key))
      warnings.push(`tree.json: bundle.exclude names ${key}, which is not a page`)
  const files = new Map<string, string | Buffer>()
  const put = (as: string, data: string | Buffer) => files.set(as, data)
  const assets = new Assets(mode, cli, put)

  const pagesUrl = (repo.config.raw.tracker as Record<string, unknown> | undefined)?.pagesUrl
  const base =
    typeof pagesUrl === 'string' && HTTP.test(pagesUrl) ? pagesUrl.replace(/\/+$/, '') : ''
  const byPath = new Map([...repo.files].map(([k, p]) => [p, k]))
  const out = new Map(
    [...exclude]
      .filter(k => repo.files.has(k))
      .map(k => [k, base ? `${base}/${repo.files.get(k)}` : undefined]),
  )
  /** The path of a repo file in the bundle: under the folder of the knowledge base. */
  const at = (path: string) => {
    const rel = posix.relative(repo.dir, path)
    if (rel.startsWith('..'))
      throw new UsageError(
        `${path} is not in the folder of the knowledge base (${repo.dir}), so the bundle cannot have it`,
      )
    return rel
  }

  /**
   * The Markdown links: a link to a page of the bundle opens the Markdown of the page, and a link
   * to the knowledge base page opens the map. A quality report has no Markdown, so its link stays.
   */
  const linkable = new Map(byPath).set(kbPath(repo.dir), TREE_KEY)
  const mdLinks = (html: string, from: string) =>
    html.replace(/(<a\b[^>]*?\shref=")([^"]*)(")/g, (all, a: string, href: string, b: string) => {
      const raw = href.replaceAll('&amp;', '&')
      const key = linkedKey(from, raw, linkable)
      if (!key || out.has(key) || (key.startsWith('quality/') && key !== 'quality/index'))
        return all
      const cut = raw.search(/[?#]/)
      const path = cut === -1 ? raw : raw.slice(0, cut)
      const rest = cut === -1 ? '' : raw.slice(cut)
      const md = /\.html?$/i.test(path)
        ? path.replace(/[^/]*\.html?$/i, 'index.md')
        : `${path.replace(/\/+$/, '')}/index.md`
      return a + escapeHtml(md + rest) + b
    })

  /** The styles and the scripts of the runtime blocks, as assets or CDN links. */
  const externalize = (html: string, as: string, pageDir: string) => {
    const up = '../'.repeat(as.split('/').length - 1)
    const vendor = (name: string): string | undefined => {
      const file = join(pageDir, '..', '_assets', name)
      if (!existsSync(file)) return undefined
      return up + assets.bytes(name, readFileSync(file))
    }
    return html
      .replace(STYLE, block =>
        block
          .replace(/<script>\n([\s\S]*?)<\/script>/g, (_all, js: string) => assets.script(js, up))
          .replace(/<style>\n([\s\S]*?)<\/style>/g, (_all, css: string) => assets.style(css, up)),
      )
      .replace(SCRIPT, block =>
        block
          .replace(/<script>\n([\s\S]*?)<\/script>/g, (_all, js: string) => assets.script(js, up))
          .replace(/<script src="\.\.\/_assets\/([\w.-]+)"><\/script>/g, (all, name: string) => {
            // Mermaid from the CDN, at the version of the vendor file of the page.
            const licence = join(
              pageDir,
              '..',
              '_assets',
              name.replace(/\.min\.js$/, '.LICENSE.txt'),
            )
            const lib = name.replace(/\.min\.js$/, '')
            const version = mode === 'cdn' ? vendorVersion(licence, lib) : undefined
            const file = join(pageDir, '..', '_assets', name)
            if (version && existsSync(file))
              return `<script src="${CDN}/${lib}@${version}/dist/${name}" integrity="${integrity(readFileSync(file))}" crossorigin="anonymous"></script>`
            const src = vendor(name)
            return src ? `<script src="${src}"></script>` : all
          })
          .replace(/\.\.\/_assets\/([\w.-]+)/g, (all, name: string) => vendor(name) ?? all),
      )
  }

  /** Puts one HTML file of the repo into the bundle, with its Markdown. */
  const add = (key: string, from: string, html: string, link: string, own: boolean) => {
    const as = key === TREE_KEY ? OVERVIEW : at(from)
    const dir = posix.dirname(as)
    const text = cutExcluded(stripCrumbs(html), from, byPath, out)
    // The Markdown, before the runtime moves: it reads the styles of the page.
    let md: string | undefined
    const doc = parse(text)
    const items = doc
      .findAll('article')
      .filter(a => a.classes().has('work') || a.classes().has('future'))
      .map(a => a.attrs.id ?? '')
      .filter(Boolean)
    // The id is the name of a file. A slash in it puts the file out of the bundle.
    const outside = items.find(id => /[\\/]/.test(id))
    if (outside !== undefined)
      throw new UsageError(`${from}: the id "${outside}" of a work item has a slash`)
    if (key !== TREE_KEY) {
      const source = mdLinks(text, from)
      try {
        md = pageMarkdown(source)
      } catch (e) {
        if (!(e instanceof UsageError)) throw e
      }
      if (md !== undefined) {
        put(posix.join(dir, 'index.md'), md)
        for (const id of items)
          put(posix.join(dir, 'items', `${id}.md`), itemMarkdown(source, id, FULL_IN_BUNDLE))
      }
    }
    const page = externalize(text, as, dirname(join(root, from)))
    const top = TOP.exec(page)?.[0].length ?? 0
    const viewer = `${'../'.repeat(as.split('/').length - 1)}index.html`
    const head = redirect(viewer, link) + (md === undefined ? '' : pointer(items))
    put(as, page.slice(0, top) + head + page.slice(top))
    if (own) {
      const pageDir = dirname(join(root, from))
      for (const rel of ownFiles(pageDir, html))
        put(posix.join(dir, rel), readFileSync(join(pageDir, ...rel.split('/'))))
    }
    return {
      md: md === undefined ? undefined : posix.join(dir, 'index.md'),
      sections: sectionsOf(doc),
    }
  }

  const source = (key: string, from: string) => {
    const html = readFileSync(join(root, from), 'utf8')
    if (!built(html)) {
      const kind = key.split('/')[0] as Kind
      const cmd = BUILD[kind] ?? `${kind} build`
      throw new UsageError(`${from} is not built: run \`skillsaw ${cmd} ${posix.dirname(from)}\``)
    }
    return html
  }

  // The pages, in the order of the tree.
  const groups = treeGroups(repo, tree, exclude)
  const docs = (n: TreeNode, depth: number): ViewerDoc[] => {
    const p = n.page
    const from = repo.files.get(p.key)!
    const link = pageLink(p.key)
    const { md, sections } = add(p.key, from, source(p.key, from), link, true)
    const doc: ViewerDoc = {
      key: p.key,
      kind: p.kind,
      label: KINDS[p.kind as Kind]?.label ?? p.kind,
      title: p.title,
      status: p.status,
      date: lastDate(p),
      lead: p.summary,
      path: at(from),
      ...(md ? { md } : {}),
      link,
      depth,
      sections,
    }
    return [doc, ...n.children.flatMap(c => docs(c, depth + 1))]
  }
  // The pull requests of the polish ladders: each opens the report of its last round. A report
  // page of the Maintenance group names its ladder, so the viewer puts it next to its pull request.
  const ladders = viewerLadders(repo, tree, exclude)
  const ladderOf = maintenanceReports(
    repo.pages.filter(p => !exclude.has(p.key)),
    tree,
  )
  const viewerGroups: ViewerData['groups'] = groups.map(g => ({
    id: g.id,
    title: g.title,
    projects: g.nodes.map(n => {
      const prs = ladders.project(n)
      const ladder = g.id === MAINTENANCE.id ? ladderOf.get(n.key) : undefined
      return {
        key: n.key,
        title: n.page.title,
        pane: `p-${n.key.replace(/[^A-Za-z0-9-]+/g, '-')}`,
        docs: docs(n, 0),
        ...(prs.length ? { prs } : {}),
        ...(ladder ? { ladder } : {}),
      }
    }),
  }))

  // The kind indexes, and the knowledge base page as the overview.
  const indexes: ViewerIndex[] = []
  for (const kind of Object.keys(KINDS) as Kind[]) {
    const key = `${kind}/index`
    const from = repo.files.get(key)
    if (!from) continue
    const link = pageLink(key)
    const { md } = add(key, from, source(key, from), link, false)
    indexes.push({
      key,
      kind,
      title: KINDS[kind].title,
      path: at(from),
      ...(md ? { md } : {}),
      link,
    })
  }
  add(TREE_KEY, kbPath(repo.dir), overviewText(repo, tree, exclude), '', false)

  // The viewer, with its data in it.
  const team = tree.published[TREE_KEY]?.url
  const data: ViewerData = {
    title: tree.title,
    owner: tree.owner,
    lead: `${repo.pages.length - out.size} pages in ${groups.filter(g => g.nodes.length).length} groups.`,
    ...(tree.up ? { up: tree.up } : {}),
    cli,
    mode,
    ...(team && HTTP.test(team) ? { team } : {}),
    ...(base ? { public: `${base}/${kbPath(repo.dir)}`, publicBase: base } : {}),
    overview: OVERVIEW,
    groups: viewerGroups,
    ...(ladders.maintenance.length || groups.some(g => g.id === MAINTENANCE.id)
      ? {
          maintenance: {
            title: MAINTENANCE.title,
            project: MAINTENANCE.pane,
            pane: MAINTENANCE.id,
            prs: ladders.maintenance,
          },
        }
      : {}),
    ...(techTree(repo.pages.filter(p => !exclude.has(p.key))).tiers.length
      ? { techTree: true as const }
      : {}),
    indexes,
  }
  const viewer = readFileSync(assetDir('tree', 'viewer.html'), 'utf8')
    .replace('__MARK__', () => BUNDLE_MARK)
    .replaceAll('__TITLE__', () => escapeHtml(tree.title))
    .replace('__DATA__', () => inlineJson(data))
    .replace('__EXAMPLE__', () =>
      escapeHtml(docsOf(data).find(d => d.md)?.md ?? 'adr/0001-slug/index.md'),
    )
  const page = buildText(viewer, {
    root,
    markdown: false,
    css: [readFileSync(assetDir('tree', 'viewer.css'), 'utf8')],
    js: [
      readFileSync(assetDir('tree', 'viewer.js'), 'utf8'),
      readFileSync(assetDir('runtime', 'share.js'), 'utf8'),
    ],
  })
  put('index.html', externalize(page, 'index.html', join(root, repo.dir)))
  put('tree.json', JSON.stringify(data, null, 2) + '\n')
  // The map links to the place of the bundle (DEC-8): the files bundle is for the public site, where
  // a reader cannot open the team link, and the CDN bundle is for claude.ai.
  const [first, second] = mode === 'files' ? [data.public, data.team] : [data.team, data.public]
  const home = first ?? second
  const link = (l: string) => (home ? `${home}#${l}` : `index.html#${l}`)
  const map = mapText(data, link)
  put('index.md', map)
  put('llms.txt', map)

  warnings.push(...precheck(files))
  return { dir: outDir(root, repo.dir, opts.out), mode, cli, files, data, warnings }
}

/**
 * The folder of the bundle. `writePlan` removes all that is in it, so it cannot be the folder of
 * the knowledge base or a folder above it: the sources of the pages are there.
 */
function outDir(root: string, kb: string, out: string | undefined): string {
  if (!out) return join(root, BUNDLE_DIR)
  const dir = resolve(root, out)
  if (!relative(dir, join(root, kb)).startsWith('..'))
    throw new UsageError(
      `--out ${out} has the pages of the repo in it, and the bundle replaces the full folder: give a different folder`,
    )
  return dir
}

/** Each file under a folder, as a path in the folder with forward slashes. */
export function listFiles(dir: string, at = ''): string[] {
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true }).flatMap(e => {
    const rel = at ? `${at}/${e.name}` : e.name
    return e.isDirectory() ? listFiles(join(dir, e.name), rel) : [rel]
  })
}

/** Writes the plan: the folder again, with no old file in it. */
export function writePlan(root: string, plan: Plan): void {
  const publishDir = join(root, PUBLISH_DIR)
  if (!relative(publishDir, plan.dir).startsWith('..')) {
    mkdirSync(publishDir, { recursive: true })
    writeFileSync(join(publishDir, '.gitignore'), '*\n')
  }
  rmSync(plan.dir, { recursive: true, force: true })
  for (const [as, data] of plan.files) {
    const path = join(plan.dir, ...as.split('/'))
    mkdirSync(dirname(path), { recursive: true })
    writeFileSync(path, data)
  }
}

/** The size of the files of the plan, in bytes. */
export const planSize = (plan: Plan): number =>
  [...plan.files.values()].reduce((n, d) => n + Buffer.byteLength(d), 0)

/** The path of the folder, relative to the root, with forward slashes. */
export const shown = (root: string, dir: string): string =>
  relative(resolve(root), dir).split(sep).join('/')

/** True when the file is there and is a file. */
export const isFile = (path: string): boolean => existsSync(path) && statSync(path).isFile()
