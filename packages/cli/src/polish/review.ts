// The GitHub review of one polish round: a body in the order and the words of the quality report,
// one inline comment for each finding on a line of the diff (the call), and one reply to it (the
// response). No I/O here.
import { escapeTablePipes } from '../markdown/core'
import { roundWords, type ReviewPlace } from '../tree/ladders'
import { proofCell, proofText } from './proof'
import {
  LEVELS,
  PASSES,
  SEVERITIES,
  STATES,
  isGuidePass,
  reportKey,
  type Pass,
  type RoundFinding,
  type RoundRecord,
  type StepTime,
} from './record'

export interface ReviewComment {
  path: string
  line: number
  side: 'RIGHT'
  body: string
}

export interface Plan {
  review: { commit_id: string; event: 'COMMENT'; body: string; comments: ReviewComment[] }
  /** One reply for each inline comment. `comment` is its index in `review.comments`. */
  replies: { comment: number; path: string; line: number; body: string }[]
}

export interface PlanContext {
  /** `owner/name` on github.com. Absent: no links. */
  repo?: string
  /** The lines of the new side of each hunk of the pull request (`diffLines`). */
  lines: Map<string, Set<number>>
  /** The indexes of findings that GitHub refused inline: they go in the body only. */
  bodyOnly?: Set<number>
  /** True: the review posts as the user, so each text starts with the skillsaw line. */
  byUser?: boolean
  /** The facts of the round that the record does not have. Absent: "Not known". */
  facts?: ReviewFacts
}

/** The facts of the round from git, the quality history and tree.json. */
export interface ReviewFacts {
  /** The date of the round. */
  date?: string
  /** The base branch, and the SHA where the branch leaves it. */
  base?: { ref: string; sha?: string }
  /** The place of the round in the knowledge base, when tree.json has a ladder for the branch. */
  place?: ReviewPlace
  /**
   * The report page of a page key in `report`: its path in the repo, and its link, the team link
   * of the bundle, else the public link. With no link, the review gives the path.
   */
  report?: { path: string; url?: string }
}

/** The emoji of each pass, severity and state. The review uses no other emoji. */
export const EMOJI = {
  pass: { Simplify: '🧹', 'Code quality': '📏', 'Code review': '🔍', 'Security review': '🛡️' },
  guide: '📘',
  severity: { Critical: '🔴', Important: '🟠', Nit: '🟡' },
  state: { fixed: '✅', accepted: '🤝', 'not-fixed': '⏸️' },
  fixable: '🛠️',
  saw: '🪚',
} as const

const STATE_NAMES = { fixed: 'Fixed', accepted: 'Accepted', 'not-fixed': 'Not fixed' } as const
const BY_USER = `${EMOJI.saw} skillsaw review\n\n`
/** The level that fixes each severity: `low` fixes Critical, `medium` also Important, `high` also Nit. */
const FIXED_AT = { Critical: 'low', Important: 'medium', Nit: 'high' } as const

/** The level that fixes a not-fixed finding when it is above the level of the round, else undefined. */
function higherLevel(f: RoundFinding, level: string): string | undefined {
  const at = FIXED_AT[f.severity]
  return f.state === 'not-fixed' && LEVELS.indexOf(at) > LEVELS.indexOf(level as never)
    ? at
    : undefined
}

/** The remediation, or '' for "None." of an old record. */
const remedy = (f: RoundFinding) => (f.remediation.trim() === 'None.' ? '' : f.remediation)

const MAX_ROWS = 20
const AI_LINE = 'An AI agent wrote this review with the skillsaw `polish-once` skill.'

const cell = (s: string) => escapeTablePipes(s.replace(/\r?\n/g, ' '))
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
/** A markdown link, or the label alone with no URL. */
const mdLink = (label: string, href?: string) =>
  href ? `[${label.replace(/[\\[\]]/g, '\\$&')}](${href})` : label
/** A markdown table: the head row, the rule and one row for each line of cells. */
const mdTable = (head: string[], body: string[][]) =>
  [
    `| ${head.join(' | ')} |`,
    `|${head.map(h => '-'.repeat(h.length + 2)).join('|')}|`,
    ...body.map(r => `| ${r.join(' | ')} |`),
  ].join('\n')

type Links = ReturnType<typeof links>

function links(repo: string | undefined, head: string) {
  const base = repo && `https://github.com/${repo}`
  return {
    sha: (sha: string) => (base ? `[\`${sha}\`](${base}/commit/${sha})` : `\`${sha}\``),
    location(f: RoundFinding) {
      const label = `\`${f.file}${f.line ? `:${f.line}` : ''}\``
      if (!base) return label
      const path = f.file.split('/').map(encodeURIComponent).join('/')
      return `[${label}](${base}/blob/${head}/${path}${f.line ? `#L${f.line}` : ''})`
    },
  }
}

/** The state with its emoji, and where it was fixed: "✅ Fixed in <sha>", "🤝 Accepted". */
function stateLabel(f: RoundFinding, commit: string | null, sha: (s: string) => string): string {
  const label = `${EMOJI.state[f.state]} ${STATE_NAMES[f.state]}`
  if (f.state !== 'fixed') return label
  const fix = f.sha ?? commit
  return fix ? `${label} in ${sha(fix)}` : `${label} in the working tree`
}

/** The state with its reason: "Fixed in <sha>", "Accepted: <reason>" or "Not fixed: <reason>". */
function state(f: RoundFinding, commit: string | null, sha: (s: string) => string): string {
  const label = stateLabel(f, commit, sha)
  return f.state === 'fixed' ? label : `${label}: ${f.reason}`
}

/** The text with a full stop at its end. */
const stop = (s: string) => (/[.!?:]$/.test(s.trim()) ? s.trim() : `${s.trim()}.`)

/**
 * The reply to the comment of a finding, with the column names of the report: the state with its
 * reason, the level that fixes it, then the remediation of a fixed or an accepted finding.
 */
function reply(f: RoundFinding, r: RoundRecord, sha: (s: string) => string): string {
  const level = higherLevel(f, r.level)
  const head = `**State** ${state(f, r.commit, sha)}`
  const first = level ? `${stop(head)} ${EMOJI.fixable} Level ${level} fixes it.` : head
  const fix = f.state === 'not-fixed' ? '' : remedy(f)
  return [first, fix && `**Remediation** ${fix}`].filter(Boolean).join('\n\n')
}

/** The findings by severity, with the fixed ones first in each severity. */
export function sortFindings(findings: RoundFinding[]): { f: RoundFinding; i: number }[] {
  const rank = (f: RoundFinding) =>
    SEVERITIES.indexOf(f.severity) * 2 + (f.state === 'fixed' ? 0 : 1)
  return findings.map((f, i) => ({ f, i })).sort((a, b) => rank(a.f) - rank(b.f) || a.i - b.i)
}

/** The state of a finding as text: "Fixed in <sha>", "Accepted: <reason>" or "Not fixed: <reason>". */
export const stateText = (f: RoundFinding, commit: string | null) =>
  state(f, commit, s => s).replace(/^\S+ /, '')

/** The direction of the score, as the report says it. */
function direction(score: RoundRecord['score']) {
  const { before, after } = score ?? { before: null, after: null }
  if (after === null) return undefined
  if (before === null) return { status: `New code · ${after}`, words: 'New code' }
  const d = after - before
  if (d > 0) return { status: `▲ UP · ${after}`, words: `▲ UP, +${d}` }
  if (d < 0) return { status: `▼ DOWN · ${after}`, words: `▼ DOWN, ${d}` }
  return { status: `No change · ${after}`, words: 'No change' }
}

/** The https link of the report: the URL of `report`, else the link of its page key. */
function reportHref(r: RoundRecord, facts: ReviewFacts): string | undefined {
  if (r.report && /^https:\/\//.test(r.report)) return r.report
  return reportKey(r) ? facts.report?.url : undefined
}

/** The base: its short SHA, or its name and the SHA where the branch leaves it. */
function baseCell(b: ReviewFacts['base']): string {
  if (!b) return 'Not known'
  // A base that is a SHA shows once, short, as the report shows a SHA.
  if (/^[0-9a-f]{7,40}$/.test(b.ref)) return `\`${b.sha ?? b.ref.slice(0, 9)}\``
  return `\`${b.ref}\`${b.sha ? ` at \`${b.sha}\`` : ''}`
}

/** The report: its link, else its path, else "None". */
function reportCell(r: RoundRecord, facts: ReviewFacts): string {
  const href = reportHref(r, facts)
  if (href) return mdLink(`Round ${r.round}`, href)
  const path = (reportKey(r) && facts.report?.path) || r.report
  return path ? `\`${path}\`` : 'None'
}

/** "71 → 74", "74" for new code, or undefined when the round has no measure. */
function scoreText({ before, after }: NonNullable<RoundRecord['score']>): string | undefined {
  if (after === null) return undefined
  return before === null ? `${after}` : `${before} → ${after}`
}

const scoreOf = (r: RoundRecord) => r.score ?? { before: null, after: null }

/** The header table: the status, the health, the commit, the base, the date and the report. */
function headerTable(r: RoundRecord, l: Links, facts: ReviewFacts): string {
  return mdTable(
    ['Status', 'Health', 'Commit', 'Base', 'Date', 'Report'],
    [
      [
        direction(r.score)?.status ?? 'Not measured',
        scoreText(scoreOf(r)) ?? 'Not measured',
        r.commit ? l.sha(r.commit) : 'None: the round changed nothing',
        baseCell(facts.base),
        facts.date ?? 'Not known',
        reportCell(r, facts),
      ],
    ],
  )
}

/**
 * The line of the report after the header table: "The quality report:" and its link (FR-4 of the
 * Kiln links PRD). The link is the published URL, or the link of a report page in the quality
 * folder, else the path of that page. Nothing for a plain path or no report.
 */
function reportLine(r: RoundRecord, facts: ReviewFacts): string[] {
  const href = reportHref(r, facts)
  if (href) return [`The quality report: ${href}`]
  return reportKey(r) ? [`The quality report: \`${facts.report?.path ?? r.report}\``] : []
}

/** "1 Important and 2 Nit". */
const bySeverity = (findings: RoundFinding[]): string =>
  SEVERITIES.map(s => [s, findings.filter(f => f.severity === s).length] as const)
    .filter(([, n]) => n)
    .map(([s, n]) => `${n} ${s}`)
    .join(' and ')

/** The not-fixed findings that a higher level fixes, as one line with the command, or nothing. */
function fixableLine(r: RoundRecord): string[] {
  const found = r.findings.filter(f => higherLevel(f, r.level))
  if (!found.length) return []
  const level = LEVELS[Math.max(...found.map(f => LEVELS.indexOf(FIXED_AT[f.severity])))]
  return [
    `${EMOJI.fixable} ${bySeverity(found)} ${found.length === 1 ? 'is' : 'are'} fixable at a higher level: \`/skillsaw:polish-once level=${level}\``,
  ]
}

/** The Health section: the score and its direction, the loop, and the fixable line. */
function healthSection(r: RoundRecord): string[] {
  const score = scoreText(scoreOf(r))
  const words = direction(r.score)?.words
  const measured = score === undefined ? 'Not measured.' : `**${score}** (${words}).`
  return ['#### Health', [measured, loopText(r)].filter(Boolean).join(' '), ...fixableLine(r)]
}

/** The stop line of the loop, or the next round, or ''. */
function loopText(r: RoundRecord): string {
  if (r.stop) return r.stop
  const more = r.rounds !== undefined && r.round < r.rounds
  return more ? `The loop continues: round ${r.round + 1} of ${r.rounds}.` : ''
}

/** A pass with its emoji. Each review guide has the same one. */
const passLabel = (p: Pass) => `${isGuidePass(p) ? EMOJI.guide : EMOJI.pass[p]} ${p}`

/** The four passes, then the pass of each review guide of the record, in the order of the record. */
function passesOf(r: RoundRecord): Pass[] {
  const named = [...(r.passes ?? []), ...r.findings].map(x => x.pass).filter(isGuidePass)
  return [...PASSES, ...new Set(named)]
}

/** The result of each pass: "No finding", or "2 findings: 1 🤝 1 ⏸️". */
function passResult(r: RoundRecord, p: Pass): string {
  const found = r.findings.filter(f => f.pass === p)
  if (!found.length) return 'No finding'
  const states = STATES.map(s => [s, found.filter(f => f.state === s).length] as const)
    .filter(([, n]) => n)
    .map(([s, n]) => `${n} ${EMOJI.state[s]}`)
  return `${plural(found.length, 'finding')}: ${states.join(' ')}`
}

/** The Passes section: one row for each pass, with what it checked when the record has it. */
function passSection(r: RoundRecord): string[] {
  const checked = (p: string) => cell(r.passes?.find(c => c.pass === p)?.checked ?? '')
  const head = r.passes ? ['Pass', 'Result', 'Checked'] : ['Pass', 'Result']
  const rows = passesOf(r).map(p => {
    const row = [passLabel(p), passResult(r, p)]
    return r.passes ? [...row, checked(p)] : row
  })
  return ['#### Passes', mdTable(head, rows)]
}

/** "45 s", "7 min 5 s" or "1 h 2 min". */
function duration(seconds: number): string {
  const [big, small, units] =
    seconds < 3600
      ? [Math.floor(seconds / 60), seconds % 60, ['min', 's']]
      : [Math.floor(seconds / 3600), Math.floor((seconds % 3600) / 60), ['h', 'min']]
  const parts = [big && `${big} ${units[0]}`, small && `${small} ${units[1]}`].filter(Boolean)
  return parts.join(' ') || '0 s'
}

/** The time of the round, then the time of each step. */
export function timeText(times: StepTime[]): string {
  const total = times.reduce((sum, t) => sum + t.seconds, 0)
  return `${duration(total)}. ${times.map(t => `${t.step} ${duration(t.seconds)}`).join(' · ')}`
}

const timeLine = (r: RoundRecord) => (r.times?.length ? [`**Time:** ${timeText(r.times)}`] : [])

/** The count of each pass and of each state, as the report shows them. */
function passLines(r: RoundRecord): string[] {
  return passesOf(r).map(p => {
    const found = r.findings.filter(f => f.pass === p)
    const states = STATES.map(s => [s, found.filter(f => f.state === s).length] as const)
      .filter(([, n]) => n)
      .map(([s, n]) => `${n} ${EMOJI.state[s]}`)
    const count = found.length
      ? `${plural(found.length, 'finding')} (${states.join(', ')})`
      : 'no finding'
    const checked = r.passes?.find(c => c.pass === p)?.checked
    return `${p}: ${count}.${checked ? ` Checked: ${cell(checked)}` : ''}`
  })
}

/** One row of the table of findings. `here`: the finding has an inline comment. */
function findingRow(at: { f: RoundFinding; n: number; here: boolean }, r: RoundRecord, l: Links) {
  const { f, n, here } = at
  const level = higherLevel(f, r.level)
  const st = here ? stateLabel(f, r.commit, l.sha) : cell(state(f, r.commit, l.sha))
  return [
    String(n),
    `${EMOJI.severity[f.severity]} ${f.severity}`,
    passLabel(f.pass),
    `${l.location(f)}${here ? ' 💬' : ''}`,
    findingText(f, here),
    `${st}${level ? ` · ${EMOJI.fixable} level ${level}` : ''}`,
  ]
}

/** The text of a finding in the table, with its proof and its remediation when no comment has them. */
function findingText(f: RoundFinding, here: boolean): string {
  const fix = here || f.state === 'not-fixed' ? '' : remedy(f)
  const id = f.id ? `\`${f.id}\` ` : ''
  // The inline comment of a finding has its proof.
  const proof = here ? '' : proofCell(f)
  return [`${id}${cell(f.finding)}`, proof, fix && `Remediation: ${cell(fix)}`]
    .filter(Boolean)
    .join('<br>')
}

/** The line of the findings that are not in the table, or nothing. */
function restLine(rest: RoundFinding[], r: RoundRecord): string[] {
  if (!rest.length) return []
  const report = r.report ? ' Each one is in the quality report.' : ''
  return [
    `${plural(rest.length, 'more finding')} ${rest.length === 1 ? 'is' : 'are'} not in the table: ${bySeverity(rest)}.${report}`,
  ]
}

/** The line of the inline comments, or nothing. */
function inlineLine(n: number): string[] {
  if (!n) return []
  return [
    n === 1
      ? '💬 1 finding is an inline comment on its line. Its reply has the remediation and the reason.'
      : `💬 ${n} findings are inline comments on their lines. The reply to each one has the remediation and the reason.`,
  ]
}

/**
 * The Findings section: one table of the findings, severity first, as the report has them. A
 * finding with an inline comment has 💬, and its reply has the reason and the remediation. A
 * finding with no inline comment has them in its row.
 */
function findingSection(r: RoundRecord, l: Links, inline: Set<number>): string[] {
  if (!r.findings.length) return ['#### Findings of the round', 'The four passes found nothing.']
  const sorted = sortFindings(r.findings)
  const rows = sorted
    .slice(0, MAX_ROWS)
    .map(({ f, i }, n) => findingRow({ f, n: n + 1, here: inline.has(i) }, r, l))
  const rest = sorted.slice(MAX_ROWS).map(({ f }) => f)
  return [
    '#### Findings of the round',
    mdTable(['#', 'Severity', 'Pass', 'Location', 'Finding', 'State'], rows),
    ...restLine(rest, r),
    ...inlineLine(inline.size),
  ]
}

export function verifyLine(v: NonNullable<RoundRecord['verify']>): string {
  const what =
    v.result === 'confirmed'
      ? 'confirmed each fix, reason and remediation.'
      : 'found errors, and the round corrected them.'
  return [`Verify: ${v.by} ${what}`, ...(v.notes ?? [])].join(' ')
}

/** The details block: the notes, the review guides, the gates and the verify result, or nothing. */
function detailsBlock(r: RoundRecord): string[] {
  const summary: string[] = []
  const parts: string[] = []
  if (r.notes?.length) {
    summary.push(`Notes (${r.notes.length})`)
    parts.push('#### Notes', r.notes.map(n => `- ${n}`).join('\n'))
  }
  if (r.guides?.length) {
    summary.push(`Review guides (${r.guides.length})`)
    parts.push('#### Review guides', r.guides.map(g => `\`${g}\``).join(' · '))
  }
  if (r.gates.length) {
    summary.push(`Gates (${r.gates.length})`)
    const rows = r.gates.map(g => [`\`${cell(g.command)}\``, cell(g.result)])
    parts.push('#### Gates', mdTable(['Command', 'Result'], rows))
  }
  if (r.verify) {
    summary.push(`Verify: ${r.verify.result}`)
    parts.push('#### Verify', verifyLine(r.verify).replace(/^Verify: /, ''))
  }
  if (!parts.length) return []
  return [`<details><summary>${summary.join(' · ')}</summary>`, ...parts, '</details>']
}

/** The History section: the earlier rounds, this round and the pane in the knowledge base. */
function historySection(r: RoundRecord, place: ReviewPlace | undefined): string[] {
  if (!place) return []
  const score = scoreOf(r)
  const now = roundWords({ round: r.round, health: [score.before, score.after] })
  const rounds = [
    ...place.earlier.map(e => mdLink(roundWords(e), /^https:\/\//.test(e.url) ? e.url : undefined)),
    `**${now}**`,
  ]
  return [
    '#### History of the branch',
    `${rounds.join(' → ')} · ${mdLink(place.kb.label, place.kb.href)}`,
  ]
}

/** The AI line, with the link of a published report or of a report page. */
function aiLine(href: string | undefined): string {
  const report = href
    ? ` The ${mdLink('quality report', href)} also has the metrics by file, the coupling of the modules and the glossary.`
    : ''
  return `<sub>${AI_LINE}${report}</sub>`
}

/** "Polish round 2 of 5 · level medium". */
export const roundTitle = (r: RoundRecord) =>
  `Polish round ${r.round}${r.rounds ? ` of ${r.rounds}` : ''} · level ${r.level}`

/**
 * The body of a round, in the order of the quality report: the title, the crumbs, the header
 * table, the line of a report page in the quality folder, Health, Passes and Findings of the
 * round, then the details block, the history and the AI line. The body is the same with or
 * without a published report. `buildPlan` puts the polish marker before it.
 */
function body(r: RoundRecord, l: Links, inline: Set<number>, facts: ReviewFacts): string {
  const crumbs = facts.place?.crumbs.map(c => mdLink(c.label, c.href)).join(' › ')
  return [
    `### ${EMOJI.saw} ${roundTitle(r)}`,
    ...(crumbs ? [`<sub>${crumbs}</sub>`] : []),
    headerTable(r, l, facts),
    ...reportLine(r, facts),
    ...healthSection(r),
    ...passSection(r),
    ...timeLine(r),
    ...findingSection(r, l, inline),
    ...detailsBlock(r),
    ...historySection(r, facts.place),
    '---',
    aiLine(reportHref(r, facts)),
  ].join('\n\n')
}

/**
 * The polish marker: an HTML comment with the round and the page key of the report as JSON. A
 * review app finds the polish rounds of a pull request with it, and GitHub does not show it. Each
 * `<` and `>` of the JSON is an escape, so the comment cannot close early.
 */
export function polishMarker(data: {
  round: number
  report?: string
  reviewer?: string
  authors?: string[]
}): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
  return `<!-- skillsaw:polish ${json} -->`
}

/**
 * The first line of the comment of a finding, as a finding card of the report starts: the severity,
 * the metric ID and the pass, then the number of the finding in the table, the round and the level.
 */
function commentHead(f: RoundFinding, n: number, r: RoundRecord): string {
  return [
    `${EMOJI.severity[f.severity]} **${f.severity}**`,
    ...(f.id ? [`\`${f.id}\``] : []),
    passLabel(f.pass),
    `finding ${n} of ${r.findings.length}`,
    `round ${r.round}`,
    `level ${r.level}`,
  ].join(' · ')
}

/** The marker of a round: the page key of its report, when `report` is one, and its reviewer and author labs. */
function marker(r: RoundRecord): string {
  const key = reportKey(r)
  return polishMarker({
    round: r.round,
    ...(key ? { report: key } : {}),
    ...(r.reviewer ? { reviewer: r.reviewer } : {}),
    ...(r.authors?.length ? { authors: r.authors } : {}),
  })
}

/** The review of a round: its body, its inline comments and the reply to each one. */
export function buildPlan(r: RoundRecord, ctx: PlanContext): Plan {
  const l = links(ctx.repo, r.head)
  const sign = (text: string) => (ctx.byUser ? `${BY_USER}${text}` : text)
  const number = new Map(sortFindings(r.findings).map(({ i }, n) => [i, n + 1]))
  const inline = inlineFindings(r, ctx).map(i => ({ f: r.findings[i]!, i }))
  const comments: ReviewComment[] = inline.map(({ f, i }) => ({
    path: f.file,
    line: f.line!,
    side: 'RIGHT',
    body: sign(
      [commentHead(f, number.get(i)!, r), f.finding, proofText(f)].filter(Boolean).join('\n\n'),
    ),
  }))
  return {
    review: {
      commit_id: r.head,
      event: 'COMMENT',
      // The marker is the first line, also before the skillsaw line of a review by the user.
      body: `${marker(r)}\n\n${sign(body(r, l, new Set(inline.map(({ i }) => i)), ctx.facts ?? {}))}`,
      comments,
    },
    replies: inline.map(({ f }, n) => ({
      comment: n,
      path: f.file,
      line: f.line!,
      body: sign(reply(f, r, l.sha)),
    })),
  }
}

/** The text of each pass: its count, and what it checked. The report shows them. */
export function passTexts(r: RoundRecord): string[] {
  return passLines({ ...r, passes: r.passes ?? [] })
}

/** The indexes of the findings that `buildPlan` makes inline, in the order of the comments. */
export function inlineFindings(r: RoundRecord, ctx: PlanContext): number[] {
  return r.findings
    .map((f, i) => ({ f, i }))
    .filter(({ f, i }) => f.line && ctx.lines.get(f.file)?.has(f.line) && !ctx.bodyOnly?.has(i))
    .map(({ i }) => i)
}
