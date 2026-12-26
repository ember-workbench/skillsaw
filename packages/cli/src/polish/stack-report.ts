// The stack report of `polish-stack`: one page for the whole stack, from the ledger and the round
// records of each pull request. This file gives the text of the template tokens. No I/O here.
import { escapeHtml as e, fold } from '../core/html'
import {
  SEAM,
  type Contract,
  type Decision,
  type Ledger,
  type Message,
  type StackBranch,
  type Wave,
} from './ledger'
import type { RoundRecord } from './record'

/** How a stack run ended. */
export type EndState = 'stable' | 'limit' | 'stopped'

/** What the report knows of one pull request, apart from the ledger. */
export interface PullFacts {
  /** The title, when the ledger does not have it. */
  title?: string
  /** The size of the diff against the branch below. */
  size?: { files: number; added: number; removed: number }
  /** The round records of the pull request, in the order of the rounds. */
  records: RoundRecord[]
  /** The quality report of the pull request: its link, else only its text. */
  report?: { href?: string; text: string }
}

export interface StackReportData {
  ledger: Ledger
  /** The head of each branch now. */
  heads: Record<string, string>
  /** The facts of each pull request, by branch. */
  pulls: Record<string, PullFacts>
  /** The one push command of the stack, or undefined with nothing to push. */
  push?: string
  owner: string
  date: string
}

const waves = (l: Ledger) => l.waves.filter(w => !w.finish)
/** The heads at the end of the last round: the start of the report pass, else the heads of now. */
const roundsEnd = (l: Ledger, heads: Record<string, string>) =>
  l.waves.find(w => w.finish)?.start ?? heads
const openCount = (l: Ledger) => l.messages.filter(m => m.state === 'open').length
const pendingCount = (l: Ledger) => l.decisions.filter(d => d.state === 'pending').length

/**
 * The end state of the run. The report pass moves each branch, so the heads at the end of the
 * rounds are the saved heads of the report pass, when the ledger has them.
 */
export function endState(ledger: Ledger, heads: Record<string, string>): EndState {
  if (isStable(ledger, heads)) return 'stable'
  const atLimit = ledger.rounds !== undefined && ledger.round >= ledger.rounds
  return atLimit && !ledger.waves.at(-1)?.restored ? 'limit' : 'stopped'
}

/** True when the last round changed no branch, and nothing waits. */
function isStable(ledger: Ledger, heads: Record<string, string>): boolean {
  const last = waves(ledger).at(-1)
  if (!last || ledger.waves.some(w => w.restored)) return false
  const end = roundsEnd(ledger, heads)
  const same = ledger.branches.every(b => last.start[b.branch] === end[b.branch])
  return same && openCount(ledger) + pendingCount(ledger) === 0
}

const END = {
  stable: {
    state: 'up',
    callout: 'ok',
    status: 'Stable',
    lead: 'The stack is stable.',
    text: 'The last round changed no branch, and no message or decision is open.',
  },
  limit: {
    state: 'warn',
    callout: 'warn',
    status: 'Round limit',
    lead: 'The run stopped at the round limit.',
    text: 'The last round of the limit changed a branch, or a message or a decision is open.',
  },
  stopped: {
    state: 'down',
    callout: 'bad',
    status: 'Stopped',
    lead: 'Stopped before the stack was stable.',
    text: 'The run stopped before the stack was stable, and before the round limit.',
  },
} as const

const TYPE_NAMES = {
  finding: 'Finding',
  'contract-change': 'Contract change',
  restack: 'Restack',
} as const
const DECISION_NAMES = { pending: 'Pending', approved: 'Approved', refused: 'Refused' } as const

const MESSAGE_HEAD = [
  'ID',
  'Round',
  'Type',
  'Raised in',
  'Owner',
  'Message',
  'State',
  'Decision of the user',
]
const ROUND_HEAD = ['Round', 'Loops that reviewed', 'Heads that moved', 'Fix commits', 'Restored']
const REVIEW_HEAD = [
  'Round',
  'Pull request',
  'Findings',
  'Fixed',
  'Commit',
  'Reviewer lab',
  'Author labs',
]

/** Text with `code` spans for the parts in backticks. */
const rich = (s: string) => e(s).replace(/`([^`]+)`/g, '<code>$1</code>')
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`
const empty = (text: string) => `<p class="q-empty">${e(text)}</p>`
const table = (head: string[], rows: string[]) =>
  `<div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div>`
const row = (cells: string[], attrs = '') =>
  `<tr${attrs}>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`

/** The counts of the findings of a pull request in all its round records. */
function counts(records: RoundRecord[]) {
  const all = records.flatMap(r => r.findings)
  const of = (state: string) => all.filter(f => f.state === state).length
  return { fixed: of('fixed'), accepted: of('accepted'), notFixed: of('not-fixed') }
}

/** The health before the first measured round, and after the last one. */
function health(records: RoundRecord[]): string {
  const before = records.find(r => typeof r.score?.before === 'number')?.score?.before
  const after = records.findLast(r => typeof r.score?.after === 'number')?.score?.after
  if (typeof after !== 'number') return 'Not measured'
  return typeof before === 'number' ? `${before} → ${after}` : `${after}`
}

/** The names that the tables of one report use. */
interface Names {
  short: (branch: string) => string
  list: (branches: string[]) => string
}

function namesOf(ledger: Ledger): Names {
  const name = new Map(
    ledger.branches.map(b => [b.branch, b.pr === undefined ? b.branch : `#${b.pr}`]),
  )
  const short = (branch: string) => e(name.get(branch) ?? branch)
  return { short, list: branches => branches.map(short).join(', ') || 'None' }
}

const id = (text: string) => `<span class="id">${e(text)}</span>`
const code = (text: string) => `<code>${e(text)}</code>`
const codeOr = (text: string | null | undefined, none: string) => (text ? code(text) : none)

const sizeText = (size: PullFacts['size']) =>
  size ? `${plural(size.files, 'file')}, +${size.added} −${size.removed}` : 'Not measured'

function foundText(records: RoundRecord[]): string {
  if (!records.length) return 'No round record'
  const n = counts(records)
  return `${n.fixed} fixed, ${n.accepted} accepted, ${n.notFixed} not fixed`
}

function reportText(report: PullFacts['report']): string {
  if (!report) return 'None'
  return report.href ? `<a href="${e(report.href)}">${e(report.text)}</a>` : code(report.text)
}

/** The line of the row: the health, with the hover card of the metric, and the fixed findings. */
function sumLine(score: string, records: RoundRecord[]): string {
  const sum = [
    score === 'Not measured'
      ? ''
      : `<span data-tip="tip-health" tabindex="0">Health ${score}</span>`,
    records.length ? `${counts(records).fixed} fixed` : '',
  ].filter(Boolean)
  return sum.length ? `<p class="ps-sum">${sum.join(' · ')}</p>` : ''
}

/** The facts of one pull request, for the fold of its row. */
function pullFacts(b: StackBranch, p: PullFacts, score: string): string {
  const cell = (label: string, value: string) => `<div><dt>${label}</dt><dd>${value}</dd></div>`
  return (
    `<p>${code(b.branch)} on ${code(b.base)}</p>` +
    `<dl class="q-facts">${cell('Size', sizeText(p.size))}${cell('Health', score)}${cell('Findings', foundText(p.records))}${cell('Quality report', reportText(p.report))}</dl>`
  )
}

/** One row: the title, then a fold with the facts. The base runtime opens the fold from the title. */
function pullRow(b: StackBranch, p: PullFacts): string {
  const score = health(p.records)
  return (
    `<li><article class="card ps-row" id="pr-${e(String(b.pr ?? b.branch))}">` +
    (b.pr === undefined ? '' : `<span class="id">#${b.pr}</span>`) +
    `<h3>${e(b.title ?? p.title ?? b.branch)}</h3>` +
    fold('Show the pull request', pullFacts(b, p, score)) +
    `${sumLine(score, p.records)}</article></li>`
  )
}

function contractRow(c: Contract, names: Names): string {
  const changed = c.changed ?? []
  const pill = `<span class="q-pill q-new">Changed in ${changed.length === 1 ? 'round' : 'rounds'} ${changed.join(', ')}</span>`
  return row(
    [
      id(c.id),
      rich(c.kind),
      rich(c.name),
      names.short(c.owner),
      names.list(c.users),
      changed.length ? pill : 'No change',
    ],
    changed.length ? ' data-changed="yes"' : '',
  )
}

function stateText(m: Message, names: Names): string {
  if (m.state === 'open') return 'Open'
  if (m.state === 'refused') return 'Refused'
  return m.fixedIn ? `Fixed in ${names.short(m.fixedIn)}` : 'Closed'
}

/** Where the message is: its line, its file, its contract entry, or nothing. */
function place(m: Message): string {
  if (m.file) return `<code>${e(m.file)}${m.line ? `:${m.line}` : ''}</code> `
  return m.contract ? `${e(m.contract)}: ` : ''
}

const decisionText = (d: Decision | undefined) =>
  d
    ? `${id(d.id)} <span class="ps-decision" data-status="${d.state}"><span class="tag">${DECISION_NAMES[d.state]}</span></span> ${rich(d.question)}`
    : 'None'

function messageRows(ledger: Ledger, names: Names): string[] {
  const decision = new Map(ledger.decisions.map(x => [x.id, x]))
  return ledger.messages.map(m =>
    row([
      id(m.id),
      String(m.round),
      TYPE_NAMES[m.type],
      m.from === SEAM ? 'Seam review' : names.short(m.from),
      names.list(m.to),
      `${place(m)}${rich(m.text)}`,
      stateText(m, names),
      decisionText(m.decision === undefined ? undefined : decision.get(m.decision)),
    ]),
  )
}

/** One round record, with its branch. */
interface Loop {
  branch: string
  r: RoundRecord
}

function roundRow(w: Wave, moved: string[], loops: Loop[], names: Names): string {
  const commits = loops
    .filter(x => x.r.commit)
    .map(x => `${names.short(x.branch)} ${code(x.r.commit!)}`)
  return row([
    String(w.round),
    loops.length ? names.list(loops.map(x => x.branch)) : 'No round record',
    names.list(moved),
    commits.join(', ') || 'None',
    w.restored ? '<span class="q-pill q-down">Restored</span>' : 'No',
  ])
}

function roundRows(d: StackReportData, loops: Loop[], names: Names): string[] {
  const all = waves(d.ledger)
  const end = roundsEnd(d.ledger, d.heads)
  return all.map((w, i) => {
    // A round ends where the next one starts; the last round ends at the report pass, else now.
    const next = all[i + 1]?.start ?? end
    const moved = d.ledger.branches.map(b => b.branch).filter(b => w.start[b] !== next[b])
    return roundRow(
      w,
      moved,
      loops.filter(x => x.r.round === w.round),
      names,
    )
  })
}

const reviewRow = ({ branch, r }: Loop, names: Names) =>
  row([
    String(r.round),
    names.short(branch),
    String(r.findings.length),
    String(counts([r]).fixed),
    codeOr(r.commit, 'None'),
    codeOr(r.reviewer, 'Not recorded'),
    r.authors?.length ? e(r.authors.join(', ')) : 'Not recorded',
  ])

const line = (text: string) => `<p>${e(text)}</p>`

/** The end state of the run, then the push command. */
function endSection(end: (typeof END)[EndState], push: string | undefined): string {
  const callout = `<div class="callout ${end.callout}"><p><strong>${end.status}.</strong> ${end.text}</p></div>`
  if (!push) return callout + empty('Nothing to push: the remote has the head of each branch.')
  return (
    callout +
    fold(
      'Show the push command',
      `<p>This one command pushes the stack. The agent does not run it.</p><pre>${code(push)}</pre>`,
    )
  )
}

function contractsSection(ledger: Ledger, names: Names): string {
  const rows = ledger.contracts.map(c => contractRow(c, names))
  if (!rows.length) return empty('The contract map has no entry.')
  const changed = ledger.contracts.filter(c => c.changed?.length).map(c => c.id)
  return (
    line(
      `${plural(rows.length, 'contract entry', 'contract entries')}. ` +
        (changed.length ? `Changed in this run: ${changed.join(', ')}.` : 'No change in this run.'),
    ) +
    fold(
      'Show the contract map',
      '<p>A contract entry is one thing that an upper pull request uses from a lower one.</p>' +
        table(['ID', 'Kind', 'Name', 'Owner', 'Users', 'In this run'], rows),
    )
  )
}

function messagesSection(ledger: Ledger, names: Names): string {
  const rows = messageRows(ledger, names)
  if (!rows.length) return empty('No loop sent a message.')
  const open = openCount(ledger)
  const pending = pendingCount(ledger)
  return (
    line(
      `${plural(rows.length, 'message')}, ${open} open. ` +
        `${plural(pending, 'decision')} ${pending === 1 ? 'waits' : 'wait'} for the user.`,
    ) +
    fold(
      'Show the messages',
      '<p>A loop sends a message when a change has an effect on a different pull request. The user decides before the fix.</p>' +
        table(MESSAGE_HEAD, rows),
      // An open message or a pending decision is not optional: the user must see it.
      open + pending > 0,
    )
  )
}

function roundsSection(d: StackReportData, loops: Loop[], names: Names): string {
  const rows = roundRows(d, loops, names)
  if (!rows.length) return empty('No round ran.')
  const restored = waves(d.ledger).filter(w => w.restored).length
  return (
    line(`${plural(rows.length, 'round')}${restored ? `, ${restored} restored` : ''}.`) +
    fold(
      'Show the rounds',
      '<p>A loop that reviewed has a round record for the round. A restored round put each branch back to its saved head.</p>' +
        table(ROUND_HEAD, rows),
    )
  )
}

function reviewsSection(loops: Loop[], names: Names): string {
  if (!loops.length) return empty('The run has no round record.')
  const rows = [...loops].sort((a, b) => a.r.round - b.r.round).map(x => reviewRow(x, names))
  const found = loops.flatMap(x => x.r.findings).length
  const { fixed } = counts(loops.map(x => x.r))
  return (
    line(`${plural(rows.length, 'round record')}. ${plural(found, 'finding')}, ${fixed} fixed.`) +
    fold(
      'Show the reviews',
      '<p>One row for each round record. The reviewer lab is there when a different lab did the review.</p>' +
        table(REVIEW_HEAD, rows),
    )
  )
}

/** The texts of the round that the run reached: for the lead, and for the facts. */
function roundTexts({ round, rounds }: Ledger): { lead: string; fact: string } {
  if (!round) return { lead: 'no round ran', fact: 'None' }
  const fact = rounds === undefined ? `${round}` : `${round} of ${rounds}`
  return { lead: `round ${fact}`, fact }
}

/** What the template tokens of a stack report page become. */
export function stackReportFill(d: StackReportData): Record<string, string> {
  const { ledger } = d
  const names = namesOf(ledger)
  const facts = (branch: string): PullFacts => d.pulls[branch] ?? { records: [] }
  const loops = ledger.branches.flatMap(b =>
    facts(b.branch).records.map(r => ({ branch: b.branch, r })),
  )
  const total = counts(loops.map(x => x.r))
  const end = END[endState(ledger, d.heads)]
  const round = roundTexts(ledger)
  const top = ledger.branches.at(-1)!.branch
  const lead =
    `${plural(ledger.branches.length, 'pull request')}, ${round.lead}. ${end.lead} ` +
    `${plural(total.fixed, 'finding')} fixed, ${total.accepted} accepted.`
  return {
    TITLE: e(`Polish stack: ${top}`),
    LEAD: e(lead),
    STATE: end.state,
    STATUS: end.status,
    OWNER: e(d.owner),
    TOP: e(top),
    TRUNK: e(ledger.trunk),
    ROUND: e(round.fact),
    DATE: e(d.date),
    END: endSection(end, d.push),
    STACK: `<ol class="ps-stack wide">\n${ledger.branches.map(b => pullRow(b, facts(b.branch))).join('\n')}\n</ol>`,
    CONTRACTS: contractsSection(ledger, names),
    MESSAGES: messagesSection(ledger, names),
    ROUNDS: roundsSection(d, loops, names),
    REVIEWS: reviewsSection(loops, names),
    CHANGELOG: `<tr><td>${e(d.date)}</td><td>${e(d.owner)}</td><td>Built the stack report: ${e(end.status.toLowerCase())}, ${e(round.lead)}.</td></tr>`,
  }
}
