import { mkdtempSync, readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { parse } from '../../src/core/html'
import { pageRow } from '../../src/core/index-page'
import { proseErrors } from '../../src/prose/prose'
import type { Item, Run } from '../../src/triage/core'

function makeRepo(tracker = true): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-triage-'))
  if (tracker) {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({ tracker: { kind: 'linear', space: 'ACME' } }),
    )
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

const DIR = 'docs/triage/2026-12-01-acme'
const read = (root: string): Run =>
  JSON.parse(readFileSync(join(root, DIR, 'triage.json'), 'utf8')) as Run
const write = (root: string, r: Run) =>
  writeFileSync(join(root, DIR, 'triage.json'), JSON.stringify(r, null, 2) + '\n')
const page = (root: string) => readFileSync(join(root, DIR, 'index.html'), 'utf8')

const ITEMS: Omit<Item, 'state'>[] = [
  {
    id: 'ACME-1',
    type: 'project',
    title: 'Billing export',
    url: 'https://tracker.example.com/ACME/project/1',
    signals: {
      updated: '2026-11-20',
      description: 'ok',
      owner: 'Sam',
      openIssues: 2,
      doneIssues: 1,
    },
  },
  {
    id: 'ACME-2',
    type: 'epic',
    title: 'Invoice <PDF> layout',
    url: 'https://tracker.example.com/ACME/epic/2',
    signals: {
      updated: '2026-05-01',
      description: 'none',
      owner: '',
      openIssues: 0,
      doneIssues: 0,
    },
  },
]

async function started(): Promise<string> {
  const root = makeRepo()
  const made = await run(
    root,
    'triage',
    'new',
    'acme',
    '--title',
    'ACME triage',
    '--owner',
    'Sam',
    '--scope',
    'space ACME, projects not done',
    '--date',
    '2026-12-01',
  )
  expect(made).toMatchObject({ code: 0, out: DIR })
  writeFileSync(join(root, 'items.json'), JSON.stringify(ITEMS))
  expect(await run(root, 'triage', 'add', DIR, '--file', 'items.json')).toMatchObject({
    code: 0,
    out: `${DIR}: 2 added, 0 updated`,
  })
  return root
}

describe('skillsaw triage', () => {
  it('runs the life of a run: new, add, next, decide, build, check, done, publish', async () => {
    const root = await started()
    const r = read(root)
    expect(r.tracker).toEqual({ kind: 'linear', space: 'ACME' })
    expect(r.items.map(i => i.state)).toEqual(['pending', 'pending'])
    expect(existsSync(join(root, 'docs/triage/index.html'))).toBe(true)

    const next = await run(root, 'triage', 'next', DIR)
    expect(next.code).toBe(0)
    expect(next.out.split('\n')[0]).toBe('ACME-2  10  Invoice <PDF> layout')
    expect(next.out).toContain('    No update for 214 days')
    const all = await run(
      root,
      'triage',
      'next',
      'docs/triage/2026-12-01-acme/triage.json',
      '--all',
    )
    expect(all.out.split('\n').filter(l => !l.startsWith(' '))).toEqual([
      'ACME-2  10  Invoice <PDF> layout',
      'ACME-1  0  Billing export',
    ])

    expect((await run(root, 'triage', 'check', DIR)).code).toBe(0)
    expect((await run(root, 'triage', 'status', DIR, 'done')).code).toBe(2)

    const d = read(root)
    d.items[0]!.state = 'decided'
    d.items[0]!.verdict = { kind: 'keep', reason: 'On track.' }
    d.items[1]!.state = 'applied'
    d.items[1]!.verdict = {
      kind: 'merge',
      reason: 'The same work as the billing export.',
      into: { id: 'ACME-1', url: 'https://tracker.example.com/ACME/project/1' },
    }
    d.items[1]!.interview = [{ question: 'Is it alive?', answer: 'No.', source: 'User' }]
    d.items[1]!.applied = [
      {
        action: 'comment',
        date: '2026-12-01',
        detail: 'Posted the reason.',
        url: 'https://tracker.example.com/ACME/epic/2#c1',
      },
    ]
    write(root, d)
    const stale = await run(root, 'triage', 'check', DIR)
    expect(stale.code).toBe(1)
    expect(stale.out).toContain('run `triage build`')
    expect((await run(root, 'triage', 'build', DIR)).code).toBe(0)
    expect(await run(root, 'triage', 'check', DIR)).toMatchObject({ code: 0, out: `${DIR}: ok` })
    // A decided item is still to do: next gives it, and it blocks done.
    expect((await run(root, 'triage', 'next', DIR)).out.split('\n')[0]).toMatch(/^ACME-1 /)
    expect((await run(root, 'triage', 'status', DIR, 'done')).code).toBe(2)
    const s = read(root)
    s.items[0]!.state = 'skipped'
    write(root, s)
    expect((await run(root, 'triage', 'next', DIR)).out).toBe('none')
    expect((await run(root, 'triage', 'status', DIR, 'done')).code).toBe(0)
    expect(read(root).status).toBe('done')

    expect(
      (
        await run(
          root,
          'triage',
          'publish-record',
          DIR,
          '--url',
          'https://claude.ai/code/artifact/1',
        )
      ).code,
    ).toBe(0)
    expect(read(root).published?.url).toBe('https://claude.ai/code/artifact/1')
    expect(await run(root, 'triage', 'check', DIR)).toMatchObject({ code: 0 })

    const row = pageRow(join(root, DIR, 'index.html'), '2026-12-01-acme')
    expect(row).toMatchObject({
      title: 'ACME triage',
      status: 'Done',
      state: 'done',
      author: 'Sam',
    })
    const html = page(root)
    expect(html).toContain('id="acme-2"')
    expect(html).toContain('data-verdict="merge"')
    expect(html).toContain('Invoice &lt;PDF&gt; layout')
    expect(html).toContain('href="https://tracker.example.com/ACME/epic/2#c1"')
    expect(html).toContain('<td>ACME-2: Is it alive?</td>')
    expect(html).toContain('href="https://claude.ai/code/artifact/1"')
    // Worst first: ACME-2 comes before ACME-1.
    expect(html.indexOf('id="acme-2"')).toBeLessThan(html.indexOf('id="acme-1"'))
  })

  it('build and next give a usage error, not a crash, for an item with no signals', async () => {
    const root = makeRepo()
    await run(
      root,
      'triage',
      'new',
      'acme',
      '--title',
      'ACME',
      '--owner',
      'Sam',
      '--date',
      '2026-12-01',
    )
    const r = read(root)
    write(root, {
      ...r,
      items: [{ ...ITEMS[0], state: 'pending' } as Item, { id: 'ACME-9' } as Item],
    })
    for (const action of ['build', 'next']) {
      const res = await run(root, 'triage', action, DIR)
      expect(res.code).toBe(2)
      expect(res.err).toContain('ACME-9: signals')
    }
  })

  it('check gives a problem line, not a crash, for an item with no signals and an item that is null', async () => {
    const root = await started()
    const r = read(root)
    const { signals: _signals, ...bare } = r.items[0]!
    write(root, { ...r, items: [bare as Item, null as unknown as Item, r.items[1]!] })
    const res = await run(root, 'triage', 'check', DIR)
    expect(res.code).toBe(1)
    expect(res.out.split('\n').slice(1)).toEqual([
      '  - ACME-1: it needs signals',
      '  - an item has no id',
    ])
  })

  it('add refuses signals that are not an object, and then writes nothing', async () => {
    const root = await started()
    const before = readFileSync(join(root, DIR, 'triage.json'), 'utf8')
    for (const signals of [[], null, 'x']) {
      writeFileSync(join(root, 'bad.json'), JSON.stringify([{ ...ITEMS[0], id: 'N', signals }]))
      const res = await run(root, 'triage', 'add', DIR, '--file', 'bad.json')
      expect(res).toMatchObject({ code: 2, err: 'error: bad.json: the item N needs signals' })
    }
    writeFileSync(join(root, 'bad.json'), JSON.stringify([ITEMS[0], { id: ' ' }]))
    expect((await run(root, 'triage', 'add', DIR, '--file', 'bad.json')).err).toBe(
      'error: bad.json: item 2 needs an id',
    )
    writeFileSync(join(root, 'bad.json'), '{}')
    expect((await run(root, 'triage', 'add', DIR, '--file', 'bad.json')).err).toContain(
      'must be a JSON list of items',
    )
    expect(readFileSync(join(root, DIR, 'triage.json'), 'utf8')).toBe(before)
  })

  it('add takes items whose signals have no date, and check reports them', async () => {
    const root = await started()
    const { updated: _updated, ...signals } = ITEMS[0]!.signals
    const items = ['N-1', 'N-2'].map(id => ({ ...ITEMS[0], id, signals }))
    writeFileSync(join(root, 'items.json'), JSON.stringify(items))
    expect((await run(root, 'triage', 'add', DIR, '--file', 'items.json')).code).toBe(0)
    const res = await run(root, 'triage', 'check', DIR)
    expect(res.out).toContain('N-1: signals.updated must be YYYY-MM-DD')
  })

  it('shows each part of a verdict, the target date and a writer with no link', async () => {
    const root = await started()
    const r = read(root)
    r.items[0] = {
      ...r.items[0]!,
      state: 'applied',
      verdict: {
        kind: 'prd',
        reason: 'Big.',
        prd: 'inline',
        prdPage: 'docs/prd/a',
        until: '2027-01-01',
      },
      applied: [{ action: 'comment', date: '2026-12-01', detail: 'Posted <it>.' }],
      interview: [{ question: 'Why?', answer: 'Money.', source: 'User' }],
    }
    r.items[0].signals.targetDate = '2026-12-24'
    write(root, r)
    expect((await run(root, 'triage', 'build', DIR)).code).toBe(0)
    const html = page(root)
    expect(html).toContain(
      '<div class="tr-verdict"><p><span class="tag">prd</span> Big.</p>\n<p>PRD: inline</p>\n<p>Page: <code>docs/prd/a</code></p>\n<p>Look again on 2027-01-01</p></div>',
    )
    expect(html).toContain(
      '<li>2026-12-01 <strong>comment</strong>: Posted &lt;it&gt;.</li></ul>\n</article>',
    )
    expect(html).toContain(
      'Updated 2026-11-20 · Description: ok · Owner: Sam · Target 2026-12-24 · Issues: 2 open, 1 done',
    )
    expect(html).toContain('<tr><td>ACME-1: Why?</td><td>Money.</td><td>User</td></tr>')
    expect(html).toContain(
      '<p class="tr-signals">Updated 2026-05-01 · Description: none · Owner: none · Issues: 0 open, 0 done</p>\n<ul class="tr-reasons">',
    )
    expect((await run(root, 'triage', 'publish-record', DIR, '--url', 'http://x')).code).toBe(2)
  })

  it('next gives a decided item first, with the reason to continue its writes', async () => {
    const root = makeRepo()
    await run(
      root,
      'triage',
      'new',
      'acme',
      '--title',
      'ACME',
      '--owner',
      'Sam',
      '--date',
      '2026-12-01',
    )
    const r = read(root)
    const verdict = { kind: 'close' as const, reason: 'Nobody wants it.' }
    const applied = [{ action: 'comment' as const, date: '2026-12-01', detail: 'ACME-1' }]
    write(root, {
      ...r,
      items: [
        { ...ITEMS[1], state: 'pending' } as Item,
        { ...ITEMS[0], state: 'decided', verdict, applied } as Item,
      ],
    })
    const res = await run(root, 'triage', 'next', DIR)
    expect(res.out.split('\n').slice(0, 2)).toEqual([
      'ACME-1  0  Billing export',
      '    Decided, not applied: continue the writes that are not in the applied list',
    ])
  })

  it('labels the parts of a split and the writes, so the two lists do not read as one', async () => {
    const root = makeRepo()
    await run(
      root,
      'triage',
      'new',
      'acme',
      '--title',
      'ACME',
      '--owner',
      'Sam',
      '--date',
      '2026-12-01',
    )
    const r = read(root)
    const verdict = { kind: 'split' as const, reason: 'Two goals.', parts: ['Web', 'Email'] }
    const applied = [{ action: 'create' as const, date: '2026-12-01', detail: 'Web' }]
    write(root, { ...r, items: [{ ...ITEMS[0], state: 'decided', verdict, applied } as Item] })
    await run(root, 'triage', 'build', DIR)
    expect(page(root)).toContain('<p class="tr-label">Parts</p><ul class="tr-parts">')
    expect(page(root)).toContain(
      '<p class="tr-label">Writes to the tracker</p><ul class="tr-applied">',
    )
  })

  it('add refreshes the signals of a known id and keeps its decision', async () => {
    const root = await started()
    const d = read(root)
    d.items[0]!.state = 'decided'
    d.items[0]!.verdict = { kind: 'keep', reason: 'On track.' }
    write(root, d)
    const fresh = [
      {
        ...ITEMS[0]!,
        title: 'Billing export v2',
        signals: { ...ITEMS[0]!.signals, openIssues: 9 },
      },
      { ...ITEMS[1]!, id: 'ACME-3' },
    ]
    writeFileSync(join(root, 'items.json'), JSON.stringify(fresh))
    expect((await run(root, 'triage', 'add', DIR, '--file', 'items.json')).out).toBe(
      `${DIR}: 1 added, 1 updated`,
    )
    const [one, , three] = read(root).items
    expect(one).toMatchObject({
      title: 'Billing export v2',
      state: 'decided',
      verdict: { kind: 'keep' },
      signals: { openIssues: 9 },
    })
    expect(three).toMatchObject({ id: 'ACME-3', state: 'pending' })

    writeFileSync(join(root, 'bad.json'), JSON.stringify([ITEMS[0], ITEMS[0]]))
    expect((await run(root, 'triage', 'add', DIR, '--file', 'bad.json')).code).toBe(2)
    writeFileSync(join(root, 'bad.json'), JSON.stringify([{ title: 'No id' }]))
    expect((await run(root, 'triage', 'add', DIR, '--file', 'bad.json')).code).toBe(2)
  })

  it('writes the text of its own page in STE', async () => {
    const root = await started()
    const d = read(root)
    d.items[0]!.state = 'decided'
    d.items[0]!.verdict = {
      kind: 'describe',
      reason: 'The epic has no owner.',
      description: 'Add the search box.',
    }
    write(root, d)
    expect((await run(root, 'triage', 'build', DIR)).code).toBe(0)
    expect(proseErrors(parse(page(root)))).toEqual([])
  })

  it('check finds text that is not STE in a verdict, and skips the title from the tracker', async () => {
    const root = await started()
    const d = read(root)
    d.items[0]!.title = 'Search, not filters'
    d.items[1]!.state = 'decided'
    d.items[1]!.verdict = {
      kind: 'describe',
      reason: 'The epic is not just old, it has no owner.',
      description: 'Add the search box. It is worth noting that the team wants it.',
    }
    write(root, d)
    expect((await run(root, 'triage', 'build', DIR)).code).toBe(0)
    const check = await run(root, 'triage', 'check', DIR)
    expect(check.code).toBe(1)
    expect(check.out).toContain(`triage.json ${d.items[1]!.id} reason: STE-CONTRAST`)
    expect(check.out).toContain(`triage.json ${d.items[1]!.id} description: STE-FILLER`)
    expect(check.out).not.toContain('Search, not filters')
  })

  it('never writes a link that is not http(s), and check says so', async () => {
    const root = await started()
    const d = read(root)
    d.items[0]!.url = 'javascript:alert(1)'
    d.items[1]!.state = 'decided'
    d.items[1]!.verdict = {
      kind: 'merge',
      reason: 'Same.',
      into: { id: 'ACME-1', url: 'javascript:alert(2)' },
    }
    write(root, d)
    expect((await run(root, 'triage', 'build', DIR)).code).toBe(0)
    const html = page(root)
    expect(html).not.toMatch(/href="javascript:/)
    expect(html).toContain('javascript:alert(1)')
    expect(html).toContain('<p>Merge into ACME-1 <code>javascript:alert(2)</code></p></div>')
    expect(html).not.toContain('<p>PRD:')
    const check = await run(root, 'triage', 'check', DIR)
    expect(check.code).toBe(1)
    expect(check.out).toContain('ACME-1: url must be an absolute http(s) URL')
  })

  it('new with no tracker config writes empty strings, and refuses a bad slug or date', async () => {
    const root = makeRepo(false)
    const args = ['triage', 'new', 'acme', '--title', 'ACME triage', '--owner', 'Sam']
    expect((await run(root, ...args, '--date', '2026-12-01')).code).toBe(0)
    expect(read(root).tracker).toEqual({ kind: '', space: '' })
    expect((await run(root, ...args, '--date', '2026-12-01')).code).toBe(2) // there already
    expect(
      (await run(root, 'triage', 'new', 'Bad Slug', '--title', 'T', '--owner', 'O')).code,
    ).toBe(2)
    expect((await run(root, ...args, '--date', 'today')).code).toBe(2)
    expect((await run(root, 'triage', 'nope')).code).toBe(2)
    expect((await run(root, 'triage', 'build', 'docs')).code).toBe(2)
  })
})
