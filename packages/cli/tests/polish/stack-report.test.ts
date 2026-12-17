import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import type { RoundRecord } from '../../src/polish/record'
import { endState, stackReportFill, type StackReportData } from '../../src/polish/stack-report'
import { ledger } from './stack-fixture'

const SHA = (c: string) => c.repeat(40)
const HEADS = {
  'orders-model': SHA('a'),
  'orders-api': SHA('1'),
  'orders-page': SHA('2'),
  'orders-filter': SHA('3'),
}

const record = (over: Partial<RoundRecord> = {}): RoundRecord => ({
  round: 1,
  level: 'medium',
  commit: 'abc1234',
  head: SHA('1'),
  gates: [],
  findings: [],
  ...over,
})

const finding = (state: 'fixed' | 'accepted' | 'not-fixed') => ({
  pass: 'Code review' as const,
  severity: 'Important' as const,
  file: 'server/orders/routes.ts',
  finding: 'The route ignores the filter.',
  remediation: 'Keep the filter.',
  state,
  ...(state === 'fixed' ? {} : { reason: 'The team keeps it.' }),
})

/** The data of a run of the invented shop app: round 1 changed the three upper branches. */
const data = (over: Partial<StackReportData> = {}): StackReportData => ({
  ledger: ledger(),
  heads: HEADS,
  pulls: {
    'orders-model': { title: 'Add the order model', records: [] },
    'orders-api': {
      title: 'Add the <orders> routes',
      size: { files: 4, added: 120, removed: 8 },
      records: [
        record({
          score: { before: 71, after: 78 },
          report: 'quality/2026-12-10-orders-api',
          reviewer: 'openai/gpt-5.5',
          authors: ['anthropic'],
          findings: [finding('fixed'), finding('fixed'), finding('accepted'), finding('not-fixed')],
        }),
      ],
      report: {
        href: '../2026-12-10-orders-api/index.html',
        text: 'quality/2026-12-10-orders-api',
      },
    },
    'orders-page': { records: [record({ commit: null, head: SHA('2') })] },
    'orders-filter': { records: [] },
  },
  push: 'git push --atomic origin orders-api orders-page --force-with-lease=orders-page',
  owner: 'A',
  date: '2026-12-10',
  ...over,
})

const page = (d: StackReportData) => {
  const fill = stackReportFill(d)
  return { fill, doc: (key: string) => parse(fill[key]!) }
}
const cells = (html: string) =>
  parse(html)
    .findAll('tr')
    .map(tr => tr.findAll('td').map(td => td.text().replace(/\s+/g, ' ').trim()))
    .filter(r => r.length)

describe('the end state of a stack run', () => {
  it('is stable when the last round changed no branch, and no message or decision is open', () => {
    const l = ledger()
    expect(endState(l, l.waves[0]!.start)).toBe('stable')
  })

  it('is the round limit when the last round of the limit changed a branch', () => {
    const l = { ...ledger(), round: 5 }
    expect(endState(l, HEADS)).toBe('limit')
  })

  it('is stopped for a change or an open message before the limit, and for a restored round', () => {
    const l = ledger()
    expect(endState(l, HEADS)).toBe('stopped')
    l.messages[0]!.state = 'open'
    expect(endState(l, l.waves[0]!.start)).toBe('stopped')
    const restored = ledger()
    restored.waves[0]!.restored = true
    expect(endState(restored, restored.waves[0]!.start)).toBe('stopped')
  })

  it('reads the heads of the start of the report pass, which moves each branch', () => {
    const l = ledger()
    l.waves.push({ round: 1, finish: true, start: l.waves[0]!.start })
    expect(endState(l, HEADS)).toBe('stable')
  })
})

describe('the stack report page', () => {
  it('has the header that the index reads: the title, the lead, the status and the owner', () => {
    const { fill } = page(data())
    expect(fill.TITLE).toBe('Polish stack: orders-filter')
    expect(fill.LEAD).toBe(
      '4 pull requests, round 1 of 5. Stopped before the stack was stable. 2 findings fixed, 1 accepted.',
    )
    expect(fill).toMatchObject({ STATE: 'down', STATUS: 'Stopped', OWNER: 'A', DATE: '2026-12-10' })
    expect(fill.CHANGELOG).toContain('<td>2026-12-10</td><td>A</td>')
  })

  it('shows the stack as a column, bottom first, with the facts of each pull request', () => {
    const cards = page(data()).doc('STACK').findAll('li')
    expect(cards.map(c => c.findAll('span', 'id')[0]!.text())).toEqual(['#11', '#12', '#13', '#14'])
    const api = cards[1]!
    expect(api.findAll('h3')[0]!.text()).toBe('Add the <orders> routes')
    const text = api.text().replace(/\s+/g, ' ')
    expect(text).toContain('orders-api on orders-model')
    expect(text).toContain('4 files, +120 −8')
    expect(text).toContain('71 → 78')
    expect(text).toContain('2 fixed, 1 accepted, 1 not fixed')
    const link = api.findAll('a')[0]!
    expect(link.attrs.href).toBe('../2026-12-10-orders-api/index.html')
  })

  it('shows an empty state for a pull request with no title, no size, no record and no report', () => {
    const top = page(data()).doc('STACK').findAll('li')[3]!
    const text = top.text().replace(/\s+/g, ' ')
    expect(top.findAll('h3')[0]!.text()).toBe('orders-filter')
    expect(text).toContain('SizeNot measured')
    expect(text).toContain('HealthNot measured')
    expect(text).toContain('FindingsNo round record')
    expect(text).toContain('Quality reportNone')
    expect(top.findAll('a')).toEqual([])
  })

  it('marks each contract entry that changed in the run', () => {
    const d = data()
    d.ledger.contracts.push({
      id: 'C-2',
      kind: 'route',
      name: '`POST /api/orders`',
      owner: 'orders-api',
      users: ['orders-page'],
    })
    const rows = cells(page(d).fill.CONTRACTS!)
    expect(rows[0]).toEqual([
      'C-1',
      'response shape',
      'GET /api/orders',
      '#12',
      '#13, #14',
      'Changed in round 1',
    ])
    expect(rows[1]!.at(-1)).toBe('No change')
    expect(page(d).doc('CONTRACTS').findAll('tr')[1]!.attrs['data-changed']).toBe('yes')
  })

  it('shows each message with its sender, its owner, its state and the decision of the user', () => {
    const d = data()
    d.ledger.messages.push({
      id: 'M-2',
      round: 1,
      type: 'finding',
      from: 'seam',
      to: ['orders-page'],
      file: 'web/orders/page.ts',
      text: 'The page reads a field that the route does not give.',
      state: 'open',
      decision: 'D-2',
    })
    d.ledger.decisions.push({
      id: 'D-2',
      round: 1,
      question: 'Do you approve the fix in the page?',
      effect: 'No caller changes.',
      branches: ['orders-page'],
      state: 'pending',
    })
    const rows = cells(page(d).fill.MESSAGES!)
    expect(rows[0]).toEqual([
      'M-1',
      '1',
      'Finding',
      '#14',
      '#12',
      'server/orders/routes.ts:42 The route ignores the status filter when the page is 2 or more.',
      'Fixed in #12',
      'D-1 Approved Do you approve the fix of the status filter in the route?',
    ])
    expect(rows[1]!.slice(3, 5)).toEqual(['Seam review', '#13'])
    expect(rows[1]!.slice(6)).toEqual(['Open', 'D-2 Pending Do you approve the fix in the page?'])
    const states = page(d)
      .doc('MESSAGES')
      .findAll('span', 'ps-decision')
      .map(s => s.attrs['data-status'])
    expect(states).toEqual(['approved', 'pending'])
  })

  it('shows the loops, the changes and the restore of each round', () => {
    const d = data()
    const rows = cells(page(d).fill.ROUNDS!)
    expect(rows).toEqual([['1', '#12, #13', '#12, #13, #14', '#12 abc1234', 'No']])
    d.ledger.waves[0]!.restored = true
    expect(cells(page(d).fill.ROUNDS!)[0]!.at(-1)).toBe('Restored')
  })

  it('shows the reviewer lab and the author labs of each review', () => {
    const rows = cells(page(data()).fill.REVIEWS!)
    expect(rows).toEqual([
      ['1', '#12', '4', '2', 'abc1234', 'openai/gpt-5.5', 'anthropic'],
      ['1', '#13', '0', '0', 'None', 'Not recorded', 'Not recorded'],
    ])
  })

  it('shows the end state and the push command', () => {
    const { fill } = page(data())
    expect(fill.END).toContain('Stopped')
    expect(fill.END).toContain(
      '<pre><code>git push --atomic origin orders-api orders-page --force-with-lease=orders-page</code></pre>',
    )
    const stable = data({ heads: ledger().waves[0]!.start })
    delete stable.push
    expect(page(stable).fill).toMatchObject({ STATE: 'up', STATUS: 'Stable' })
    expect(page(stable).fill.END).toContain('Nothing to push')
    const limit = data()
    limit.ledger.round = 5
    expect(page(limit).fill).toMatchObject({ STATE: 'warn', STATUS: 'Round limit' })
  })

  it('shows an empty state for a run with no round, no contract entry and no message', () => {
    const l = ledger()
    const empty = { ...l, round: 0, waves: [], contracts: [], messages: [], decisions: [] }
    const pulls = Object.fromEntries(l.branches.map(b => [b.branch, { records: [] }]))
    const { fill } = page(data({ ledger: empty, pulls }))
    expect(fill.CONTRACTS).toContain('The contract map has no entry.')
    expect(fill.MESSAGES).toContain('No loop sent a message.')
    expect(fill.ROUNDS).toContain('No round ran.')
    expect(fill.REVIEWS).toContain('The run has no round record.')
    expect(fill.LEAD).toContain('no round ran')
  })

  it('shows one row for each pull request: the title, the health and the fixed findings, with the facts in a fold', () => {
    const rows = page(data()).doc('STACK').findAll('article')
    expect(rows.map(r => r.attrs.id)).toEqual(['pr-11', 'pr-12', 'pr-13', 'pr-14'])
    const api = rows[1]!
    const kids = api.elements().map(k => k.tag)
    // The fold is directly after the title: the base runtime opens such a row from its title.
    expect(kids.slice(kids.indexOf('h3'), kids.indexOf('h3') + 2)).toEqual(['h3', 'details'])
    expect(api.findAll('p', 'ps-sum')[0]!.text()).toBe('Health 71 → 78 · 2 fixed')
    expect(api.findAll('p', 'ps-sum')[0]!.findAll('span')[0]!.attrs).toMatchObject({
      'data-tip': 'tip-health',
      tabindex: '0',
    })
    expect(api.findAll('details')[0]!.findAll('dl', 'q-facts')).toHaveLength(1)
    expect(rows[3]!.findAll('p', 'ps-sum')).toEqual([])
  })

  it('has one line, then a closed fold, for each table and for the push command', () => {
    const { fill, doc } = page(data())
    const part = (key: string) => ({
      line: doc(key).findAll('p')[0]!.text(),
      fold: doc(key).findAll('details', 'more')[0]!,
    })
    expect(part('CONTRACTS').line).toBe('1 contract entry. Changed in this run: C-1.')
    expect(part('ROUNDS').line).toBe('1 round.')
    expect(part('REVIEWS').line).toBe('2 round records. 4 findings, 2 fixed.')
    for (const key of ['CONTRACTS', 'ROUNDS', 'REVIEWS']) {
      expect('open' in part(key).fold.attrs, key).toBe(false)
      expect(part(key).fold.findAll('table'), key).toHaveLength(1)
    }
    const push = parse(fill.END!).findAll('details', 'more')[0]!
    expect(push.findAll('summary')[0]!.text()).toBe('Show the push command')
    expect(push.findAll('pre')).toHaveLength(1)
    expect(parse(fill.END!).findAll('div', 'callout')[0]!.text()).toContain('Stopped')
  })

  it('keeps the messages open while a message or a decision is open, and closed after that', () => {
    const closed = page(data()).doc('MESSAGES')
    expect(closed.findAll('p')[0]!.text()).toBe('1 message, 0 open. 0 decisions wait for the user.')
    expect('open' in closed.findAll('details', 'more')[0]!.attrs).toBe(false)
    const d = data()
    d.ledger.messages[0]!.state = 'open'
    const open = page(d).doc('MESSAGES')
    expect(open.findAll('p')[0]!.text()).toBe('1 message, 1 open. 0 decisions wait for the user.')
    expect('open' in open.findAll('details', 'more')[0]!.attrs).toBe(true)
    const pending = data()
    pending.ledger.decisions[0]!.state = 'pending'
    expect('open' in page(pending).doc('MESSAGES').findAll('details', 'more')[0]!.attrs).toBe(true)
  })
})
