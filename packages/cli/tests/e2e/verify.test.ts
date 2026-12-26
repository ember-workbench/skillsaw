import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { screenFiles } from '../../src/e2e/screens'
import { readDesign, readRun } from '../../src/e2e/read'
import {
  coverageOf,
  formatVerdict,
  verify,
  type DesignData,
  type RunFacts,
} from '../../src/e2e/verify'
import { io } from '../prd/helpers'

// A payment machine: unpaid -> authorizing -> paid | declined, and retry [hasRetries] back.
const leaf = (id: string) => ({ id, type: 'atomic', children: [] })
const DATA: DesignData = {
  name: 'PaymentMachine',
  graph: {
    root: {
      id: '',
      type: 'compound',
      children: [
        {
          id: 'payment',
          type: 'compound',
          children: ['unpaid', 'authorizing', 'paid', 'declined', 'syncing'].map(s =>
            leaf(`payment.${s}`),
          ),
        },
      ],
    },
    transitions: [
      { source: 'payment.unpaid', target: 'payment.authorizing', event: 'pay', label: 'pay' },
      {
        source: 'payment.authorizing',
        target: 'payment.paid',
        event: 'approved',
        label: 'approved',
      },
      {
        source: 'payment.authorizing',
        target: 'payment.declined',
        event: 'declined',
        label: 'declined',
      },
      {
        source: 'payment.declined',
        target: 'payment.authorizing',
        event: 'retry',
        guard: 'hasRetries',
        label: 'retry [hasRetries]',
      },
      { source: 'payment.paid', target: 'payment.syncing', event: 'sync', label: 'sync' },
    ],
  },
  leaves: [
    'payment.unpaid',
    'payment.authorizing',
    'payment.paid',
    'payment.declined',
    'payment.syncing',
  ],
  screens: {
    'payment.unpaid': 'screens/pay.html#unpaid',
    'payment.authorizing': 'screens/pay.html#authorizing',
    'payment.paid': 'screens/pay.html#paid',
    'payment.declined': 'screens/pay.html#declined',
    'payment.syncing': { ui: false, why: 'The server holds this state.' },
  },
}

const step = (event: string, from: string, to: string) => ({
  event,
  from: [from],
  taken: to === from ? [] : [{ source: from, target: to }],
})

/** A run that reaches each state, takes each transition and runs both branches of the guard. */
function fullRun(): RunFacts {
  const p = (s: string) => `payment.${s}`
  return {
    tests: [{ title: 'pay', status: 'pass' }],
    matches: ['unpaid', 'authorizing', 'paid', 'declined'].map(s => ({
      ref: `http://localhost:5173/designs/pay/screens/pay.html#${s}`,
      pass: true,
      threshold: 0.01,
      ratio: 0.002,
    })),
    traces: [
      {
        machine: 'PaymentMachine',
        states: [
          [p('unpaid')],
          [p('authorizing')],
          [p('declined')],
          [p('authorizing')],
          [p('paid')],
          [p('syncing')],
        ],
        events: [
          step('pay', p('unpaid'), p('authorizing')),
          step('declined', p('authorizing'), p('declined')),
          step('retry', p('declined'), p('authorizing')),
          step('approved', p('authorizing'), p('paid')),
          step('sync', p('paid'), p('syncing')),
        ],
      },
      {
        machine: 'PaymentMachine',
        states: [[p('declined')]],
        events: [step('retry', p('declined'), p('declined'))],
      },
    ],
  }
}

describe('verify', () => {
  it('is ready when each state, transition and guard branch is proved', () => {
    const v = verify(fullRun(), [{ path: 'designs/pay', data: DATA }])
    expect(v.gaps).toEqual([])
    expect(v.designs[0]!.rows.map(r => r.result)).toEqual([
      'pass',
      'pass',
      'pass',
      'pass',
      'reached',
    ])
    expect(v.designs[0]!.guards).toMatchObject({ covered: 2, total: 2 })
  })

  it('names the guard branch, the transition and the state that no test ran', () => {
    const run = fullRun()
    run.traces = [run.traces[0]!]
    run.traces[0]!.states.pop()
    run.traces[0]!.events.pop()
    const cov = coverageOf(DATA, run.traces)
    expect(cov.guards.missing).toEqual([
      'payment.declined -> payment.authorizing: retry [hasRetries] (blocked)',
    ])
    expect(cov.transitions.missing).toEqual(['payment.paid -> payment.syncing: sync'])
    expect(cov.states.missing).toEqual(['payment.syncing'])
    const v = verify(run, [{ path: 'designs/pay', data: DATA }])
    expect(v.gaps).toHaveLength(3)
    expect(v.designs[0]!.rows.at(-1)!.result).toBe('not-reached')
  })

  it('fails a screen that differs, and a test that loosens the threshold', () => {
    const run = fullRun()
    run.matches[1] = {
      ...run.matches[1]!,
      pass: false,
      ratio: 0.031,
      message: 'region "retry" moved 14 px left\nmore',
    }
    run.matches[2] = { ...run.matches[2]!, threshold: 0.05 }
    const rows = verify(run, [{ path: 'designs/pay', data: DATA }]).designs[0]!.rows
    expect(rows[1]).toMatchObject({
      result: 'fail',
      ratio: 0.031,
      note: 'region "retry" moved 14 px left',
    })
    expect(rows[2]).toMatchObject({ result: 'fail', note: 'the test allowed 5%, the limit is 1%' })
  })

  it('wants a comparison for a screen that a test reached', () => {
    const run = fullRun()
    run.matches = run.matches.filter(m => !m.ref.endsWith('#paid'))
    const v = verify(run, [{ path: 'designs/pay', data: DATA }])
    expect(v.designs[0]!.rows[2]!.result).toBe('not-compared')
    expect(v.gaps).toEqual(['PaymentMachine: screens no test compared: payment.paid'])
  })

  it('proves backend work with tests only, and refuses a run with no tests', () => {
    expect(
      verify({ tests: [{ title: 'api', status: 'pass' }], matches: [], traces: [] }, []).gaps,
    ).toEqual([])
    expect(verify({ tests: [], matches: [], traces: [] }, []).gaps).toEqual([
      'the report has no tests',
    ])
    expect(
      verify(
        { tests: [{ title: 'api', status: 'fail', message: 'boom' }], matches: [], traces: [] },
        [],
      ).gaps,
    ).toEqual(['1 test(s) failed'])
  })
})

describe('the text and the gaps of a verdict', () => {
  it('gives one line for each result, and one gap for each kind of problem', () => {
    const run = fullRun()
    run.tests = [
      { title: 'pay', status: 'pass' },
      { title: 'later', status: 'skip' },
      { title: 'boom', status: 'fail', message: 'first line\nsecond line' },
      { title: 'quiet', status: 'fail' },
    ]
    const p = (s: string) => `payment.${s}`
    // The test reaches three states. It compares one of them, and the comparison has no message.
    run.traces = [
      {
        machine: 'PaymentMachine',
        states: [[p('unpaid')], [p('authorizing')], [p('syncing')]],
        events: [step('pay', p('unpaid'), p('authorizing'))],
      },
      { machine: 'OtherMachine', states: [[p('paid')]], events: [] },
    ]
    run.matches = [
      { ref: 'screens/pay.html#unpaid', pass: false, ratio: 0.5 },
      { ref: 'x/screens/pay.html#gone', pass: false, ratio: 1 },
      { ref: 'x/other', pass: false, ratio: 1, message: 'not there\nmore' },
      { ref: 'x/wide', pass: true, ratio: 0, threshold: 0.2 },
      { ref: 'x/good', pass: true, ratio: 0 },
    ]
    const screens = { ...DATA.screens }
    delete screens['payment.declined']
    const v = verify(run, [{ path: 'designs/pay', data: { ...DATA, screens } }])
    expect(formatVerdict(v)).toEqual([
      'Threshold  1% per region',
      'Tests      1 passed, 2 failed, 1 skipped',
      '  ✗ boom: first line',
      '  ✗ quiet',
      '',
      'Design     designs/pay (PaymentMachine)',
      '✗ payment.unpaid       design 50%',
      '! payment.authorizing  no test compared this screen with its design',
      '! payment.paid         no test reached this state',
      '✗ payment.declined     the design gives this state no screen',
      '· payment.syncing      no UI: The server holds this state.',
      'States 4/6  Transitions 1/5  Guards 0/2',
      '',
      'Not ready:',
      '  2 test(s) failed',
      '  design x/screens/pay.html#gone: does not match',
      '  design x/other: not there',
      '  design x/wide: the test allowed 20%, the limit is 1%',
      '  PaymentMachine: screens that fail: payment.unpaid, payment.declined',
      '  PaymentMachine: screens no test compared: payment.authorizing',
      '  PaymentMachine: states no test reached: payment.paid, payment.declined',
      '  PaymentMachine: transitions no test took: payment.authorizing -> payment.paid: approved; payment.authorizing -> payment.declined: declined; payment.declined -> payment.authorizing: retry [hasRetries]; payment.paid -> payment.syncing: sync',
      '  PaymentMachine: guard branches no test ran: payment.declined -> payment.authorizing: retry [hasRetries] (allowed); payment.declined -> payment.authorizing: retry [hasRetries] (blocked)',
    ])
  })

  it('counts an eventless transition, a transition with no target and an event of a parent state', () => {
    const data: DesignData = {
      ...DATA,
      graph: {
        root: DATA.graph.root,
        transitions: [
          {
            source: 'payment.paid',
            target: 'payment.syncing',
            event: 'always',
            label: 'always',
          },
          { source: 'payment', event: 'note', guard: 'canNote', label: 'note [canNote]' },
          { source: '', target: 'payment.unpaid', event: 'reset', label: 'reset' },
        ],
      },
    }
    const cov = coverageOf(data, [
      {
        machine: 'PaymentMachine',
        states: [],
        events: [
          {
            event: 'approved',
            from: ['payment.authorizing'],
            taken: [
              { source: 'payment.authorizing', target: 'payment.paid' },
              { source: 'payment.paid', target: 'payment.syncing' },
            ],
          },
          {
            event: 'note',
            from: ['payment.unpaid'],
            taken: [{ source: 'payment', target: 'payment' }],
          },
          { event: 'note', from: ['payments.x'], taken: [] },
        ],
      },
    ])
    expect(cov.transitions.missing).toEqual(['(root) -> payment.unpaid: reset'])
    expect(cov.guards.missing).toEqual(['payment -> payment: note [canNote] (blocked)'])
  })
})

describe('coverageOf', () => {
  it('counts a guard as blocked when the event takes a different transition of the state', () => {
    const p = (s: string) => `payment.${s}`
    const trace = {
      machine: 'PaymentMachine',
      states: [],
      events: [step('retry', p('declined'), p('unpaid'))],
    }
    expect(coverageOf(DATA, [trace]).guards.missing).toEqual([
      'payment.declined -> payment.authorizing: retry [hasRetries] (allowed)',
    ])
  })
})

describe('the files of a run', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'skillsaw-e2e-'))
  const report = (root: string, attachments: unknown[], error?: string) => {
    const file = join(root, 'report.json')
    const result = {
      status: error ? 'failed' : 'passed',
      attachments,
      ...(error ? { error: { message: error } } : {}),
    }
    const spec = { title: 'pay', file: 'pay.spec.ts', tests: [{ results: [result] }] }
    writeFileSync(file, JSON.stringify({ suites: [{ specs: [spec] }] }))
    return file
  }

  it('reads an attachment from its file, and leaves out one that is missing or not JSON', () => {
    const root = dir()
    const match = { ref: 'a', pass: true, ratio: 0 }
    writeFileSync(join(root, 'match.json'), JSON.stringify(match))
    writeFileSync(join(root, 'bad.json'), 'no json')
    const facts = readRun(
      report(
        root,
        [
          { name: 'design-match: a', path: 'match.json' },
          { name: 'design-match: b', path: 'bad.json' },
          { name: 'design-match: c', path: 'gone.json' },
          { name: 'design-match: d' },
          { name: 'screenshot', path: 'match.json' },
        ],
        'boom',
      ),
    )
    expect(facts).toEqual({
      tests: [{ title: 'pay', status: 'fail', message: 'boom' }],
      matches: [match],
      traces: [],
    })
  })

  it('refuses a file that is not a report', () => {
    const root = dir()
    const file = join(root, 'x.json')
    expect(() => readRun(file)).toThrow('does not exist: run the tests first')
    for (const text of ['no json', '[]', '{}', 'null']) {
      writeFileSync(file, text)
      expect(() => readRun(file)).toThrow('is not a Playwright JSON report')
    }
  })

  it('refuses a page that is not a design page, or that has no screens', () => {
    const root = dir()
    const file = join(root, 'machine.html')
    const page = (json: string) =>
      writeFileSync(file, `<script type="application/json" id="sd-data">${json}</script>`)
    expect(() => readDesign(root)).toThrow('has no design page')
    writeFileSync(file, '<p>x</p>')
    expect(() => readDesign(file)).toThrow('is not a Switchyard design page')
    for (const json of ['{}', '{"leaves":[]}', '{"leaves":[],"screens":{}}']) {
      page(json)
      expect(() => readDesign(root)).toThrow('gives no screens')
    }
    page('{"leaves":["a"],"screens":{"a":"b"}}')
    expect(readDesign(root)).toEqual({ leaves: ['a'], screens: { a: 'b' } })
  })
})

describe('a change to a screen', () => {
  const api: RunFacts = { tests: [{ title: 'api', status: 'pass' }], matches: [], traces: [] }

  it('is a gap when no design and no comparison proves it', () => {
    expect(verify(api, [], 0.01, ['src/Pay.tsx', 'src/pay.css']).gaps).toEqual([
      'no test compared a changed screen with a design: src/Pay.tsx, src/pay.css',
    ])
  })

  it('names three files, and the count of the others', () => {
    expect(verify(api, [], 0.01, ['a.tsx', 'b.tsx', 'c.tsx', 'd.tsx', 'e.tsx']).gaps[0]).toMatch(
      /: a\.tsx, b\.tsx, c\.tsx and 2 more$/,
    )
  })

  it('is proved by a design page, or by one comparison with a design screen', () => {
    const run = fullRun()
    expect(verify(run, [{ path: 'designs/pay', data: DATA }], 0.01, ['src/Pay.tsx']).gaps).toEqual(
      [],
    )
    expect(verify(run, [], 0.01, ['src/Pay.tsx']).gaps).toEqual([])
  })

  it('is a gap when the design of the run is a machine with no screens', () => {
    const screens = Object.fromEntries(
      DATA.leaves.map(l => [l, { ui: false as const, why: 'The server holds this state.' }]),
    )
    const run = { ...fullRun(), matches: [] }
    const server = [{ path: 'designs/sync', data: { ...DATA, screens } }]
    expect(verify(run, server, 0.01).gaps).toEqual([])
    expect(verify(run, server, 0.01, ['src/Pay.tsx']).gaps).toEqual([
      'no test compared a changed screen with a design: src/Pay.tsx',
    ])
  })

  it('knows the files of a screen, and leaves out the tests and the stories', () => {
    const files = [
      'app/models/pay.rb',
      'app/views/pay/show.html.erb',
      'e2e/pay.spec.tsx',
      'shop/templates/pay.html',
      'docs/prd/x/index.html',
      'src/Pay.stories.tsx',
      'src/Pay.test.tsx',
      'src/Pay.tsx',
      'src/pay.ts',
    ]
    expect(screenFiles(files)).toEqual([
      'app/views/pay/show.html.erb',
      'shop/templates/pay.html',
      'src/Pay.tsx',
    ])
    expect(screenFiles(files, ['src/*.ts'])).toEqual(['src/pay.ts'])
  })
})

/** A repo with a design page and a Playwright JSON report of `run`. */
function repo(run: RunFacts, config: Record<string, unknown> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-e2e-'))
  mkdirSync(join(root, 'designs/pay'), { recursive: true })
  mkdirSync(join(root, '.skillsaw'))
  writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify(config))
  writeFileSync(
    join(root, 'designs/pay/machine.html'),
    `<!doctype html><body><script type="application/json" id="sd-data">${JSON.stringify(DATA)}</script></body>`,
  )
  const b64 = (v: unknown) => Buffer.from(JSON.stringify(v)).toString('base64')
  const attachments = [
    ...run.matches.map(m => ({
      name: `design-match: ${m.ref}`,
      contentType: 'application/json',
      body: b64(m),
    })),
    { name: 'switchyard-trace', contentType: 'application/json', body: b64(run.traces) },
  ]
  const report = {
    suites: [
      {
        specs: run.tests.map(t => ({
          title: t.title,
          file: 'e2e/pay.spec.ts',
          tests: [
            {
              results: [
                { status: t.status === 'pass' ? 'passed' : 'failed', duration: 5, attachments },
              ],
            },
          ],
        })),
      },
    ],
  }
  writeFileSync(join(root, 'report.json'), JSON.stringify(report))
  return root
}

describe('skillsaw e2e verify', () => {
  it('prints each state and exits 0 when the feature is proved', async () => {
    const root = repo(fullRun())
    const out = io(root)
    expect(
      await main(['e2e', 'verify', '--report', 'report.json', '--design', 'designs/pay'], out),
    ).toBe(0)
    expect(out.lines.join('\n')).toContain('✓ payment.unpaid       design 0.2%')
    expect(out.lines.join('\n')).toContain(
      '· payment.syncing      no UI: The server holds this state.',
    )
    expect(out.lines.join('\n')).toContain('States 6/6  Transitions 5/5  Guards 2/2')
    expect(out.lines.at(-1)).toBe('Ready: each state is proved.')
  })

  it('reads the report, the designs and the threshold from the config, and exits 1 on a gap', async () => {
    const run = fullRun()
    run.matches[0] = { ...run.matches[0]!, ratio: 0.008 }
    const root = repo(run, {
      tests: { report: 'report.json', visual: { designs: ['designs/pay'], threshold: 0.005 } },
    })
    const out = io(root)
    expect(await main(['e2e', 'verify'], out)).toBe(1)
    expect(out.lines.join('\n')).toContain('Threshold  0.5% per region')
    expect(out.lines.join('\n')).toContain('Not ready:')
  })

  it('writes the verdict as JSON', async () => {
    const root = repo(fullRun())
    const out = io(root)
    await main(
      ['e2e', 'verify', '--report', 'report.json', '--design', 'designs/pay', '--json'],
      out,
    )
    expect(JSON.parse(out.lines.join('\n'))).toMatchObject({ gaps: [], tests: { passed: 1 } })
  })

  it('tells what to do when a file is missing', async () => {
    const root = repo(fullRun())
    const out = io(root)
    expect(await main(['e2e', 'verify'], out)).toBe(2)
    expect(out.errors.join('\n')).toContain('--report')
    expect(
      await main(['e2e', 'verify', '--report', 'report.json', '--design', 'nothing'], io(root)),
    ).toBe(2)
  })

  describe('with a screen that the branch changes', () => {
    const api: RunFacts = { tests: [{ title: 'api', status: 'pass' }], matches: [], traces: [] }
    const git = (root: string, ...args: string[]) =>
      execFileSync('git', ['-C', root, '-c', 'user.name=Ann', '-c', 'user.email=a@b.co', ...args])

    /** A repo on a branch that adds `file`, with a report that has no design. */
    function changed(file: string, config: Record<string, unknown> = {}): string {
      const root = repo(api, { tests: { report: 'report.json' }, ...config })
      git(root, 'init', '-q', '-b', 'main')
      git(root, 'add', '-A')
      git(root, 'commit', '-qm', 'start')
      git(root, 'checkout', '-qb', 'feat/pay')
      mkdirSync(join(root, 'src'))
      writeFileSync(join(root, file), 'export {}\n')
      return root
    }

    it('exits 1 with no design, and 0 for backend work', async () => {
      const out = io(changed('src/Pay.tsx'))
      expect(await main(['e2e', 'verify'], out)).toBe(1)
      expect(out.lines.join('\n')).toContain(
        'no test compared a changed screen with a design: src/Pay.tsx',
      )
      expect(await main(['e2e', 'verify'], io(changed('src/pay.ts')))).toBe(0)
    })

    it('wants no design for a screen that the branch removes', async () => {
      const root = changed('src/Pay.tsx')
      git(root, 'add', '-A')
      git(root, 'commit', '-qm', 'screen')
      git(root, 'checkout', '-qb', 'feat/remove')
      rmSync(join(root, 'src/Pay.tsx'))
      expect(await main(['e2e', 'verify', '--base', 'feat/pay'], io(root))).toBe(0)
    })

    it('reads the screen files from tests.visual.ui', async () => {
      const config = { tests: { report: 'report.json', visual: { ui: ['src/*.ts'] } } }
      expect(await main(['e2e', 'verify'], io(changed('src/pay.ts', config)))).toBe(1)
    })

    it('accepts --no-design with a reason, and prints the reason', async () => {
      const root = changed('src/Pay.tsx')
      const out = io(root)
      expect(await main(['e2e', 'verify', '--no-design', 'Copy only'], out)).toBe(0)
      expect(out.lines.join('\n')).toContain('Screens    1 changed, no design: Copy only')
      expect(await main(['e2e', 'verify', '--no-design'], io(root))).toBe(2)
    })

    it('compares with --base, so a layer of a stack has only its own screens', async () => {
      const root = changed('src/Pay.tsx')
      git(root, 'add', '-A')
      git(root, 'commit', '-qm', 'screen')
      git(root, 'checkout', '-qb', 'feat/pay-api')
      writeFileSync(join(root, 'src/api.ts'), 'export {}\n')
      expect(await main(['e2e', 'verify', '--base', 'feat/pay'], io(root))).toBe(0)
      expect(await main(['e2e', 'verify'], io(root))).toBe(1)
    })

    it('says that it did not look when git has no base, and refuses a bad --base', async () => {
      const root = repo(api, { tests: { report: 'report.json' } })
      const out = io(root)
      expect(await main(['e2e', 'verify'], out)).toBe(0)
      expect(out.lines.join('\n')).toContain('Screens    not checked:')
      expect(await main(['e2e', 'verify', '--base', 'nothing'], io(root))).toBe(2)
    })
  })
})
