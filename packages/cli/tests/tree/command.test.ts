import { createHash } from 'node:crypto'
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { loadConfig } from '../../src/core/config'
import { stripCrumbs } from '../../src/core/crumbs'
import { parse } from '../../src/core/html'
import { pageRow } from '../../src/core/index-page'
import type { TreeFile } from '../../src/tree/core'

function makeRepo(config?: unknown): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-tree-'))
  if (config) {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify(config))
  }
  return root
}

async function run(root: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd: root, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(argv, io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

const OP = 'docs/one-pagers/2026-11-02-hold-queue'
const PRD = 'docs/prd/2026-11-03-hold-queue'
const ADR = 'docs/adr/0001-queue-store'
const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8')
const treeJson = (root: string) => JSON.parse(read(root, 'docs/tree.json')) as TreeFile

/** One-pager → PRD → ADR, made with the real commands. */
async function chain(config?: unknown): Promise<string> {
  const root = makeRepo(config)
  const made = [
    await run(
      root,
      'one-pager',
      'new',
      'hold-queue',
      '--title',
      'Hold <queue>',
      '--owner',
      'Ann',
      '--date',
      '2026-11-02',
    ),
    await run(
      root,
      'prd',
      'new',
      'hold-queue',
      '--title',
      'Hold queue',
      '--owner',
      'Ann',
      '--one-pager',
      OP,
      '--date',
      '2026-11-03',
    ),
    await run(
      root,
      'adr',
      'new',
      'queue-store',
      '--title',
      'Queue store',
      '--owner',
      'Bo',
      '--prd',
      PRD,
      '--date',
      '2026-11-04',
    ),
  ]
  for (const m of made) {
    expect(m.code).toBe(0)
    expect(m.err).not.toContain('warning')
  }
  return root
}

/** Each file of the repo with its text, for a byte compare. */
function snapshot(root: string): Map<string, string> {
  const out = new Map<string, string>()
  const walk = (dir: string) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      if (e.isDirectory()) walk(p)
      else out.set(relative(root, p), readFileSync(p, 'utf8'))
    }
  }
  walk(root)
  return out
}

interface Nav {
  here: string
  kb: string
  groups: {
    title: string
    projects: {
      title: string
      href: string
      docs: { key: string; label: string; title: string; href: string }[]
    }[]
  }[]
}
const navOf = (text: string): Nav =>
  JSON.parse(
    /<script type="application\/json" class="sk-nav">([\s\S]*?)<\/script>/.exec(text)![1]!,
  ) as Nav

const crumbs = (text: string) =>
  /<!-- skillsaw:crumbs -->([\s\S]*?)<!-- \/skillsaw:crumbs -->/.exec(text)?.[1] ?? ''
const crumbText = (text: string) =>
  parse(crumbs(text))
    .findAll('li')
    .map(li => li.text().trim())

describe('skillsaw tree', () => {
  it('does nothing in a repo with no pages', async () => {
    const root = makeRepo()
    expect(await run(root, 'tree', 'build')).toMatchObject({
      code: 0,
      out: 'no pages: nothing to build',
    })
    expect(await run(root, 'index', 'all')).toMatchObject({ code: 0 })
    expect(existsSync(join(root, 'docs/tree.json'))).toBe(false)
    expect(existsSync(join(root, 'docs/index.html'))).toBe(false)
  })

  it('builds the knowledge base and the crumbs on each new page, with no change on a second build', async () => {
    const root = await chain()
    expect(treeJson(root)).toEqual({
      title: 'Knowledge base',
      owner: 'skillsaw',
      groups: [],
      place: {},
      published: {},
    })
    const adr = read(root, `${ADR}/index.html`)
    expect(crumbText(adr)).toEqual([
      'Knowledge base',
      'Not placed',
      'Hold <queue>',
      'Hold queue',
      'Queue store',
    ])
    expect(adr.indexOf('<!-- skillsaw:crumbs -->')).toBe(
      adr.indexOf('<!-- /skillsaw:style -->') + 24,
    )
    const links = parse(crumbs(adr))
      .findAll('a')
      .map(a => a.attrs.href)
    expect(links).toEqual([
      '../../index.html',
      '../../index.html#group-not-placed',
      '../../one-pagers/2026-11-02-hold-queue/index.html',
      '../../prd/2026-11-03-hold-queue/index.html',
    ])
    expect(crumbs(adr)).toContain('<span aria-current="page">Queue store</span>')
    const op = read(root, `${OP}/index.html`)
    expect(op).toMatch(/<body[^>]*><!-- skillsaw:crumbs -->/)
    expect(crumbText(read(root, 'docs/adr/index.html'))).toEqual([
      'Knowledge base',
      'Architecture decision records',
    ])

    const before = snapshot(root)
    expect(await run(root, 'tree', 'build')).toMatchObject({
      code: 0,
      out: 'docs/index.html: 3 pages in 1 group',
    })
    const after = snapshot(root)
    expect([...after.keys()]).toEqual([...before.keys()])
    for (const [file, text] of after) expect(text, file).toBe(before.get(file))
  })

  it('writes a knowledge base page that the index reads: a tree of projects and a panel of documents', async () => {
    const root = await chain()
    const kb = read(root, 'docs/index.html')
    const row = pageRow(join(root, 'docs/index.html'), 'kb')
    expect(row).toMatchObject({ title: 'Knowledge base', state: 'current', author: 'skillsaw' })
    const doc = parse(kb)
    // One visible title: no overline, no lead, no "The tree" heading, no row of kind links.
    expect(kb).not.toContain('class="overline"')
    expect(kb).not.toContain('The tree')
    expect(kb).not.toContain('kb-kinds')
    expect(kb.match(/>Knowledge base</g)?.length).toBe(3) // the <title>, the hidden h1 and the crumb
    // The tree of the frame is data in the crumb block; the runtime draws it in nav.toc.
    const nav = navOf(kb)
    expect(nav.here).toBe('tree')
    expect(nav.groups.map(g => g.title)).toEqual(['Not placed'])
    const proj = nav.groups[0]!.projects
    expect(proj.map(p => p.href)).toEqual(['#p-one-pager-2026-11-02-hold-queue'])
    expect(proj[0]!.docs.map(d => d.href)).toEqual([
      'one-pagers/2026-11-02-hold-queue/index.html',
      'prd/2026-11-03-hold-queue/index.html',
      'adr/0001-queue-store/index.html',
    ])
    expect(proj[0]!.docs.map(d => d.label)).toEqual(['One-pager', 'PRD', 'ADR'])
    expect(doc.findAll('nav', 'toc').length).toBe(1)
    const adrNav = navOf(read(root, `${ADR}/index.html`))
    expect(adrNav.here).toBe('adr/0001-queue-store')
    expect(adrNav.kb).toBe('../../index.html')
    expect(adrNav.groups[0]!.projects[0]!.href).toBe(
      '../../index.html#p-one-pager-2026-11-02-hold-queue',
    )
    expect(adrNav.groups[0]!.projects[0]!.docs[2]).toMatchObject({
      key: 'adr/0001-queue-store',
      href: '#',
    })
    const panel = doc.byId('p-one-pager-2026-11-02-hold-queue')!
    expect(panel.findAll('h2')[0]!.text()).toBe('Hold <queue>')
    expect(kb).not.toContain('Hold <queue>')
    const kinds = panel.findAll('div', 'kb-row').map(r => r.attrs['data-kind'])
    expect(kinds).toEqual(['one-pager', 'prd', 'adr', 'walkthrough'])
    expect(panel.findAll('div', 'kb-row')[3]!.text()).toContain('None yet')
    // A row gives what its document holds, and never repeats the lead of the project.
    const lead = panel.findAll('p', 'kb-lead')[0]?.text() ?? ''
    for (const li of panel.findAll('li')) if (lead) expect(li.text()).not.toContain(lead)
    expect(panel.findAll('div', 'kb-row')[2]!.text()).toContain('2 options')
    expect(doc.byId('whats-new')!.findAll('tr').length).toBeGreaterThan(1)
    expect(doc.findAll('input').length).toBe(0) // the search is in the top bar of the runtime
    expect(doc.findAll('select').length).toBe(0)
  })

  it('names the first crumb with the livery name, and the group with the tracker project', async () => {
    const root = await chain({ livery: { name: 'Acme' } })
    const op = join(root, `${OP}/index.html`)
    writeFileSync(
      op,
      read(root, `${OP}/index.html`).replace(
        '</dl>',
        '<div><dt>Project</dt><dd data-meta="tracker" data-tracker="project"><a href="https://linear.app/acme/project/hold-queue-0fc3c3aea6e8">https://linear.app/acme/project/hold-queue-0fc3c3aea6e8</a></dd></div></dl>',
      ),
    )
    expect((await run(root, 'tree', 'build')).code).toBe(0)
    // With a livery name, the wordmark of the top bar links the knowledge base: no crumb for it.
    expect(crumbText(read(root, `${ADR}/index.html`))).toEqual([
      'Hold queue',
      'Hold <queue>',
      'Hold queue',
      'Queue store',
    ])
    expect(crumbText(read(root, 'docs/adr/index.html'))).toEqual(['Architecture decision records'])
    expect(crumbText(read(root, 'docs/index.html'))).toEqual([])
    // A page with the title of a page above it shows its kind: "PRD", not the title again.
    const prd = join(root, `${PRD}/index.html`)
    writeFileSync(
      prd,
      read(root, `${PRD}/index.html`).replace('<h1>Hold queue</h1>', '<h1>Hold &lt;queue&gt;</h1>'),
    )
    expect((await run(root, 'tree', 'build')).code).toBe(0)
    expect(crumbText(read(root, `${ADR}/index.html`))).toEqual([
      'Hold queue',
      'Hold <queue>',
      'PRD',
      'Queue store',
    ])
  })

  it('takes the owner and the title of tree.json, and the groups, and keeps what the agent wrote', async () => {
    const root = await chain()
    const t = treeJson(root)
    t.owner = 'Docs team'
    t.title = 'Hold queue knowledge'
    t.groups = [{ id: 'hold', title: 'Hold queue' }]
    t.place = { [OP.replace('docs/one-pagers', 'one-pager')]: { group: 'hold' } }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(t, null, 2))
    const written = read(root, 'docs/tree.json')
    expect((await run(root, 'tree', 'build')).code).toBe(0)
    expect(read(root, 'docs/tree.json')).toBe(written)
    const row = pageRow(join(root, 'docs/index.html'), 'kb')
    expect(row).toMatchObject({ title: 'Hold queue knowledge', author: 'Docs team' })
    expect(crumbText(read(root, `${PRD}/index.html`))).toEqual([
      'Knowledge base',
      'Hold queue',
      'Hold <queue>',
      'Hold queue',
    ])
    expect(await run(root, 'tree', 'show')).toMatchObject({
      code: 0,
      out: [
        'Hold queue',
        '  one-pager/2026-11-02-hold-queue  draft  Hold <queue>',
        '    prd/2026-11-03-hold-queue  draft  Hold queue',
        '      adr/0001-queue-store  proposed  Queue store',
      ].join('\n'),
    })
    expect(await run(root, 'tree', 'check', '--strict')).toMatchObject({
      code: 0,
      out: 'docs/tree.json: ok',
    })
  })

  it('checks tree.json: --strict fails on pages that are not placed', async () => {
    const root = await chain()
    expect(await run(root, 'tree', 'check')).toMatchObject({ code: 0, out: 'docs/tree.json: ok' })
    const strict = await run(root, 'tree', 'check', '--strict')
    expect(strict.code).toBe(1)
    expect(strict.out).toBe(
      'docs/tree.json: 1 problem\n  - one-pager/2026-11-02-hold-queue is not placed: give it a group',
    )
    const t = treeJson(root)
    t.place = { 'prd/nope': { group: 'x' } }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(t))
    expect((await run(root, 'tree', 'check')).out).toContain('place: prd/nope names no page')
  })

  it('lists stale pages parents first and the knowledge base last, and records a publish', async () => {
    const root = await chain()
    const stale = await run(root, 'tree', 'stale')
    expect(stale).toMatchObject({
      code: 0,
      out: [
        `one-pager/2026-11-02-hold-queue  ${OP}/index.html`,
        `prd/2026-11-03-hold-queue  ${PRD}/index.html`,
        `adr/0001-queue-store  ${ADR}/index.html`,
        'adr/index  docs/adr/index.html',
        'prd/index  docs/prd/index.html',
        'one-pager/index  docs/one-pagers/index.html',
        'tree  docs/index.html',
      ].join('\n'),
    })
    expect((await run(root, 'tree', 'publish-record', OP, '--url', 'http://x.test/a')).code).toBe(2)
    const url = 'https://claude.ai/public/artifacts/op-1'
    expect(await run(root, 'tree', 'publish-record', OP, '--url', url)).toMatchObject({ code: 0 })
    const hash = createHash('sha256')
      .update(readFileSync(join(root, OP, 'index.html')))
      .digest('hex')
    expect(treeJson(root).published).toEqual({ 'one-pager/2026-11-02-hold-queue': { url, hash } })
    expect(parse(crumbs(read(root, `${PRD}/index.html`))).findAll('a')[2]!.attrs.href).toBe(url)
    expect((await run(root, 'tree', 'stale')).out.split('\n')[0]).toBe(
      `prd/2026-11-03-hold-queue  ${PRD}/index.html`,
    )

    expect(
      (await run(root, 'tree', 'publish-record', `${ADR}/index.html`, '--url', `${url}-adr`)).code,
    ).toBe(0)
    expect(
      (await run(root, 'tree', 'publish-record', 'docs/one-pagers', '--url', `${url}-ops`)).code,
    ).toBe(0)
    expect(treeJson(root).published['one-pager/index']?.url).toBe(`${url}-ops`)

    // The flow of the skill: publish what stale prints, in its order, until it prints none.
    // The first knowledge base URL changes each crumb, so the pages need one more pass.
    // A page that is published again keeps its URL.
    const urls = new Map(Object.entries(treeJson(root).published).map(([k, v]) => [k, v.url]))
    let passes = 0
    for (
      let out = (await run(root, 'tree', 'stale')).out;
      out !== 'none';
      out = (await run(root, 'tree', 'stale')).out
    ) {
      passes++
      expect(passes).toBeLessThan(4)
      for (const line of out.split('\n')) {
        const key = line.split('  ')[0]!
        if (!urls.has(key)) urls.set(key, `${url}-${urls.size}`)
        expect((await run(root, 'tree', 'publish-record', key, '--url', urls.get(key)!)).code).toBe(
          0,
        )
      }
    }
    expect(passes).toBe(2)
  })

  it('puts the up link of tree.json first in each crumb and on the knowledge base page', async () => {
    const root = await chain()
    const before = crumbText(read(root, `${PRD}/index.html`))
    expect(crumbText(read(root, 'docs/index.html'))).toEqual(['Knowledge base'])

    const t = treeJson(root)
    t.up = { title: 'Bench <docs>', url: 'https://bench.example.com/kb/' }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(t, null, 2))
    const written = read(root, 'docs/tree.json')
    expect((await run(root, 'tree', 'build')).code).toBe(0)
    expect(read(root, 'docs/tree.json')).toBe(written)

    expect(crumbText(read(root, `${PRD}/index.html`))).toEqual(['Bench <docs>', ...before])
    expect(parse(crumbs(read(root, `${ADR}/index.html`))).findAll('a')[0]!.attrs.href).toBe(
      'https://bench.example.com/kb/',
    )
    expect(crumbText(read(root, 'docs/adr/index.html'))).toEqual([
      'Bench <docs>',
      'Knowledge base',
      'Architecture decision records',
    ])
    expect(crumbText(read(root, 'docs/index.html'))).toEqual(['Bench <docs>', 'Knowledge base'])
    expect(pageRow(join(root, 'docs/index.html'), 'kb').title).toBe('Knowledge base')
    expect(await run(root, 'tree', 'check')).toMatchObject({ code: 0, out: 'docs/tree.json: ok' })

    // A second build changes nothing; without the up link, the crumbs are as before.
    const files = snapshot(root)
    expect((await run(root, 'tree', 'build')).code).toBe(0)
    expect(snapshot(root)).toEqual(files)
    delete t.up
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(t, null, 2))
    expect((await run(root, 'tree', 'build')).code).toBe(0)
    expect(crumbText(read(root, `${PRD}/index.html`))).toEqual(before)
    expect(crumbText(read(root, 'docs/index.html'))).toEqual(['Knowledge base'])

    // tree check refuses an up link that is not http(s); a bad shape is a usage error.
    t.up = { title: 'Bench', url: 'javascript:alert(1)' }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(t))
    expect(await run(root, 'tree', 'check')).toMatchObject({
      code: 1,
      out: 'docs/tree.json: 1 problem\n  - up: the url must be an http or https URL',
    })
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify({ ...t, up: 'https://x.test/' }))
    const bad = await run(root, 'tree', 'build')
    expect(bad.code).toBe(2)
    expect(bad.err).toContain('docs/tree.json: up must be { title, url }')
  })

  it('links under tracker.pagesUrl when there is no published link, never a blob URL', async () => {
    const root = await chain({ tracker: { pagesUrl: 'https://pages.example.com/repo' } })
    const links = parse(crumbs(read(root, `${ADR}/index.html`)))
      .findAll('a')
      .map(a => a.attrs.href)
    expect(links[0]).toBe('https://pages.example.com/repo/docs/index.html')
    expect(links[2]).toBe(
      'https://pages.example.com/repo/docs/one-pagers/2026-11-02-hold-queue/index.html',
    )
  })

  it('keeps the checks of triage and other kinds green with the crumbs in the page', async () => {
    const root = makeRepo()
    expect(
      (
        await run(
          root,
          'triage',
          'new',
          'acme',
          '--title',
          'T',
          '--owner',
          'Sam',
          '--date',
          '2026-12-01',
        )
      ).code,
    ).toBe(0)
    const page = read(root, 'docs/triage/2026-12-01-acme/index.html')
    expect(crumbs(page)).not.toBe('')
    expect(stripCrumbs(page)).not.toContain('skillsaw:crumbs')
    expect(await run(root, 'triage', 'check', 'docs/triage/2026-12-01-acme')).toMatchObject({
      code: 0,
    })
    expect(
      await run(root, 'one-pager', 'new', 'x', '--title', 'X', '--owner', 'Ann'),
    ).toMatchObject({ code: 0 })
  })

  it('gives the same check output for each kind with and without the crumbs', async () => {
    const root = await chain()
    const review = await run(
      root,
      'review',
      'new',
      'hold-choices',
      '--title',
      'Hold queue choices',
      '--owner',
      'Ann',
      '--from-one-pager',
      OP,
      '--date',
      '2026-11-05',
    )
    expect(review.code).toBe(0)
    const walk = await run(
      root,
      'walkthrough',
      'new',
      'hold',
      '--title',
      'Hold',
      '--owner',
      'Ann',
      '--date',
      '2026-11-06',
    )
    expect(walk.code).toBe(0)
    const RV = 'docs/design-reviews/2026-11-05-hold-choices'
    // A review with no step problem, so its check compares the page with a new build.
    const rv = JSON.parse(read(root, `${RV}/review.json`))
    rv.purpose = 'Choose the hold queue layout.'
    rv.interview = [{ question: 'Who reviews?', answer: 'Staff leads.', source: 'User' }]
    rv.steps = [
      {
        id: 'words',
        section: 'Other',
        type: 'text',
        title: 'Anything else',
        prompt: 'What did we miss?',
        variants: [],
      },
    ]
    writeFileSync(join(root, RV, 'review.json'), JSON.stringify(rv, null, 2))
    expect((await run(root, 'review', 'build', RV)).code).toBe(0)
    expect(await run(root, 'review', 'check', RV)).toMatchObject({ code: 0 })
    const WT = 'docs/walkthroughs/2026-11-06-hold'
    // A note with a problem and a warning, so the two outputs have lines to compare.
    const note = await run(
      root,
      'note',
      'new',
      'Hold queue notes',
      '--owner',
      'Ann',
      '--related',
      PRD,
      '--date',
      '2026-11-07',
    )
    expect(note.code).toBe(0)
    const NOTE = 'docs/notes/2026-11-07-hold-queue-notes'
    writeFileSync(
      join(root, NOTE, 'index.html'),
      read(root, `${NOTE}/index.html`).replace('{{One or two', 'We utilize {{One or two'),
    )
    expect((await run(root, 'note', 'build', NOTE)).code).toBe(0)
    const cases: [string, string][] = [
      ['one-pager', OP],
      ['prd', `${PRD}/index.html`],
      ['adr', `${ADR}/index.html`],
      ['review', RV],
      ['walkthrough', WT],
      ['note', NOTE],
    ]
    for (const [kind, path] of cases) {
      const file = join(root, path.endsWith('.html') ? path : `${path}/index.html`)
      const text = readFileSync(file, 'utf8')
      expect(crumbs(text), kind).not.toBe('')
      const withCrumbs = await run(root, kind, 'check', path)
      writeFileSync(file, stripCrumbs(text))
      const without = await run(root, kind, 'check', path)
      writeFileSync(file, text)
      expect(withCrumbs, kind).toEqual(without)
    }
  })

  it('never writes over a docs/index.html that is not a knowledge base, and the page command still works', async () => {
    const root = makeRepo()
    mkdirSync(join(root, 'docs'))
    writeFileSync(join(root, 'docs/index.html'), '<h1>My site</h1>')
    const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const made = await run(
        root,
        'one-pager',
        'new',
        'x',
        '--title',
        'X',
        '--owner',
        'Ann',
        '--date',
        '2026-11-02',
      )
      expect(made.code).toBe(0)
      expect(warn).toHaveBeenCalledTimes(1)
      expect(String(warn.mock.calls[0]![0])).toMatch(/^warning: tree build: /)
    } finally {
      warn.mockRestore()
    }
    expect(read(root, 'docs/index.html')).toBe('<h1>My site</h1>')
    expect((await run(root, 'tree', 'build')).code).toBe(2)
  })

  it('has a folder in docs show and docs set --tree', async () => {
    const root = makeRepo({ docs: { adr: 'skillsaw/adr' } })
    expect(loadConfig(root).tree).toBe('skillsaw')
    const shown = await run(root, 'docs', 'show')
    expect(JSON.parse(shown.out).tree).toBe('skillsaw')
    expect(shown.err).toContain('tree: skillsaw (the folder of the other kinds)')
    const set = await run(root, 'docs', 'set', '--tree', 'kb')
    expect(JSON.parse(set.out).tree).toBe('kb')
    expect(set.err).toContain('tree: kb (config)')
    expect(loadConfig(root).docs).not.toHaveProperty('tree')
    expect((await run(root, 'docs', 'set', '--tree', '../out')).code).toBe(2)
  })

  it('warns of the folders that an earlier version made inside a folder with a slash at its end', async () => {
    const root = makeRepo({ docs: { adr: 'docs/adr/' } })
    mkdirSync(join(root, 'docs/adr/prd'), { recursive: true })
    const prd =
      'warning: docs/adr/prd is not read: the prd folder is docs/prd now. Move it, or run `skillsaw docs set --prd docs/adr/prd`'
    expect((await run(root, 'tree', 'show')).err).toBe(prd)
    writeFileSync(join(root, 'docs/adr/tree.json'), '{}')
    expect((await run(root, 'docs', 'show')).err.split('\n').slice(-2)).toEqual([
      prd,
      'warning: docs/adr/tree.json is not read: the tree folder is docs now. Move it, or run `skillsaw docs set --tree docs/adr`',
    ])
    const set = await run(root, 'docs', 'set', '--prd', 'docs/adr/prd', '--tree', 'docs/adr')
    expect(set.err).not.toContain('warning')
    const plain = makeRepo({ docs: { adr: 'docs/adr/', prd: 'docs/prd/' } })
    mkdirSync(join(plain, 'docs/prd'), { recursive: true })
    expect((await run(plain, 'tree', 'show')).err).toBe('')
  })
})

describe('skillsaw tree: the tech tree of the ideas', () => {
  const B = 'docs/ideas/2026-11-02-qr-upload'

  /** Two ideas; the second one needs the first one. */
  async function ideas(): Promise<string> {
    const root = makeRepo()
    await run(
      root,
      'idea',
      'new',
      'camera',
      '--title',
      'Camera',
      '--owner',
      'Sam',
      '--date',
      '2026-11-01',
    )
    await run(
      root,
      'idea',
      'new',
      'qr-upload',
      '--title',
      'QR upload',
      '--owner',
      'Sam',
      '--date',
      '2026-11-02',
    )
    return root
  }
  const need = (root: string, href: string) =>
    writeFileSync(
      join(root, B, 'index.html'),
      read(root, `${B}/index.html`).replace(
        '<dd data-meta="needs">None</dd>',
        `<dd data-meta="needs"><a href="${href}">Camera</a></dd>`,
      ),
    )

  it('gives a new idea a Needs cell, and shows no tech tree while no idea needs an idea', async () => {
    const root = await ideas()
    expect(read(root, `${B}/index.html`)).toContain('<dd data-meta="needs">None</dd>')
    expect(parse(read(root, 'docs/index.html')).byId('tech-tree')).toBeUndefined()
  })

  it('draws one node for each idea and one line for each need, in a pane of the knowledge base', async () => {
    const root = await ideas()
    need(root, '../2026-11-01-camera/index.html')
    expect((await run(root, 'tree', 'build')).code).toBe(0)
    const pane = parse(read(root, 'docs/index.html')).byId('tech-tree')!
    expect(pane.attrs.class).toBe('kb-pane')
    const nodes = pane.findAll('a', 'kb-tt-node')
    expect(nodes.map(n => n.attrs.href)).toEqual([
      'ideas/2026-11-01-camera/index.html',
      'ideas/2026-11-02-qr-upload/index.html',
    ])
    expect(nodes.map(n => n.attrs['data-locked'])).toEqual([undefined, ''])
    expect(nodes[1]!.attrs['aria-label']).toBe('QR upload, Draft, needs Camera')
    expect(pane.findAll('path', 'kb-tt-edge')).toHaveLength(1)
    expect(pane.findAll('ol', 'kb-tt-list')[0]!.text()).toBe(
      'Tier 1: Camera (Draft)Tier 2: QR upload (Draft, locked, needs Camera)',
    )
    expect((await run(root, 'tree', 'check')).out).toContain('ok')
  })

  it('accepts a Needs link with a query, and an ideas folder with a slash at the end', async () => {
    const root = await ideas()
    await run(root, 'docs', 'set', '--idea', 'docs/ideas/')
    need(root, '../2026-11-01-camera/index.html?v=2')
    expect((await run(root, 'idea', 'check', B)).out).not.toContain('not an idea page')
  })

  it('fails the check of an idea whose Needs cell links no idea page', async () => {
    const root = await ideas()
    need(root, '../2026-11-09-gone/index.html')
    const { out } = await run(root, 'idea', 'check', B)
    expect(out).toContain(
      'dd[data-meta="needs"] links ../2026-11-09-gone/index.html, but that is not an idea page',
    )
  })
})
