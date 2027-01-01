import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { SCRIPT_BLOCK } from '../../src/core/comment-block'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { beforeAll, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { updateIndex } from '../../src/core/index-page'
import { buildReview } from '../../src/design-review/build'
import { itemMarkdown, pageMarkdown } from '../../src/markdown/page'
import { buildPage, EMPTY_SCRIPT, syncVendor } from '../../src/prd/build'
import { publishFolder } from '../../src/publish/publish'
import { publishRecord } from '../../src/tree/tree'
import { makeRepo as reviewRepo, writeSample } from '../design-review/helpers'
import { measure } from '@skillsaw/analysis'
import { writeReport } from '../../src/quality/report'
import { fakeRun, pyRepo } from '../quality/helpers'
import { example, onePager } from '../markdown/helpers'

const PRD = 'docs/prd/2026-12-01-example'
const ADR = 'docs/adr/0001-export-jobs-on-the-queue'
const FULL = 'the file `index.md` of the same artifact'

async function run(cwd: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(['publish', ...argv], io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

const read = (dir: string, as: string) => readFileSync(join(dir, as), 'utf8')

describe('publishFolder', () => {
  let root: string
  let source: string
  let out: ReturnType<typeof publishFolder>
  beforeAll(() => {
    root = example('prd', `${PRD}/index.html`).root
    source = readFileSync(join(root, PRD, 'index.html'), 'utf8')
    out = publishFolder(root, PRD)
  })

  it('writes a folder for the page under .skillsaw/publish, which git ignores', () => {
    expect(out.key).toBe('prd/2026-12-01-example')
    expect(out.dir).toBe(join(root, '.skillsaw/publish/prd/2026-12-01-example'))
    expect(readFileSync(join(root, '.skillsaw/publish/.gitignore'), 'utf8')).toBe('*\n')
    expect(out.files.map(f => f.as)).toEqual([
      'index.html',
      'index.md',
      'assets/mermaid.LICENSE.txt',
      'assets/mermaid.min.js',
      'assets/skillsaw-1.js',
      'assets/skillsaw-2.js',
      'assets/skillsaw-3.js',
      'assets/skillsaw-4.js',
      'assets/skillsaw-5.js',
      'assets/skillsaw-head.js',
      'assets/skillsaw.css',
      'items/FW-1.md',
      'items/FW-2.md',
      'items/WI-1.md',
      'items/WI-2.md',
      'items/WI-3.md',
      'items/WI-4.md',
      'items/WI-5.md',
      'items/WI-6.md',
    ])
    for (const f of out.files) expect(f.path).toBe(join(out.dir, f.as))
    for (const f of out.files) expect(existsSync(f.path), f.as).toBe(true)
  })

  it('moves the styles and the scripts of the runtime into files, in the same order', () => {
    const html = read(out.dir, 'index.html')
    expect(html).toContain('<link rel="stylesheet" href="assets/skillsaw.css">')
    expect(html).not.toContain('.md-panel')
    expect(html).not.toContain('../_assets/')
    expect(html).toContain('<script src="assets/mermaid.min.js"></script>')
    const srcs = [...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m => m[1])
    expect(srcs).toEqual([
      'assets/skillsaw-head.js',
      'assets/mermaid.min.js',
      'assets/skillsaw-1.js',
      'assets/skillsaw-2.js',
      'assets/skillsaw-3.js',
      'assets/skillsaw-4.js',
      'assets/skillsaw-5.js',
    ])
    // Each file has the text of one script of the page, and the CSS is the style of the runtime.
    // The first script is the embed mark in the head.
    const [head, ...scripts] = [...source.matchAll(/<script>\n([\s\S]*?)<\/script>/g)].map(
      m => m[1],
    )
    expect(read(out.dir, 'assets/skillsaw-head.js')).toBe(head)
    expect(html.indexOf('assets/skillsaw-head.js')).toBeLessThan(
      html.indexOf('<main class="sheet">'),
    )
    for (const [i, s] of scripts.entries())
      expect(read(out.dir, `assets/skillsaw-${i + 1}.js`)).toBe(s)
    expect(source).toContain(`<style>\n${read(out.dir, 'assets/skillsaw.css')}</style>`)
    expect(read(out.dir, 'assets/mermaid.LICENSE.txt')).toMatch(/^mermaid \d/)
    expect(html.length).toBeLessThan(source.length / 3)
  })

  it('tells an LLM, at the top, where the Markdown is', () => {
    const html = read(out.dir, 'index.html')
    // The page has no <head> tag: the hint goes after the doctype and the charset, so the page
    // stays in standards mode and the browser still finds the charset.
    expect(html.startsWith('<!doctype html>\n<meta charset="utf-8">\n<link rel="alternate"')).toBe(
      true,
    )
    const head = html.slice(0, html.indexOf('<!-- skillsaw:style -->'))
    expect(head).toContain(
      '<link rel="alternate" type="text/markdown" href="index.md" title="This page as Markdown">',
    )
    expect(head).toContain(
      '<!-- For an LLM: the file index.md of this folder is the text of this page as Markdown, with the Mermaid source of each diagram. The context of one work item is items/<id>.md, for example items/WI-1.md. -->',
    )
  })

  it('writes the Markdown of the page and the context of each item', () => {
    expect(read(out.dir, 'index.md')).toBe(pageMarkdown(source))
    expect(read(out.dir, 'items/WI-3.md')).toBe(itemMarkdown(source, 'WI-3', FULL))
    expect(read(out.dir, 'items/WI-3.md').trimEnd().endsWith(`The full PRD: ${FULL}.`)).toBe(true)
  })

  it('removes the files of an earlier publish', () => {
    writeFileSync(join(out.dir, 'old.txt'), 'x')
    publishFolder(root, `${PRD}/index.html`)
    expect(existsSync(join(out.dir, 'old.txt'))).toBe(false)
  })
})

/** Builds the example ADR of the skill at `rel` in the repo. */
function addAdr(root: string, rel: string): void {
  const path = join(root, rel, 'index.html')
  mkdirSync(dirname(path), { recursive: true })
  const text = readFileSync(join(SKILLS, 'adr/reference/example.html'), 'utf8')
  writeFileSync(path, text)
  syncVendor(path)
  writeFileSync(path, buildPage(SCRIPT_BLOCK.replace(text, EMPTY_SCRIPT), root, 'adr'))
}

const SKILLS = join(dirname(fileURLToPath(import.meta.url)), '../../../../skills')

describe('the links and the files of a page', () => {
  it('links a published page with its claude.ai link, and leaves a link to a page with none', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    addAdr(root, ADR)
    const url = 'https://claude.ai/artifact/AdrLink'
    publishRecord(root, ADR, url)
    const out = publishFolder(root, PRD)
    const html = read(out.dir, 'index.html')
    expect(html).toContain(`href="${url}"`)
    expect(html).not.toContain('href="../../adr/0001-export-jobs-on-the-queue/index.html"')
    // The one-pager is not in the repo, so its link stays as it is.
    expect(html).toContain('href="../../one-pagers/2026-11-02-notebook-export/index.html"')
    expect(read(out.dir, 'index.md')).toContain(`](${url})`)
  })

  it('links each row of a kind index to the claude.ai link of its page', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    addAdr(root, ADR)
    updateIndex(root, 'prd')
    updateIndex(root, 'adr')
    const url = 'https://claude.ai/artifact/PrdLink'
    publishRecord(root, PRD, url)
    const prds = publishFolder(root, 'prd/index')
    const records = /<script type="application\/json" id="records">([\s\S]*?)<\/script>/.exec(
      read(prds.dir, 'index.html'),
    )![1]!
    expect(JSON.parse(records).map((r: { href: string }) => r.href)).toEqual([url])
    expect(read(prds.dir, 'index.md')).toContain(`](${url})`)
    // An index has no files of its own: the pages that it lists stay out of the folder.
    expect(prds.files.filter(f => !f.as.startsWith('assets/')).map(f => f.as)).toEqual([
      'index.html',
      'index.md',
    ])
    // The ADR has no claude.ai link, so its row keeps the relative link.
    const adrs = read(publishFolder(root, 'adr/index').dir, 'index.html')
    expect(adrs).toContain('"href":"0001-export-jobs-on-the-queue/index.html"')
  })

  it('copies the files of its own folder that the page uses, such as the mock-ups', () => {
    const page = onePager()
    const root = dirname(dirname(dirname(dirname(page))))
    const out = publishFolder(root, dirname(page))
    expect(out.key).toBe('one-pager/2026-03-01-hold-queue')
    const names = out.files.map(f => f.as)
    expect(names).toContain('ui/hold-shelf.html')
    expect(names).toContain('ui/place-hold.html')
    expect(names).not.toContain('items/WI-1.md')
    expect(read(out.dir, 'ui/hold-shelf.html')).toBe(
      readFileSync(join(dirname(page), 'ui/hold-shelf.html'), 'utf8'),
    )
    // A one-pager has no work items: the pointer names index.md only.
    expect(read(out.dir, 'index.html')).toContain(
      '<!-- For an LLM: the file index.md of this folder is the text of this page as Markdown, with the Mermaid source of each diagram. -->',
    )
  })

  it('copies an image that the page shows, never a data file or a response', () => {
    const page = onePager()
    const root = dirname(dirname(dirname(dirname(page))))
    const dir = dirname(page)
    for (const f of ['shot.png', 'notes.json', 'responses/sam.json']) {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      writeFileSync(join(dir, f), 'x')
    }
    writeFileSync(
      page,
      readFileSync(page, 'utf8').replace(
        '</main>',
        '<img src="shot.png" alt=""><p data-a="notes.json" data-b="responses/sam.json"></p></main>',
      ),
    )
    const names = publishFolder(root, dir).files.map(f => f.as)
    expect(names).toContain('shot.png')
    expect(names).not.toContain('notes.json')
    expect(names).not.toContain('responses/sam.json')
  })

  it('follows a page of the folder to its own files, and leaves the paths that are not in it', () => {
    const page = onePager()
    const root = dirname(dirname(dirname(dirname(page))))
    const dir = dirname(page)
    const put = (f: string, text = 'x') => {
      mkdirSync(dirname(join(dir, f)), { recursive: true })
      writeFileSync(join(dir, f), text)
    }
    put('ui/deep.html', '<img src="img/a%20b.png"><a href="deep.html#top"></a><a href="../b.txt">')
    for (const f of ['ui/img/a b.png', 'b.txt', '.hidden/x.txt', '../out.txt', 'sub/y.txt']) put(f)
    const refs = ['ui/deep.html?x=1#y', '.hidden/x.txt', '../out.txt', 'sub', 'data:x', '%zz', '#a']
    writeFileSync(
      page,
      readFileSync(page, 'utf8').replace(
        '</main>',
        `${refs.map(r => `<a href="${r}"></a>`).join('')}</main>`,
      ),
    )
    const names = publishFolder(root, dir).files.map(f => f.as)
    expect(names.filter(n => !n.startsWith('assets/'))).toEqual([
      'index.html',
      'index.md',
      'b.txt',
      'ui/deep.html',
      'ui/hold-shelf.html',
      'ui/img/a b.png',
      'ui/place-hold.html',
    ])
  })

  it('copies the licence of a vendor file that the page does not name', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    const assets = join(root, 'docs/prd/_assets')
    for (const f of ['lib.min.js', 'lib.LICENSE.txt', 'bare.js']) writeFileSync(join(assets, f), f)
    const path = join(root, PRD, 'index.html')
    writeFileSync(
      path,
      readFileSync(path, 'utf8').replace(
        '<!-- /skillsaw:script -->',
        '<script src="../_assets/lib.min.js"></script><script src="../_assets/bare.js"></script>$&',
      ),
    )
    const out = publishFolder(root, PRD)
    expect(read(out.dir, 'assets/lib.LICENSE.txt')).toBe('lib.LICENSE.txt')
    expect(read(out.dir, 'assets/bare.js')).toBe('bare.js')
  })

  it('keeps its own index.md when the page names a file with that name', () => {
    const page = onePager()
    const root = dirname(dirname(dirname(dirname(page))))
    writeFileSync(join(dirname(page), 'index.md'), 'mine')
    writeFileSync(
      page,
      readFileSync(page, 'utf8').replace('</main>', '<a href="index.md">x</a></main>'),
    )
    expect(read(publishFolder(root, dirname(page)).dir, 'index.md')).not.toBe('mine')
  })

  it('leaves the script path of a vendor file that is not there', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    rmSync(join(root, 'docs/prd/_assets'), { recursive: true })
    const out = publishFolder(root, PRD)
    expect(read(out.dir, 'index.html')).toContain('../_assets/mermaid.min.js')
    expect(out.files.map(f => f.as)).not.toContain('assets/mermaid.min.js')
  })

  it('keeps the anchor of a link that gets a link outside the repo', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    addAdr(root, ADR)
    publishRecord(root, ADR, 'https://claude.ai/artifact/AdrLink')
    const path = join(root, PRD, 'index.html')
    const link = 'href="../../adr/0001-export-jobs-on-the-queue/index.html'
    writeFileSync(path, readFileSync(path, 'utf8').replace(`${link}"`, `${link}#decision"`))
    expect(read(publishFolder(root, PRD).dir, 'index.html')).toContain(
      'href="https://claude.ai/artifact/AdrLink#decision"',
    )
  })

  it('leaves the records of an index that are not a list', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    updateIndex(root, 'prd')
    const path = join(root, 'docs/prd/index.html')
    for (const records of ['not json', '[{"href":3}]']) {
      const text = readFileSync(path, 'utf8').replace(
        /(id="records">)[\s\S]*?(<\/script>)/,
        (_, a, b) => `${a}${records}${b}`,
      )
      writeFileSync(path, text)
      expect(read(publishFolder(root, 'prd/index').dir, 'index.html')).toContain(
        `id="records">${records}</script>`,
      )
    }
  })

  it('gives a design review its stages and its Markdown, and not review.json or the responses', () => {
    const root = reviewRepo()
    const dir = writeSample(root)
    buildReview(root, dir)
    writeFileSync(join(dir, 'responses.json'), '[]')
    const out = publishFolder(root, dir)
    const names = out.files.map(f => f.as)
    const stages = readdirSync(join(dir, 'stages')).map(s => `stages/${s}`)
    expect(stages.length).toBe(2)
    for (const s of stages) expect(names).toContain(s)
    expect(names).toContain('index.md')
    expect(names).not.toContain('review.json')
    expect(names).not.toContain('responses.json')
    expect(read(out.dir, 'index.md')).toContain('## The shelf list')
  })

  it('publishes a triage run, and a quality report with no Markdown, which gets its text from its script', async () => {
    const t = mkdtempSync(join(tmpdir(), 'skillsaw-publish-'))
    const made = await main(
      [
        'triage',
        'new',
        'acme',
        '--title',
        'ACME triage',
        '--owner',
        'Sam',
        '--scope',
        'space ACME',
        '--date',
        '2026-12-01',
      ],
      { cwd: t, out: () => {}, err: () => {} },
    )
    expect(made).toBe(0)
    const triage = publishFolder(t, 'docs/triage/2026-12-01-acme')
    expect(triage.key).toBe('triage/2026-12-01-acme')
    expect(triage.files.map(f => f.as).slice(0, 2)).toEqual(['index.html', 'index.md'])
    expect(read(triage.dir, 'index.md')).toContain('ACME triage')

    const q = pyRepo()
    const path = writeReport(q, measure(q, { base: 'main', run: fakeRun(q) }), undefined, {
      owner: 'Dev',
    }).path
    const report = publishFolder(q, relative(q, path))
    const names = report.files.map(f => f.as)
    expect(names[0]).toBe('index.html')
    expect(names).not.toContain('index.md')
    expect(read(report.dir, 'index.html')).not.toContain('For an LLM')
    expect(read(report.dir, 'index.html')).toContain(
      '<link rel="stylesheet" href="assets/skillsaw.css">',
    )
  })

  it('refuses a work item whose id is a path out of the folder of the items', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    const path = join(root, PRD, 'index.html')
    const id = '../../../../../docs/out'
    writeFileSync(path, readFileSync(path, 'utf8').replaceAll('id="WI-1"', `id="${id}"`))
    expect(() => publishFolder(root, PRD)).toThrow(`the id "${id}" of a work item has a slash`)
    expect(existsSync(join(root, 'docs/out.md'))).toBe(false)
  })

  it('refuses a page that is not built, and a path that is not a page', () => {
    const { root } = example('prd', `${PRD}/index.html`)
    const path = join(root, PRD, 'index.html')
    writeFileSync(path, SCRIPT_BLOCK.replace(readFileSync(path, 'utf8'), EMPTY_SCRIPT))
    expect(() => publishFolder(root, PRD)).toThrow(/is not built: run `skillsaw prd build/)
    expect(() => publishFolder(root, 'tree')).toThrow(/run `publish tree`/)
    expect(() => publishFolder(root, 'docs/nothing')).toThrow(/is not a page of the tree/)
  })
})

describe('skillsaw publish', () => {
  it('prints the folder and its files, or JSON for a publish tool', async () => {
    const { root } = example('prd', `${PRD}/index.html`)
    const text = await run(root, PRD)
    expect(text.code).toBe(0)
    const lines = text.out.split('\n')
    expect(lines[0]).toMatch(
      /^\.skillsaw\/publish\/prd\/2026-12-01-example: 19 files, \d+(\.\d)? MB$/,
    )
    expect(lines[1]).toBe('  index.html')
    // A small folder gives its size in KB.
    const page = onePager()
    const small = await run(dirname(dirname(dirname(dirname(page)))), dirname(page))
    expect(small.out.split('\n')[0]).toMatch(
      /^\.skillsaw\/publish\/one-pager\/2026-03-01-hold-queue: \d+ files, \d+ KB$/,
    )
    const json = await run(root, PRD, '--json')
    const data = JSON.parse(json.out) as {
      key: string
      dir: string
      files: { as: string; path: string }[]
    }
    expect(data.key).toBe('prd/2026-12-01-example')
    expect(relative(root, data.dir)).toBe('.skillsaw/publish/prd/2026-12-01-example')
    expect(data.files[0]).toEqual({ as: 'index.html', path: join(data.dir, 'index.html') })
    expect((await run(root)).err).toBe('error: use `publish <page> [--json]`')
  })
})
