import { createHash } from 'node:crypto'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  renameSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, posix } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { cliVersion, splitStyle } from '../../src/bundle/assets'
import { BUNDLE_MARK, listFiles, planBundle } from '../../src/bundle/bundle'
import type { ViewerData } from '../../src/bundle/data'
import { mapText } from '../../src/bundle/map'
import { precheck } from '../../src/bundle/precheck'
import { assetDir } from '../../src/core/paths'
import { ADR, kbRepo, OP, PRD, run } from './helpers'

const OUT = '.skillsaw/publish/tree'
const read = (dir: string, as: string) => readFileSync(join(dir, as), 'utf8')
const sha384 = (data: Buffer | string) =>
  `sha384-${createHash('sha384').update(data).digest('base64')}`
const sha256 = (file: string) => createHash('sha256').update(readFileSync(file)).digest('hex')

/** Changes .skillsaw/config.json of the repo. */
function setConfig(root: string, change: (c: Record<string, unknown>) => Record<string, unknown>) {
  const file = join(root, '.skillsaw/config.json')
  const now = existsSync(file)
    ? (JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>)
    : {}
  mkdirSync(join(root, '.skillsaw'), { recursive: true })
  writeFileSync(file, JSON.stringify(change(now)))
}

/** A copy of the fixture repo, so a test can change it. */
function copy(from: string): string {
  const to = mkdtempSync(join(tmpdir(), 'skillsaw-bundle-'))
  cpSync(from, to, { recursive: true })
  return to
}

/** Each local reference (`src` or `href`) of an HTML file of the bundle, as a bundle path. */
function refs(dir: string, as: string): string[] {
  const html = read(dir, as)
  return [...html.matchAll(/\s(?:src|href)="([^"#?]+)[^"]*"/g)]
    .map(m => m[1]!)
    .filter(r => !/^[a-z][a-z0-9+.-]*:/i.test(r) && !r.startsWith('//'))
    .map(r => posix.normalize(posix.join(posix.dirname(as), r)))
}

/** Runs the redirect script at the top of a page, as a browser that opens the page alone would. */
function redirectOf(html: string, search = '', hash = '', framed = false): string | undefined {
  const js = /<script>([\s\S]*?)<\/script>/.exec(html.slice(0, 600))?.[1]
  if (!js) return undefined
  let to: string | undefined
  const win: Record<string, unknown> = {}
  win.parent = framed ? {} : win
  const location = { search, hash, replace: (u: string) => (to = u) }
  new Function('window', 'location', js)(win, location)
  return to
}

describe('publish tree: the bundle', () => {
  let fixture: string
  let root: string
  let dir: string
  let files: string[]
  beforeAll(async () => {
    fixture = await kbRepo()
    root = copy(fixture)
    const before = listFiles(join(root, 'docs')).map(f => [f, sha256(join(root, 'docs', f))])
    expect(await run(root, 'publish', 'tree', '--assets', 'files')).toMatchObject({ code: 0 })
    dir = join(root, OUT)
    files = listFiles(dir)
    // The pages of the repo do not change.
    expect(listFiles(join(root, 'docs')).map(f => [f, sha256(join(root, 'docs', f))])).toEqual(
      before,
    )
  }, 120_000)

  it('writes the viewer, its data, the map, the overview and each page at its docs path', () => {
    for (const f of ['index.html', 'tree.json', 'index.md', 'llms.txt', 'overview.html'])
      expect(files, f).toContain(f)
    expect(read(dir, 'index.html')).toContain(BUNDLE_MARK)
    for (const page of [
      'prd/2026-12-01-example',
      'adr/0001-example',
      'one-pagers/2026-03-01-hold-queue',
      'design-reviews/2026-12-02-shelf',
      'triage/2026-12-01-acme',
    ]) {
      expect(files, page).toContain(`${page}/index.html`)
      expect(files, page).toContain(`${page}/index.md`)
    }
    expect(files.some(f => /^walkthroughs\/[^/]+\/index\.html$/.test(f))).toBe(true)
    expect(files.some(f => /^quality\/[^/]+\/index\.html$/.test(f))).toBe(true)
    for (const kind of [
      'prd',
      'adr',
      'one-pagers',
      'design-reviews',
      'triage',
      'walkthroughs',
      'quality',
    ])
      expect(files, kind).toContain(`${kind}/index.html`)
    expect(readFileSync(join(root, '.skillsaw/publish/.gitignore'), 'utf8')).toBe('*\n')
  })

  it('removes the crumbs block of each page and keeps the rest of the page', () => {
    for (const f of files.filter(f => f.endsWith('.html')))
      expect(read(dir, f), f).not.toContain('skillsaw:crumbs')
    expect(read(dir, `prd/2026-12-01-example/index.html`)).toContain('<main class="sheet">')
  })

  it('puts each style and script of the runtime in assets/ one time, named by its hash', () => {
    const assets = files.filter(f => f.startsWith('assets/'))
    for (const a of assets) {
      const name = a.slice('assets/'.length)
      const hash = createHash('sha256')
        .update(readFileSync(join(dir, a)))
        .digest('hex')
        .slice(0, 12)
      expect(name.startsWith(hash), a).toBe(true)
    }
    // The same bytes never go in two files.
    const hashes = assets.map(a => sha256(join(dir, a)))
    expect(new Set(hashes).size).toBe(hashes.length)
    // One Mermaid for the PRD and the ADR, with its licence.
    expect(assets.filter(a => a.endsWith('-mermaid.min.js'))).toHaveLength(1)
    expect(assets.filter(a => a.endsWith('-mermaid.LICENSE.txt'))).toHaveLength(1)
    // No runtime block keeps an inline style or script.
    for (const f of files.filter(
      f => f.endsWith('.html') && !f.includes('/ui/') && !f.includes('stages/'),
    )) {
      const html = read(dir, f)
      const blocks = [
        ...html.matchAll(/<!-- skillsaw:(style|script) -->[\s\S]*?<!-- \/skillsaw:\1 -->/g),
      ]
      for (const b of blocks) expect(b[0], f).not.toMatch(/<style>|<script>\n/)
    }
  })

  it('puts base.css in the bundle one time, for all the pages', () => {
    const base = readFileSync(assetDir('runtime', 'base.css'), 'utf8')
    const copies = files.filter(
      f => f.endsWith('.css') && read(dir, f).includes(base.slice(0, 400)),
    )
    expect(copies).toHaveLength(1)
    expect(read(dir, copies[0]!)).toBe(base)
    const style = read(dir, 'adr/0001-example/index.html').match(/<link rel="stylesheet"[^>]*>/g)!
    expect(style.length).toBeGreaterThan(2)
  })

  it('has each file that an HTML file of the bundle links', () => {
    // A link that is dead in the repo too, such as a link of an example page, does not count.
    const dead = (r: string) =>
      !r.startsWith('assets/') && r !== 'index.html' && !existsSync(join(root, 'docs', r))
    for (const f of files.filter(f => f.endsWith('.html')))
      for (const r of refs(dir, f))
        if (!dead(r)) expect(existsSync(join(dir, r)), `${f} → ${r}`).toBe(true)
  })

  it('copies the files that a page uses, and no data file and no response', () => {
    expect(files.some(f => f.startsWith(`one-pagers/2026-03-01-hold-queue/ui/`))).toBe(true)
    expect(files.some(f => f.startsWith(`design-reviews/2026-12-02-shelf/stages/`))).toBe(true)
    expect(files.filter(f => f.includes('/responses/'))).toEqual([])
    expect(files.filter(f => f.endsWith('.json') && f !== 'tree.json')).toEqual([])
    expect(files.filter(f => f.endsWith('.inline.html'))).toEqual([])
  })

  it('sends a page opened alone to the viewer, at its page link and its part', () => {
    const adr = read(dir, 'adr/0001-example/index.html')
    expect(redirectOf(adr)).toBe('../../index.html#adr-0001-example')
    expect(redirectOf(adr, '', '#decision')).toBe('../../index.html#adr-0001-example--decision')
    expect(redirectOf(adr, '?kb=1', '#decision', true)).toBeUndefined()
    expect(redirectOf(adr, '', '', true)).toBeUndefined()
    expect(redirectOf(read(dir, 'prd/index.html'))).toBe('../index.html#prd')
    expect(redirectOf(read(dir, 'overview.html'), '', '#group-x')).toBe('index.html#group-x')
    // The doctype stays first, so the page is not in quirks mode.
    expect(adr.startsWith('<!doctype html>')).toBe(true)
  })

  it('names the Markdown of each page in its head, for an agent', () => {
    const prd = read(dir, 'prd/2026-12-01-example/index.html')
    expect(prd).toContain('<link rel="alternate" type="text/markdown" href="index.md"')
    expect(prd).toMatch(/items\/WI-1\.md/)
    const quality = files.find(
      f => /^quality\/[^/]+\/index\.html$/.test(f) && f !== 'quality/index.html',
    )!
    expect(read(dir, quality)).not.toContain('type="text/markdown"')
    expect(files).not.toContain(quality.replace('index.html', 'index.md'))
  })
})

describe('splitStyle', () => {
  it('gives the parts of a style: the package files and the text between them', () => {
    const base = readFileSync(assetDir('runtime', 'base.css'), 'utf8')
    const prd = readFileSync(assetDir('prd', 'prd.css'), 'utf8')
    const css = [':root{--accent:#123}', base, prd, '.x{}'].join('\n')
    expect(splitStyle(css)).toEqual([':root{--accent:#123}', base, prd, '.x{}'])
    expect(splitStyle(css).join('\n')).toBe(css)
    expect(splitStyle('.only{}')).toEqual(['.only{}'])
  })
})

describe('publish tree: the Markdown for agents', () => {
  let dir: string
  let files: string[]
  let data: ViewerData
  beforeAll(async () => {
    const root = copy(await kbRepo())
    expect((await run(root, 'publish', 'tree')).code).toBe(0)
    dir = join(root, OUT)
    files = listFiles(dir)
    data = JSON.parse(read(dir, 'tree.json')) as ViewerData
  }, 120_000)

  it('writes the map in index.md and llms.txt: one line for each page, with links to .md files', () => {
    const map = read(dir, 'index.md')
    expect(read(dir, 'llms.txt')).toBe(map)
    expect(map.split('\n')[0]).toBe(`# ${data.title}`)
    const pages = data.groups.flatMap(g => g.projects.flatMap(p => p.docs))
    expect(pages).toHaveLength(7)
    const lines = map.split('\n').filter(l => /^\s*- /.test(l))
    expect(lines).toHaveLength(pages.length + data.indexes.length)
    for (const [, target] of map.matchAll(/\]\(([^)]+)\)/g)) {
      expect(target!.endsWith('.md'), target).toBe(true)
      expect(files, target).toContain(target)
    }
    expect(map).toContain('(no Markdown: a browser draws its text)')
  })

  it('writes the Markdown of each page and of each work item', () => {
    const prd = read(dir, 'prd/2026-12-01-example/index.md')
    expect(prd).toContain('# ')
    expect(files).toContain('prd/2026-12-01-example/items/WI-1.md')
    expect(read(dir, 'prd/2026-12-01-example/items/WI-1.md')).toContain(
      'the file `index.md` of the folder of the PRD',
    )
  })

  it('links a page to the Markdown of another page in its Markdown, and to its page in its HTML', () => {
    expect(read(dir, 'prd/2026-12-01-example/index.md')).toContain(
      '(../../adr/0001-example/index.md#decision)',
    )
    expect(read(dir, 'prd/2026-12-01-example/index.html')).toContain(
      'href="../../adr/0001-example/index.html#decision"',
    )
    // The index of the reports has Markdown. A report has none, so its link opens the page.
    const report = files.find(f => /^quality\/[^/]+\/index\.html$/.test(f))!
    const reports = read(dir, 'quality/index.md')
    expect(reports).toContain(`(${report.replace('quality/', '')})`)
  })

  it('names the map and the path form of each page in the head of the viewer', () => {
    const head = read(dir, 'index.html').split('</head>')[0]!
    expect(head).toContain('<link rel="alternate" type="text/markdown" href="index.md"')
    expect(head).toContain('For an LLM')
    expect(head).toContain('<kind folder>/<page folder>/index.html')
    expect(head).toMatch(/for example [\w./-]+\/index\.md/)
  })

  it('gives the viewer its data: groups, pages, sections and links', () => {
    expect(data.cli).toBe(cliVersion())
    expect(data.mode).toBe('cdn')
    expect(data.overview).toBe('overview.html')
    const prd = data.groups
      .flatMap(g => g.projects.flatMap(p => p.docs))
      .find(d => d.kind === 'prd')!
    expect(prd).toMatchObject({
      key: 'prd/2026-12-01-example',
      label: 'PRD',
      path: 'prd/2026-12-01-example/index.html',
      md: 'prd/2026-12-01-example/index.md',
      link: 'prd-2026-12-01-example',
      depth: 0,
    })
    expect(prd.sections.length).toBeGreaterThan(3)
    expect(prd.sections[0]).toMatchObject({ id: expect.any(String), text: expect.any(String) })
    expect(data.indexes.map(i => i.key)).toContain('prd/index')
    expect(read(dir, 'index.html')).toContain('<script type="application/json" id="sk-viewer">')
  })

  it('keeps a map of 50 pages under 20 KB', () => {
    const doc = (i: number) => ({
      key: `adr/${String(i).padStart(4, '0')}-a-decision-with-a-long-name`,
      kind: 'adr',
      label: 'ADR',
      title: `Use a long decision title number ${i} for the size test of the map`,
      status: 'Accepted',
      date: '2026-12-04',
      lead: '',
      path: `adr/${String(i).padStart(4, '0')}-a-decision-with-a-long-name/index.html`,
      md: `adr/${String(i).padStart(4, '0')}-a-decision-with-a-long-name/index.md`,
      link: `adr-${String(i).padStart(4, '0')}-a-decision-with-a-long-name`,
      depth: 1,
      sections: [],
    })
    const big: ViewerData = {
      ...data,
      groups: [
        {
          id: 'g',
          title: 'Group',
          projects: [
            {
              key: 'x',
              title: 'x',
              pane: 'p-x',
              docs: Array.from({ length: 50 }, (_, i) => doc(i)),
            },
          ],
        },
      ],
    }
    const team = 'https://claude.ai/code/artifacts/00000000-0000-0000-0000-000000000000'
    expect(Buffer.byteLength(mapText(big, l => `${team}#${l}`))).toBeLessThan(20 * 1024)
  })
})

describe('publish tree: the runtime from the CDN', () => {
  let dir: string
  let files: string[]
  beforeAll(async () => {
    const root = copy(await kbRepo())
    expect((await run(root, 'publish', 'tree', '--assets', 'cdn')).code).toBe(0)
    dir = join(root, OUT)
    files = listFiles(dir)
  }, 120_000)

  it('loads each script of the package from jsDelivr, at the CLI version, with its integrity', () => {
    const prd = read(dir, 'prd/2026-12-01-example/index.html')
    const base = `https://cdn.jsdelivr.net/npm/@skillsaw/cli@${cliVersion()}/assets/runtime/base.js`
    const bytes = readFileSync(assetDir('runtime', 'base.js'))
    expect(prd).toContain(
      `<script src="${base}" integrity="${sha384(bytes)}" crossorigin="anonymous"></script>`,
    )
    for (const m of prd.matchAll(/<script src="(https:[^"]+)" integrity="([^"]+)"/g)) {
      const rel = m[1]!.split(`@${cliVersion()}/`)[1]
      if (rel) expect(m[2], rel).toBe(sha384(readFileSync(join(assetDir(), '..', rel))))
    }
  })

  it('loads each style of the package from jsDelivr, and keeps the livery as a file', () => {
    const adr = read(dir, 'adr/0001-example/index.html')
    const base = `https://cdn.jsdelivr.net/npm/@skillsaw/cli@${cliVersion()}/assets/runtime/base.css`
    const bytes = readFileSync(assetDir('runtime', 'base.css'))
    expect(adr).toContain(
      `<link rel="stylesheet" href="${base}" integrity="${sha384(bytes)}" crossorigin="anonymous">`,
    )
    expect(adr).toContain('/assets/adr/adr.css"')
    const local = files.filter(f => f.endsWith('.css'))
    expect(local.length).toBeGreaterThan(0)
    for (const f of local)
      expect(read(dir, f), f).not.toContain(bytes.toString('utf8').slice(0, 200))
  })

  it('loads Mermaid from jsDelivr at its version, and keeps its licence and the livery local', () => {
    const prd = read(dir, 'prd/2026-12-01-example/index.html')
    const version = readFileSync(join(fixtureDocs(dir), 'prd/_assets/mermaid.LICENSE.txt'), 'utf8')
      .split('\n')[0]!
      .split(' ')[1]
    expect(prd).toMatch(
      new RegExp(
        `<script src="https://cdn\\.jsdelivr\\.net/npm/mermaid@${version}/dist/mermaid\\.min\\.js" integrity="sha384-[^"]+" crossorigin="anonymous"></script>`,
      ),
    )
    expect(files.filter(f => f.endsWith('mermaid.min.js'))).toEqual([])
    expect(files.filter(f => f.endsWith('-mermaid.LICENSE.txt'))).toHaveLength(1)
    expect(prd).toMatch(/<link rel="stylesheet" href="\.\.\/\.\.\/assets\/[0-9a-f]{12}\.css">/)
    expect(prd).not.toMatch(/<style>/)
  })

  it('keeps the data script of the livery as a local asset', () => {
    const assets = files.filter(f => f.startsWith('assets/') && f.endsWith('.js'))
    expect(assets.length).toBeGreaterThan(0)
    expect(assets.some(a => read(dir, a).startsWith('window.SKILLSAW='))).toBe(true)
  })
})

/** The docs folder of the repo of a bundle folder. */
const fixtureDocs = (dir: string) => join(dir, '..', '..', '..', 'docs')

describe('publish tree: the options and the checks', () => {
  let fixture: string
  beforeAll(async () => {
    fixture = await kbRepo()
  }, 120_000)

  it('writes to --out, and prints the summary, the warnings and --json', async () => {
    const root = copy(fixture)
    const res = await run(root, 'publish', 'tree', '--out', 'site/docs')
    expect(res.code).toBe(0)
    expect(res.out.split('\n')[0]).toMatch(/^site\/docs: 7 pages, \d+ files, [\d.]+ (KB|MB)$/)
    expect(existsSync(join(root, 'site/docs/index.html'))).toBe(true)
    const json = await run(root, 'publish', 'tree', '--json')
    const out = JSON.parse(json.out) as Record<string, unknown>
    expect(out).toMatchObject({
      key: 'tree',
      dir: join(root, OUT),
      pages: 7,
      mode: 'cdn',
      replace: true,
      remove: [],
      warnings: [],
    })
    const listed = out.files as { as: string; path: string; changed: boolean }[]
    expect(listed.slice(0, 4).map(f => f.as)).toEqual([
      'index.html',
      'index.md',
      'llms.txt',
      'tree.json',
    ])
    expect(listed.every(f => f.changed && f.path === join(root, OUT, f.as))).toBe(true)
  })

  it('refuses an --out that has the repo or the pages in it, and removes nothing', async () => {
    // The repo is in a folder of its own: with no check, `--out ..` removes that folder.
    const root = join(mkdtempSync(join(tmpdir(), 'skillsaw-bundle-')), 'repo')
    cpSync(fixture, root, { recursive: true })
    const before = listFiles(root)
    for (const out of ['.', '..', 'docs', root, join(root, 'docs')]) {
      const res = await run(root, 'publish', 'tree', '--out', out)
      expect(res, out).toMatchObject({
        code: 2,
        err: `error: --out ${out} has the pages of the repo in it or is in a folder of pages, and the bundle replaces the full folder: give a different folder`,
      })
    }
    expect(listFiles(root)).toEqual(before)
    expect((await run(root, 'publish', 'tree', '--out', 'docs/public')).code).toBe(0)
  })

  it('refuses an --out that is a folder of pages or is in one, and removes nothing', async () => {
    const root = copy(fixture)
    // A page that the command cannot read is a source too.
    mkdirSync(join(root, 'docs/ideas/2026-12-03-broken'), { recursive: true })
    writeFileSync(join(root, 'docs/ideas/2026-12-03-broken/index.html'), '<p>Not a page yet</p>')
    symlinkSync(join(root, 'docs'), join(root, 'link'))
    const before = listFiles(root)
    const outs = [
      'docs/prd',
      'docs/adr/',
      PRD,
      `${PRD}/out`,
      'docs/prd/public',
      'docs/prd/.out',
      'docs/ideas',
    ]
    for (const out of [
      ...outs,
      'docs/ideas/2026-12-03-broken',
      'link',
      'link/prd',
      'link/prd/new/public',
      'docs/notes',
      join(root, ADR),
    ]) {
      const res = await run(root, 'publish', 'tree', '--out', out)
      expect(res, out).toMatchObject({
        code: 2,
        err: `error: --out ${out} has the pages of the repo in it or is in a folder of pages, and the bundle replaces the full folder: give a different folder`,
      })
    }
    expect(listFiles(root)).toEqual(before)
  })

  it('writes to a folder next to the folders of the pages, two times', async () => {
    const root = copy(fixture)
    for (const out of ['docs/site', 'docs/site/docs', 'docs/prd-site', 'out/x', OUT, OUT])
      expect(await run(root, 'publish', 'tree', '--out', out), out).toMatchObject({ code: 0 })
    expect(listFiles(join(root, 'docs/prd')).length).toBeGreaterThan(1)
  })

  it('refuses the folder of the knowledge base and of the pages when they are apart', async () => {
    const root = copy(fixture)
    setConfig(root, c => ({ ...c, docs: { tree: 'kb' } }))
    mkdirSync(join(root, 'kb'))
    expect(await run(root, 'tree', 'build')).toMatchObject({ code: 0 })
    for (const out of ['kb', 'docs', 'docs/adr']) {
      const res = await run(root, 'publish', 'tree', '--out', out)
      expect([res.code, res.err]).toEqual([
        2,
        expect.stringContaining(`--out ${out} has the pages`),
      ])
    }
    expect(existsSync(join(root, 'kb/tree.json'))).toBe(true)
  })

  it('refuses a folder between the knowledge base and a folder of pages', async () => {
    const root = copy(fixture)
    setConfig(root, c => ({ ...c, docs: { adr: 'docs/decisions/adr', prd: 'docs/prd' } }))
    mkdirSync(join(root, 'docs/decisions'))
    renameSync(join(root, 'docs/adr'), join(root, 'docs/decisions/adr'))
    const res = await run(root, 'publish', 'tree', '--out', 'docs/decisions')
    expect([res.code, res.err]).toEqual([2, expect.stringContaining('--out docs/decisions has')])
    expect(existsSync(join(root, 'docs/decisions/adr/0001-example/index.html'))).toBe(true)
  })

  it('writes next to the pages of a kind that has the docs folder itself', async () => {
    const root = copy(fixture)
    setConfig(root, c => ({ ...c, docs: { adr: 'docs' } }))
    renameSync(join(root, ADR), join(root, 'docs/0001-example'))
    expect((await run(root, 'publish', 'tree', '--out', 'docs/0001-example')).code).toBe(2)
    expect((await run(root, 'publish', 'tree', '--out', 'docs/0001-example/a')).code).toBe(2)
    for (const out of ['docs/site', 'docs/site'])
      expect(await run(root, 'publish', 'tree', '--out', out)).toMatchObject({ code: 0 })
    expect(existsSync(join(root, 'docs/0001-example/index.html'))).toBe(true)
  })

  it('refuses a work item whose id is a path out of the bundle', async () => {
    const root = copy(fixture)
    const prd = join(root, PRD, 'index.html')
    const id = '../../../../../../out'
    writeFileSync(prd, readFileSync(prd, 'utf8').replaceAll('id="WI-1"', `id="${id}"`))
    const res = await run(root, 'publish', 'tree')
    expect(res.code).toBe(2)
    expect(res.err).toContain(`the id "${id}" of a work item has a slash`)
  })

  it('takes the mode from bundle.assets of tree.json, and refuses a wrong --assets', async () => {
    const root = copy(fixture)
    const tree = JSON.parse(readFileSync(join(root, 'docs/tree.json'), 'utf8'))
    tree.bundle = { assets: 'files' }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree))
    expect(planBundle(root).mode).toBe('files')
    expect(planBundle(root, { assets: 'cdn' }).mode).toBe('cdn')
    expect((await run(root, 'publish', 'tree', '--assets', 'web')).code).toBe(2)
  })

  it('leaves out each page of bundle.exclude, and links it with its public link or as text', async () => {
    const root = copy(fixture)
    const tree = JSON.parse(readFileSync(join(root, 'docs/tree.json'), 'utf8'))
    tree.bundle = { exclude: ['adr/0001-example', 'adr/9999-nothing'] }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree))
    let plan = planBundle(root)
    expect([...plan.files.keys()].some(f => f.startsWith('adr/0001-example/'))).toBe(false)
    expect(plan.warnings).toEqual([
      'tree.json: bundle.exclude names adr/9999-nothing, which is not a page',
    ])
    expect(plan.files.get('prd/2026-12-01-example/index.html')).toContain('<span>The ADR</span>')
    expect(plan.files.get('adr/index.html')).not.toContain('0001-example')
    expect(plan.files.get('overview.html')).not.toContain('0001-example')
    expect(plan.files.get('index.md')).not.toContain('0001-example')

    setConfig(root, c => ({ ...c, tracker: { pagesUrl: 'https://example.com/site' } }))
    plan = planBundle(root)
    expect(plan.files.get('prd/2026-12-01-example/index.html')).toContain(
      'href="https://example.com/site/docs/adr/0001-example/index.html#decision"',
    )
    expect(plan.data.public).toBe('https://example.com/site/docs/index.html')
  })

  it('gives the viewer the polish ladders: under the project of their page, and in Maintenance', () => {
    const root = copy(fixture)
    const tree = JSON.parse(readFileSync(join(root, 'docs/tree.json'), 'utf8'))
    const rung = (round: number, url: string) => ({
      round,
      rounds: 3,
      date: '2026-12-02',
      author: 'Dana (agent)',
      url,
      head: 'abc1234',
      health: [70, 72],
      open: {},
    })
    tree.artifacts = {
      'polish/fix-typo': {
        title: 'Fix a typo',
        branch: 'fix-typo',
        state: 'merged',
        rungs: [rung(1, 'https://claude.ai/r/3')],
      },
      'polish/wi-1-api': {
        title: 'The API',
        branch: 'wi-1-api',
        pr: 12,
        state: 'open',
        parent: 'prd/2026-12-01-example',
        parentFrom: 'flag',
        rungs: [rung(1, 'https://claude.ai/r/1'), rung(2, 'https://claude.ai/r/2')],
      },
    }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree))
    const plan = planBundle(root)
    const project = plan.data.groups
      .flatMap(g => g.projects)
      .find(p => p.docs.some(d => d.key === 'prd/2026-12-01-example'))!
    expect(project.prs).toEqual([
      {
        key: 'polish/wi-1-api',
        title: '#12 The API',
        state: 'open',
        href: 'https://claude.ai/r/2',
      },
    ])
    expect(plan.data.maintenance).toEqual({
      title: 'Maintenance',
      project: 'Pull requests with no plan',
      pane: 'p-maintenance',
      prs: [
        {
          key: 'polish/fix-typo',
          title: 'Fix a typo',
          state: 'merged',
          href: 'https://claude.ai/r/3',
        },
      ],
    })
    // The overview has the Polish row and the Maintenance pane, with the links of the reports.
    const overview = plan.files.get('overview.html')!
    expect(overview).toContain('href="https://claude.ai/r/2"')
    expect(overview).toContain('id="p-maintenance"')
    // The map gives an agent the same links, with no Markdown link: a report is not in the bundle.
    const map = plan.files.get('index.md')!
    expect(map).toContain(
      '  - Pull request #12 The API: open · last polish report https://claude.ai/r/2',
    )
    expect(map).toContain(
      '## Maintenance\n\n- Pull request Fix a typo: merged · last polish report https://claude.ai/r/3',
    )
  })

  it('opens the report page of a ladder in the bundle when the rung has its page key (report=repo)', () => {
    const root = copy(fixture)
    const folder = readdirSync(join(root, 'docs/quality')).find(f => !f.endsWith('.html'))!
    const key = `quality/${folder}`
    const tree = JSON.parse(readFileSync(join(root, 'docs/tree.json'), 'utf8'))
    tree.artifacts = {
      'polish/wi-2-docs': {
        title: 'The docs',
        branch: 'wi-2-docs',
        pr: 13,
        state: 'open',
        parent: 'prd/2026-12-01-example',
        parentFrom: 'flag',
        rungs: [
          {
            round: 1,
            date: '2026-12-02',
            author: 'Dana (agent)',
            url: key,
            head: 'abc1234',
            health: [70, 72],
            open: {},
          },
        ],
      },
    }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree))
    const plan = planBundle(root)
    const project = plan.data.groups
      .flatMap(g => g.projects)
      .find(p => p.docs.some(d => d.key === 'prd/2026-12-01-example'))!
    expect(project.prs).toEqual([
      {
        key: 'polish/wi-2-docs',
        title: '#13 The docs',
        state: 'open',
        href: `#quality-${folder}`,
        // The report pages of the rounds, so the viewer puts each one under its branch.
        reports: [key],
      },
    ])
    // The report page is under the PRD in the tree of the viewer.
    const prd = project.docs.find(d => d.key === 'prd/2026-12-01-example')!
    expect(project.docs.find(d => d.key === key)!.depth).toBe(prd.depth + 1)
    expect(plan.files.get('overview.html')).toContain(
      `<a href="quality/${folder}/index.html" title="Round 1: health 72, up">`,
    )
    expect(plan.files.get('index.md')).toContain(
      `  - Pull request #13 The docs: open · last polish report index.html#quality-${folder}`,
    )
  })

  it('puts the report page of a ladder with no parent next to its pull request, in Maintenance', () => {
    const root = copy(fixture)
    const folder = readdirSync(join(root, 'docs/quality')).find(f => !f.endsWith('.html'))!
    const key = `quality/${folder}`
    const tree = JSON.parse(readFileSync(join(root, 'docs/tree.json'), 'utf8'))
    tree.artifacts = {
      'polish/fix-typo': {
        title: 'Fix a typo',
        branch: 'fix-typo',
        state: 'open',
        rungs: [
          {
            round: 1,
            date: '2026-12-02',
            author: 'Dana (agent)',
            url: key,
            head: 'abc1234',
            health: [70, 72],
            open: {},
          },
        ],
      },
    }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree))
    const plan = planBundle(root)
    expect(plan.data.maintenance).toEqual({
      title: 'Maintenance',
      project: 'Pull requests with no plan',
      pane: 'p-maintenance',
      prs: [
        {
          key: 'polish/fix-typo',
          title: 'Fix a typo',
          state: 'open',
          href: `#quality-${folder}`,
          reports: [key],
        },
      ],
    })
    // The report is in the group of the Maintenance pane, with the key of its ladder.
    const groups = plan.data.groups.filter(g => g.projects.some(p => p.key === key))
    expect(groups.map(g => [g.id, g.title])).toEqual([['p-maintenance', 'Maintenance']])
    expect(groups[0]!.projects.map(p => [p.key, p.ladder])).toEqual([[key, 'polish/fix-typo']])
    // The map has one Maintenance section: the pull request, then its report under it.
    const map = String(plan.files.get('index.md'))
    expect(map.split('## Maintenance').length).toBe(2)
    const lines = map.split('## Maintenance')[1]!.trim().split('\n')
    expect(lines[0]).toBe(
      `- Pull request Fix a typo: open · last polish report index.html#quality-${folder}`,
    )
    expect(lines[1]).toMatch(/^ {2}- Code quality/)
    expect(lines[1]).toContain(`index.html#quality-${folder}`)
    expect(plan.files.get('overview.html')).toContain(`<a href="quality/${folder}/index.html">`)
  })

  it('warns on a srcdoc frame and on an AVIF image, and names the file', async () => {
    const root = copy(fixture)
    const prd = join(root, PRD, 'index.html')
    writeFileSync(join(root, PRD, 'pic.avif'), 'x')
    writeFileSync(
      prd,
      readFileSync(prd, 'utf8').replace(
        '<main class="sheet">',
        '<main class="sheet"><img src="pic.avif" alt="A"><iframe srcdoc="<p>x</p>" title="x"></iframe>',
      ),
    )
    const res = await run(root, 'publish', 'tree')
    expect(res.code).toBe(0)
    expect(res.err).toContain('warning: prd/2026-12-01-example/index.html: a frame with srcdoc')
    expect(res.err).toContain('warning: prd/2026-12-01-example/pic.avif: an AVIF image')
    expect(precheck(new Map([['a.png', 'x']]))).toEqual([])
  })

  it('stops on a page that is not built, and names the command that builds it', async () => {
    const root = copy(fixture)
    const adr = join(root, ADR, 'index.html')
    writeFileSync(
      adr,
      readFileSync(adr, 'utf8').replace(
        /<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/,
        '<!-- skillsaw:script --><!-- /skillsaw:script -->',
      ),
    )
    const res = await run(root, 'publish', 'tree')
    expect(res.code).toBe(2)
    expect(res.err).toContain(`${ADR}/index.html is not built: run \`skillsaw adr build ${ADR}\``)
    expect(existsSync(join(root, OUT))).toBe(false)
  })

  it('refuses a page outside the folder of the knowledge base', async () => {
    const root = copy(fixture)
    setConfig(root, c => ({ ...c, docs: { ...(c.docs as object), tree: 'docs/other' } }))
    const res = await run(root, 'publish', 'tree')
    expect(res.code).toBe(2)
    expect(res.err).toContain('is not in the folder of the knowledge base')
  })

  it('keeps publish <page> for one page, and sends the knowledge base to publish tree', async () => {
    const root = copy(fixture)
    expect((await run(root, 'publish', OP)).code).toBe(0)
    expect(readdirSync(join(root, '.skillsaw/publish/one-pager/2026-03-01-hold-queue'))).toContain(
      'index.html',
    )
    const kb = await run(root, 'publish', 'docs/index.html')
    expect(kb.code).toBe(2)
    expect(kb.err).toContain('run `publish tree`')
    expect((await run(root, 'publish', OP, '--assets', 'cdn')).code).toBe(2)
  })
})
