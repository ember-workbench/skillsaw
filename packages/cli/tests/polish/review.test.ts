import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { diffLines } from '../../src/polish/diff'
import type { RoundRecord } from '../../src/polish/record'
import {
  EMOJI,
  buildPlan,
  passTexts,
  polishMarker,
  type ReviewFacts,
} from '../../src/polish/review'
import { DIFF, HEAD, fullRecord, record } from './helpers'

const rec = (over: Partial<RoundRecord> = {}) => ({ ...(record() as RoundRecord), ...over })
const full = (over: Partial<RoundRecord> = {}) => ({ ...(fullRecord() as RoundRecord), ...over })
const lines = diffLines(DIFF)
const BLOB = `https://github.com/acme/widget/blob/${HEAD}`
const COMMIT = 'https://github.com/acme/widget/commit'
const KB = 'https://claude.ai/artifact/kb-0123456789abcdefghijklmnopqrstuvwxyzABCD'
const R1 = 'https://claude.ai/artifact/r1-0123456789abcdefghijklmnopqrstuvwxyzABCD'
const R2 = 'https://claude.ai/artifact/r2-0123456789abcdefghijklmnopqrstuvwxyzABCD'

/** The facts of round 2 of #7: its base, its date and its place in the knowledge base. */
const FACTS: ReviewFacts = {
  date: '2026-12-02',
  base: { ref: 'main', sha: '118c42c5b' },
  place: {
    crumbs: [
      { label: 'Jobs', href: `${KB}#group-jobs` },
      { label: 'Retry of failed jobs', href: 'https://claude.ai/artifact/prd' },
      { label: 'WI-3', href: 'https://claude.ai/artifact/prd#WI-3' },
      { label: '#7', href: 'https://github.com/acme/widget/pull/7' },
      { label: 'Round 2' },
    ],
    earlier: [{ round: 1, health: [68, 71], url: R1 }],
    kb: { label: 'Knowledge base: WI-3', href: `${KB}#p-prd-retry` },
  },
}

const plan = (r = rec(), facts: ReviewFacts | undefined = FACTS, repo = 'acme/widget') =>
  buildPlan(r, { repo, lines, ...(facts ? { facts } : {}) })
const body = (r = full(), facts?: ReviewFacts) => plan(r, facts ?? FACTS).review.body
const rows = (b: string) => b.split('\n').filter(l => /^\| \d/.test(l))

describe('buildPlan: the review', () => {
  it('is a COMMENT review on the head commit', () => {
    expect(plan().review).toMatchObject({ commit_id: HEAD, event: 'COMMENT' })
  })

  it('has one inline comment for each finding on a line of a hunk, on the new side', () => {
    expect(plan().review.comments.map(({ path, line, side }) => ({ path, line, side }))).toEqual([
      { path: 'src/jobs/retry.ts', line: 42, side: 'RIGHT' },
      { path: 'src/jobs/queue.ts', line: 12, side: 'RIGHT' },
    ])
  })
})

describe('buildPlan: the body has the order and the words of the report (FR-10)', () => {
  const b = body()

  it('has the parts in the order of the report', () => {
    const order = [
      '### 🪚 Polish round 2 of 5 · level medium',
      '<sub>[Jobs]',
      '| Status | Health | Commit | Base | Date | Report |',
      '#### Health',
      '#### Passes',
      '#### Findings of the round',
      '<details><summary>',
      '#### History of the branch',
      '<sub>An AI agent wrote this review',
    ]
    const at = order.map(part => b.indexOf(part))
    expect(
      at.every(i => i >= 0),
      JSON.stringify(at),
    ).toBe(true)
    expect([...at].sort((x, y) => x - y)).toEqual(at)
    expect(b).toMatch(
      /^<!-- skillsaw:polish \{"round":2\} -->\n\n### 🪚 Polish round 2 of 5 · level medium\n/,
    )
    expect(body(full({ rounds: undefined }))).toMatch(
      /^<!-- [^\n]+ -->\n\n### 🪚 Polish round 2 · level/,
    )
  })

  it('has the crumbs of the round in the knowledge base', () => {
    expect(b).toContain(
      `<sub>[Jobs](${KB}#group-jobs) › [Retry of failed jobs](https://claude.ai/artifact/prd) › [WI-3](https://claude.ai/artifact/prd#WI-3) › [#7](https://github.com/acme/widget/pull/7) › Round 2</sub>`,
    )
    expect(body(full(), { date: '2026-12-02' })).not.toContain('<sub>[')
  })

  it('has the header table: status, health, commit, base, date and report', () => {
    expect(b).toContain(
      [
        '| Status | Health | Commit | Base | Date | Report |',
        '|--------|--------|--------|------|------|--------|',
        `| ▲ UP · 74 | 71 → 74 | [\`3f9c2ab\`](${COMMIT}/3f9c2ab) | \`main\` at \`118c42c5b\` | 2026-12-02 | \`docs/quality/2026-12-02-jobs-retry/index.html\` |`,
      ].join('\n'),
    )
    expect(body(full({ report: R2 }))).toContain(`| 2026-12-02 | [Round 2](${R2}) |`)
    const sha = '050e9da61c0f9230e31d7d1f9221cec2b7956c31'
    expect(body(full(), { base: { ref: sha, sha: sha.slice(0, 9) } })).toContain(
      '| `050e9da61` | Not known |',
    )
    const bare = body(rec({ score: undefined, commit: null, findings: [] }), {})
    expect(bare).toContain(
      '| Not measured | Not measured | None: the round changed nothing | Not known | Not known | None |',
    )
  })

  it('says the direction of the health in the words of the report', () => {
    const status = (score: RoundRecord['score']) =>
      body(full({ score }))
        .split('\n')
        .find(l => l.startsWith('**') || l.startsWith('Not measured'))
    expect(status({ before: 71, after: 74 })).toBe(
      '**71 → 74** (▲ UP, +3). The loop stopped after round 2: the next round has nothing to fix.',
    )
    expect(status({ before: 74, after: 70 })).toMatch(/^\*\*74 → 70\*\* \(▼ DOWN, -4\)\./)
    expect(status({ before: 74, after: 74 })).toMatch(/^\*\*74 → 74\*\* \(No change\)\./)
    expect(status({ before: null, after: 80 })).toMatch(/^\*\*80\*\* \(New code\)\./)
    expect(body(full({ score: { before: 80, after: 70 } }))).toContain('| ▼ DOWN · 70 | 80 → 70 |')
  })

  it('says that the loop continues, when the record has no stop line', () => {
    expect(body(full({ stop: undefined }))).toContain(
      '(▲ UP, +3). The loop continues: round 3 of 5.',
    )
    expect(body(full({ stop: undefined, round: 5 }))).not.toContain('The loop continues')
    expect(body(full({ stop: undefined, rounds: undefined }))).not.toContain('The loop continues')
  })

  it('has the fixable line under the health', () => {
    expect(b).toContain('#### Health\n\n**71 → 74**')
    expect(b).toContain(
      'has nothing to fix.\n\n🛠️ 1 Nit is fixable at a higher level: `/skillsaw:polish-once level=high`\n\n#### Passes',
    )
    expect(body(full({ level: 'high' }))).not.toContain('🛠️ 1 Nit')
  })

  it('has one row for each pass: its result and what it checked', () => {
    expect(b).toContain(
      [
        '| Pass | Result | Checked |',
        '|------|--------|---------|',
        '| 🧹 Simplify | No finding | The new helpers and the round 1 fixes. |',
        '| 📏 Code quality | 2 findings: 1 🤝 1 ⏸️ | The code-quality Review role. The measure found one broken limit. |',
        '| 🔍 Code review | 1 finding: 1 ✅ | The retry and the queue, against both REVIEW.md guides. |',
        '| 🛡️ Security review | No finding | The new code adds no request and no secret. |',
      ].join('\n'),
    )
    expect(body(rec())).toContain(
      ['| Pass | Result |', '|------|--------|', '| 🧹 Simplify | No finding |'].join('\n'),
    )
  })

  it('has each finding in one table, severity first, with 💬 on an inline comment', () => {
    expect(b).toContain(
      [
        '| # | Severity | Pass | Location | Finding | State |',
        '|---|----------|------|----------|---------|-------|',
        `| 1 | 🟠 Important | 🔍 Code review | [\`src/jobs/retry.ts:42\`](${BLOB}/src/jobs/retry.ts#L42) 💬 | The retry count does not go back to zero after a success. | ✅ Fixed in [\`3f9c2ab\`](${COMMIT}/3f9c2ab) |`,
        `| 2 | 🟠 Important | 📏 Code quality | [\`src/jobs/queue.ts:12\`](${BLOB}/src/jobs/queue.ts#L12) 💬 | \`CQ-CC\` \`nextJob\` breaks CQ-CC (14). | 🤝 Accepted |`,
        `| 3 | 🟡 Nit | 📏 Code quality | [\`src/jobs/old.ts:3\`](${BLOB}/src/jobs/old.ts#L3) | The docstring style is not the style of the package. | ⏸️ Not fixed: below the level · 🛠️ level high |`,
      ].join('\n'),
    )
    expect(b).toContain(
      '💬 2 findings are inline comments on their lines. The reply to each one has the remediation and the reason.',
    )
  })

  it('gives the remediation of a finding with no inline comment in its row', () => {
    const r = rec()
    r.findings = [{ ...r.findings[1]!, line: 99, remediation: 'A ticket: JOB-12.' }]
    expect(rows(body(r))).toEqual([
      `| 1 | 🟠 Important | 📏 Code quality | [\`src/jobs/queue.ts:99\`](${BLOB}/src/jobs/queue.ts#L99) | \`CQ-CC\` \`nextJob\` breaks CQ-CC (14).<br>Remediation: A ticket: JOB-12. | 🤝 Accepted: each branch is one job state. |`,
    ])
    expect(body(r)).not.toContain('💬')
  })

  it('has 20 rows or fewer, and names the other findings by severity', () => {
    const one = record().findings[2] as RoundRecord['findings'][number]
    const make = (severity: 'Critical' | 'Important' | 'Nit', n: number, from: number) =>
      Array.from({ length: n }, (_, i) => ({ ...one, severity, line: from + i }))
    const r = rec({
      findings: [
        ...make('Critical', 18, 100),
        ...make('Important', 3, 200),
        ...make('Nit', 4, 300),
      ],
    })
    expect(rows(body(r))).toHaveLength(20)
    expect(body(r)).toContain('5 more findings are not in the table: 1 Important and 4 Nit.')
    expect(body({ ...r, report: R2 })).toContain(
      '5 more findings are not in the table: 1 Important and 4 Nit. Each one is in the quality report.',
    )
  })

  it('folds the notes, the guides, the gates and the verify result in one details block', () => {
    expect(b).toContain(
      [
        '<details><summary>Notes (1) · Review guides (2) · Gates (2) · Verify: corrected</summary>',
        '',
        '#### Notes',
        '',
        '- One finding of round 1 is accepted in accepted.json, and this round does not show it again.',
        '',
        '#### Review guides',
        '',
        '`REVIEW.md` · `src/jobs/REVIEW.md`',
        '',
        '#### Gates',
        '',
        '| Command | Result |',
        '|---------|--------|',
        '| `pnpm test` | 212 passed, 0 failed |',
        '| `pnpm typecheck` | passed |',
        '',
        '#### Verify',
        '',
        'a read-only subagent found errors, and the round corrected them. One count was false.',
        '',
        '</details>',
      ].join('\n'),
    )
    const few = body(rec({ gates: [] }))
    expect(few).not.toContain('<details>')
  })

  it('has the history of the branch, with a link to the knowledge base', () => {
    expect(b).toContain(
      `#### History of the branch\n\n[Round 1 · 71 ▲](${R1}) → **Round 2 · 74 ▲** · [Knowledge base: WI-3](${KB}#p-prd-retry)`,
    )
    expect(body(full(), { date: '2026-12-02' })).not.toContain('History of the branch')
  })

  it('ends with the AI line, and links the report', () => {
    expect(b).toMatch(
      /\n\n---\n\n<sub>An AI agent wrote this review with the skillsaw `polish-once` skill\.<\/sub>$/,
    )
    expect(body(full({ report: R2 }))).toMatch(
      new RegExp(
        `<sub>An AI agent wrote this review with the skillsaw \`polish-once\` skill\\. The \\[quality report\\]\\(${R2}\\) also has the metrics by file, the coupling of the modules and the glossary\\.</sub>$`,
      ),
    )
  })

  it('is the same body with or without a published report', () => {
    const local = body(full())
    const published = body(full({ report: R2 }))
    const parts = (s: string) => s.split('\n').filter(l => l.startsWith('#'))
    expect(parts(published)).toEqual(parts(local))
  })

  it('says that the four passes found nothing', () => {
    const none = body(rec({ commit: null, findings: [], score: { before: 74, after: 74 } }))
    expect(none).toContain('#### Findings of the round\n\nThe four passes found nothing.')
    expect(none).not.toContain('| # |')
    expect(none).not.toContain('💬')
  })
})

describe('buildPlan: the body keeps each fact of the long body of today (FR-10)', () => {
  const old = readFileSync(new URL('./fixtures/long-body.md', import.meta.url), 'utf8')
  const now = body(full())
  const missing = (facts: string[]) => facts.filter(f => !now.includes(f))

  it('keeps each SHA', () => {
    const shas = [...new Set(old.match(/\b[0-9a-f]{7,40}\b/g))]
    expect(shas.length).toBeGreaterThan(1)
    expect(missing(shas)).toEqual([])
  })

  it('keeps the score', () => {
    const [, before, after] = /Quality score: (\d+) before, (\d+) after/.exec(old)!
    expect(missing([`${before} → ${after}`])).toEqual([])
  })

  it('keeps the count of each pass and each state, and the count of inline comments', () => {
    const counts = [
      ...old.matchAll(/^- (\S+) ([A-Za-z ]+): (no finding|(\d+) findings? \(([^)]*)\))/gm),
    ]
    expect(counts).toHaveLength(4)
    const facts = counts.map(([, emoji, pass, , n, states]) =>
      n
        ? `| ${emoji} ${pass} | ${n} finding${n === '1' ? '' : 's'}: ${states!.replace(/,/g, '')} |`
        : `| ${emoji} ${pass} | No finding |`,
    )
    const [, inline] = /(\d+) findings? (?:is an inline comment|are inline comments)/.exec(old)!
    expect(missing([...facts, `💬 ${inline} findings are inline comments`])).toEqual([])
  })

  it('keeps each path and each command', () => {
    const code = [...new Set([...old.matchAll(/`([^`]+)`/g)].map(m => `\`${m[1]}\``))]
    expect(code).toContain('`pnpm test`')
    expect(code).toContain('`/skillsaw:polish-once level=high`')
    expect(missing(code)).toEqual([])
  })

  it('keeps each note, guide, gate result and the verify line', () => {
    const r = fullRecord()
    const [, verify] = /^Verify: (.*)$/m.exec(old)!
    const gateLine = old.split('\n').find(l => l.startsWith('Gates:'))!
    const gates = [...gateLine.matchAll(/`([^`]+)` ([^.`]+)\./g)].map(
      ([, c, res]) => `| \`${c}\` | ${res} |`,
    )
    expect(gates).toHaveLength(2)
    expect(
      missing([
        ...r.notes,
        r.stop,
        ...r.guides,
        ...r.passes.map(p => p.checked),
        ...gates,
        verify!,
      ]),
    ).toEqual([])
  })
})

describe('buildPlan: comments and replies use the words of the report (FR-11)', () => {
  const p = plan()

  it('starts a comment with the severity, the metric ID, the pass and the place of the finding', () => {
    expect(p.review.comments.map(c => c.body)).toEqual([
      '🟠 **Important** · 🔍 Code review · finding 1 of 3 · round 2 · level medium\n\nThe retry count does not go back to zero after a success.\n\n**Proof**\n\n```console\n$ pnpm test retry\nexpected 0, got 3\n```',
      '🟠 **Important** · `CQ-CC` · 📏 Code quality · finding 2 of 3 · round 2 · level medium\n\n`nextJob` breaks CQ-CC (14).',
    ])
  })

  it('starts a reply with the state, and gives the remediation under its column name', () => {
    expect(p.replies).toEqual([
      {
        comment: 0,
        path: 'src/jobs/retry.ts',
        line: 42,
        body: `**State** ✅ Fixed in [\`3f9c2ab\`](${COMMIT}/3f9c2ab)\n\n**Remediation** \`finish()\` now sets the count to zero. A new test shows the defect.`,
      },
      {
        comment: 1,
        path: 'src/jobs/queue.ts',
        line: 12,
        body: '**State** 🤝 Accepted: each branch is one job state.',
      },
    ])
  })

  it('numbers a finding in the order of the table', () => {
    const r = rec()
    r.findings = [r.findings[2]!, r.findings[1]!]
    r.findings[0] = { ...r.findings[0]!, file: 'src/jobs/retry.ts', line: 42 }
    expect(plan(r).review.comments.map(c => c.body.split('\n')[0])).toEqual([
      '🟡 **Nit** · 📏 Code quality · finding 2 of 2 · round 2 · level medium',
      '🟠 **Important** · `CQ-CC` · 📏 Code quality · finding 1 of 2 · round 2 · level medium',
    ])
  })
})

describe('buildPlan: the pass of a review guide', () => {
  const pass = 'Guide: components (user)' as const
  const guided = full({
    findings: [...full().findings, { ...full().findings[0]!, pass, severity: 'Nit' }],
    passes: [
      ...full().passes!,
      { pass: 'Guide: skill-text (repo)', checked: 'The two changed skills.' },
    ],
  })
  const b = body(guided)

  it('has one row for each guide pass, after the four passes', () => {
    expect(b).toContain(
      [
        '| 🛡️ Security review | No finding | The new code adds no request and no secret. |',
        '| 📘 Guide: skill-text (repo) | No finding | The two changed skills. |',
        '| 📘 Guide: components (user) | 1 finding: 1 ✅ |  |',
      ].join('\n'),
    )
  })

  it('names the guide and its level in the row and in the comment of its finding', () => {
    expect(rows(b).filter(r => r.includes('| 📘 Guide: components (user) |'))).toHaveLength(1)
    const heads = plan(guided).review.comments.map(c => c.body.split('\n')[0])
    expect(heads.filter(h => h!.includes(' · 📘 Guide: components (user) · '))).toHaveLength(1)
  })

  it('gives the guide passes to the report, and none for a record with no guide', () => {
    expect(passTexts(guided).slice(4)).toEqual([
      'Guide: skill-text (repo): no finding. Checked: The two changed skills.',
      'Guide: components (user): 1 finding (1 ✅).',
    ])
    expect(passTexts(full())).toHaveLength(4)
  })
})

describe('buildPlan: the level', () => {
  const nit = (over: Partial<RoundRecord['findings'][number]> = {}) => ({
    ...(record().findings[2] as RoundRecord['findings'][number]),
    file: 'src/jobs/retry.ts',
    line: 42,
    ...over,
  })
  const reply = (r: RoundRecord) => plan(r).replies[0]!.body

  it('has one emoji map for each pass, severity and state', () => {
    expect(EMOJI.pass['Security review']).toBe('🛡️')
    expect(EMOJI.severity).toEqual({ Critical: '🔴', Important: '🟠', Nit: '🟡' })
    expect(EMOJI.state).toEqual({ fixed: '✅', accepted: '🤝', 'not-fixed': '⏸️' })
    expect(EMOJI.fixable).toBe('🛠️')
  })

  it('shows the level of the round on each comment', () => {
    expect(plan(rec({ level: 'low' })).review.comments.map(c => c.body.split('\n')[0])).toEqual([
      '🟠 **Important** · 🔍 Code review · finding 1 of 3 · round 2 · level low',
      '🟠 **Important** · `CQ-CC` · 📏 Code quality · finding 2 of 3 · round 2 · level low',
    ])
  })

  it('names the level that fixes a not-fixed finding above the round level', () => {
    expect(reply(rec({ findings: [nit()] }))).toBe(
      '**State** ⏸️ Not fixed: below the level. 🛠️ Level high fixes it.',
    )
    const important = nit({ severity: 'Important', reason: 'It needs a migration.' })
    expect(reply(rec({ level: 'low', findings: [important] }))).toBe(
      '**State** ⏸️ Not fixed: It needs a migration. 🛠️ Level medium fixes it.',
    )
    // At level high, or for a Critical, no higher level fixes it.
    expect(reply(rec({ level: 'high', findings: [nit()] }))).toBe(
      '**State** ⏸️ Not fixed: below the level',
    )
    const critical = nit({ severity: 'Critical' })
    expect(reply(rec({ level: 'low', findings: [critical] }))).not.toContain('🛠️')
  })

  it('keeps a remediation of an accepted finding, and drops "None."', () => {
    const accepted = nit({
      state: 'accepted',
      reason: 'the style is old.',
      remediation: 'A ticket.',
    })
    expect(reply(rec({ findings: [accepted] }))).toBe(
      '**State** 🤝 Accepted: the style is old.\n\n**Remediation** A ticket.',
    )
    const fixed = nit({ state: 'fixed', remediation: 'None.', sha: 'abcdef1' })
    expect(reply(rec({ findings: [fixed] }))).toBe(
      `**State** ✅ Fixed in [\`abcdef1\`](${COMMIT}/abcdef1)`,
    )
    for (const r of plan().replies) expect(r.body).not.toContain('None.')
  })

  it('gives the fixable line the lowest level that fixes each finding', () => {
    const findings = [nit(), nit({ severity: 'Important', line: 43 })]
    expect(body(rec({ level: 'low', findings }))).toContain(
      '🛠️ 1 Important and 1 Nit are fixable at a higher level: `/skillsaw:polish-once level=high`',
    )
    expect(body(rec({ level: 'low', findings: [nit({ severity: 'Important' })] }))).toContain(
      '`/skillsaw:polish-once level=medium`',
    )
  })
})

describe('buildPlan: links, commits and cells', () => {
  it('keeps an escaped pipe in a review row and a backslash in a link label', () => {
    const r = rec()
    r.findings = [{ ...r.findings[0]!, finding: String.raw`Use A \| B.` }]
    const facts = {
      ...FACTS,
      place: { ...FACTS.place!, crumbs: [{ label: String.raw`Plan \[north]`, href: KB }] },
    }
    const text = body(r, facts)
    expect(text).toContain(String.raw`| Use A \| B. |`)
    expect(text).toContain(String.raw`[Plan \\\[north\]](${KB})`)
  })

  it('links the file of a finding with no line, and escapes a pipe in a cell', () => {
    const r = rec()
    r.findings = [{ ...r.findings[0]!, line: undefined, finding: 'a | b' }]
    expect(body(r)).toContain(
      `[\`src/jobs/retry.ts\`](${BLOB}/src/jobs/retry.ts) | a \\| b<br>Proof: \`pnpm test retry\`: \`expected 0, got 3\`<br>Remediation:`,
    )
    expect(plan(r).review.comments).toEqual([])
  })

  it('writes plain locations and SHAs when the repo is not known', () => {
    const p = buildPlan(rec(), { lines })
    expect(p.review.body).toContain('| `src/jobs/old.ts:3` |')
    expect(p.replies[0]!.body).toContain('**State** ✅ Fixed in `3f9c2ab`')
    expect(JSON.stringify(p)).not.toContain('https://')
  })

  it('says when the round has no commit, and when a fix is not committed', () => {
    const r = rec({ commit: null })
    delete r.findings[0]!.sha
    r.findings[0]!.line = undefined
    const b = body(r)
    expect(b).toContain('| None: the round changed nothing |')
    expect(b).toContain('| ✅ Fixed in the working tree |')
  })
})

describe('buildPlan: a review that posts as the user', () => {
  it('starts the body after the marker, each comment and each reply with the skillsaw line', () => {
    const p = buildPlan(rec(), { repo: 'acme/widget', lines, byUser: true })
    expect(p.review.body).toMatch(
      /^<!-- skillsaw:polish \{"round":2\} -->\n\n🪚 skillsaw review\n\n/,
    )
    for (const text of [...p.review.comments.map(c => c.body), ...p.replies.map(r => r.body)])
      expect(text).toMatch(/^🪚 skillsaw review\n\n/)
    expect(plan().review.body).not.toContain('skillsaw review\n')
  })
})

describe('buildPlan: the polish marker (FR-5 of the Kiln links PRD)', () => {
  const KEY = 'quality/2026-12-04-feat-x'
  const first = (r: RoundRecord, byUser = false) =>
    buildPlan(r, { repo: 'acme/widget', lines, byUser }).review.body.split('\n')[0]

  it('is the first line of the body, with the round and the page key of the report', () => {
    expect(first(rec({ report: KEY }))).toBe(
      '<!-- skillsaw:polish {"round":2,"report":"quality/2026-12-04-feat-x"} -->',
    )
  })

  it('has the round only for a report URL, a report path or no report', () => {
    for (const report of [R2, 'docs/quality/2026-12-02-jobs-retry/index.html', undefined])
      expect(first(rec({ report })), String(report)).toBe('<!-- skillsaw:polish {"round":2} -->')
  })

  it('comes before the skillsaw line of a review that posts as the user', () => {
    const p = buildPlan(rec({ report: KEY }), { repo: 'acme/widget', lines, byUser: true })
    expect(p.review.body).toMatch(
      /^<!-- skillsaw:polish \{"round":2,"report":"quality\/2026-12-04-feat-x"\} -->\n\n🪚 skillsaw review\n\n### /,
    )
  })

  it('is only in the body: no comment and no reply has it', () => {
    const p = plan(rec({ report: KEY }))
    for (const text of [...p.review.comments.map(c => c.body), ...p.replies.map(r => r.body)])
      expect(text).not.toContain('skillsaw:polish')
  })

  it('puts the reviewer lab and the author labs of the round in the marker', () => {
    const plan = buildPlan(rec({ reviewer: 'openai/gpt-5.5', authors: ['anthropic'] }), { lines })
    expect(plan.review.body).toMatch(
      /^<!-- skillsaw:polish \{"round":2,"reviewer":"openai\/gpt-5.5","authors":\["anthropic"\]\} -->/,
    )
  })

  it('writes each < and > of its JSON as an escape, so the comment cannot close early', () => {
    const line = polishMarker({ round: 3, report: 'quality/a--><b>' })
    expect(line).toBe(
      '<!-- skillsaw:polish {"round":3,"report":"quality/a--\\u003e\\u003cb\\u003e"} -->',
    )
    expect(line.indexOf('-->')).toBe(line.length - 3)
    const json = /^<!-- skillsaw:polish (.*) -->$/.exec(line)![1]!
    expect(JSON.parse(json)).toEqual({ round: 3, report: 'quality/a--><b>' })
  })
})

describe('buildPlan: the link of a report in the quality folder (FR-4 of the Kiln links PRD)', () => {
  const KEY = 'quality/2026-12-04-feat-row-pinning'
  const PATH = 'docs/quality/2026-12-04-feat-row-pinning/index.html'
  const TEAM = 'https://claude.ai/artifact/abc#quality-2026-12-04-feat-row-pinning'

  it('links the team link or the public link of the page in the header table and the AI line', () => {
    const b = body(full({ report: KEY }), { ...FACTS, report: { path: PATH, url: TEAM } })
    expect(b).toContain(`| 2026-12-02 | [Round 2](${TEAM}) |`)
    expect(b).toContain(
      `The [quality report](${TEAM}) also has the metrics by file, the coupling of the modules and the glossary.</sub>`,
    )
  })

  it('gives the path of the page in the repo when there is no link', () => {
    const b = body(full({ report: KEY }), { ...FACTS, report: { path: PATH } })
    expect(b).toContain(`| 2026-12-02 | \`${PATH}\` |`)
    expect(b).not.toContain('[quality report]')
  })

  it('keeps the table of the findings, so the review is full before the bundle has the page', () => {
    const b = body(full({ report: KEY }), { ...FACTS, report: { path: PATH, url: TEAM } })
    expect(rows(b).length).toBe(full().findings.length)
  })

  it('has a line with the link of the report after the header table, and the marker first', () => {
    const b = body(full({ report: KEY }), { ...FACTS, report: { path: PATH, url: TEAM } })
    const parts = b.split('\n\n')
    const table = parts.findIndex(p => p.startsWith('| Status |'))
    expect(parts.slice(table + 1, table + 3)).toEqual([
      `The quality report: ${TEAM}`,
      '#### Health',
    ])
    expect(parts[0]).toBe(
      '<!-- skillsaw:polish {"round":2,"report":"quality/2026-12-04-feat-row-pinning"} -->',
    )
    expect(b.split('The quality report:').length).toBe(2)
  })

  it('gives the path of the page in the line when there is no link', () => {
    const b = body(full({ report: KEY }), { ...FACTS, report: { path: PATH } })
    expect(b.split('\n\n')).toContain(`The quality report: \`${PATH}\``)
  })

  it('has the same line for a published report URL, and the Report cell keeps its link', () => {
    const b = body(full({ report: R2 }), FACTS)
    const parts = b.split('\n\n')
    const table = parts.findIndex(p => p.startsWith('| Status |'))
    expect(parts.slice(table + 1, table + 3)).toEqual([`The quality report: ${R2}`, '#### Health'])
    expect(parts[table]).toContain(`| [Round 2](${R2}) |`)
    expect(parts[0]).toBe('<!-- skillsaw:polish {"round":2} -->')
    expect(b.split('The quality report:').length).toBe(2)
  })

  it('has no line for a report path or no report', () => {
    for (const report of ['docs/quality/2026-12-02-jobs-retry/index.html', undefined])
      expect(body(full({ report })), String(report)).not.toContain('The quality report:')
  })
})
