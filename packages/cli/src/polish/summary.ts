// The stack summary of `polish-stack`: one comment on the top pull request of a stack, with the
// rounds, each message and the contract entries that changed. No I/O here.
import { SEAM, type Decision, type Ledger, type Message } from './ledger'
import { escapeTablePipes } from '../markdown/core'
import { EMOJI } from './review'

/** The data of the marker: the ledger of the round, with the head of each branch. */
export interface StackMarker extends Omit<Ledger, 'branches' | 'waves'> {
  stack: { branch: string; base: string; pr?: number; head: string }[]
}

/**
 * The stack marker: an HTML comment with the ledger of the round as JSON. A review app reads the
 * stack, the messages, the decisions and the link or the page key of the stack report (`report`)
 * from it, and GitHub does not show it. Each `<` and `>`
 * of the JSON is an escape, so the comment cannot close early.
 */
export function stackMarker(data: StackMarker): string {
  const json = JSON.stringify(data).replace(/</g, '\\u003c').replace(/>/g, '\\u003e')
  return `<!-- skillsaw:polish-stack ${json} -->`
}

const TYPE_NAMES = {
  finding: 'Finding',
  'contract-change': 'Contract change',
  restack: 'Restack',
} as const
const DECISION_NAMES = {
  pending: '⏳ Pending',
  approved: `${EMOJI.state.fixed} Approved`,
  refused: `${EMOJI.state['not-fixed']} Refused`,
} as const

/** One line of a table cell: a `|` and a new line do not break the row. */
const cell = (text: string) => escapeTablePipes(text.replace(/\s*\n\s*/g, ' '))
const table = (head: string[], rows: string[][]) =>
  [
    `| ${head.join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...rows.map(r => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n')

type Heads = Record<string, string>
type Report = { url?: string; path?: string } | undefined
type Name = (branch: string) => string

const list = (branches: string[], name: Name) => branches.map(name).join(', ')

/** The rows of a table, or a text when there is no row. */
const tableOr = (head: string[], rows: string[][], none: string) =>
  rows.length ? table(head, rows) : none

function title(ledger: Ledger): string {
  const of = ledger.rounds === undefined ? '' : ` of ${ledger.rounds}`
  const count = ledger.branches.length
  return `### ${EMOJI.saw} Polish stack · round ${ledger.round}${of} · ${count} pull request${count === 1 ? '' : 's'}`
}

const stackTable = (ledger: Ledger, heads: Heads) =>
  table(
    ['#', 'Pull request', 'Branch', 'Base', 'Head'],
    ledger.branches.map((b, i) => [
      String(i + 1),
      b.pr ? `#${b.pr}` : 'None',
      `\`${b.branch}\``,
      `\`${b.base}\``,
      `\`${heads[b.branch]!.slice(0, 9)}\``,
    ]),
  )

/** The line of the stack report: its link, else the path of its page, else no line. */
function reportLines(report: Report): string[] {
  if (report?.url) return [`The stack report: ${report.url}`]
  return report?.path ? [`The stack report: \`${report.path}\``] : []
}

function rounds(ledger: Ledger, heads: Heads, name: Name): string {
  const waves = ledger.waves.filter(w => !w.finish)
  const rows = waves.map((w, i) => {
    // A round ends where the next one starts; the last round ends at the heads of now.
    const moved = ledger.branches
      .map(b => b.branch)
      .filter(b => w.start[b] !== (waves[i + 1]?.start[b] ?? heads[b]))
    return [String(w.round), list(moved, name) || 'None']
  })
  return tableOr(['Round', 'Heads that moved'], rows, 'No round ran.')
}

function stateText(m: Message, name: Name): string {
  if (m.state === 'open') return '⏳ Open'
  if (m.state === 'refused') return `${EMOJI.state['not-fixed']} Refused`
  return `${EMOJI.state.fixed} ${m.fixedIn ? `Fixed in ${name(m.fixedIn)}` : 'Closed'}`
}

/** Where the message is: its line, its file, its contract entry, or nothing. */
function place(m: Message): string {
  if (m.file) return `\`${m.file}${m.line ? `:${m.line}` : ''}\` `
  return m.contract ? `${m.contract}: ` : ''
}

const messages = (ledger: Ledger, name: Name) =>
  tableOr(
    ['ID', 'Round', 'Type', 'Raised in', 'For', 'Message', 'State'],
    ledger.messages.map(m => [
      m.id,
      String(m.round),
      TYPE_NAMES[m.type],
      m.from === SEAM ? 'Seam review' : name(m.from),
      list(m.to, name),
      `${place(m)}${m.text}`,
      stateText(m, name),
    ]),
    'No loop sent a message.',
  )

const contracts = (ledger: Ledger, name: Name) =>
  tableOr(
    ['ID', 'Kind', 'Name', 'Owner', 'Users', 'Rounds'],
    ledger.contracts
      .filter(c => c.changed?.length)
      .map(c => [c.id, c.kind, c.name, name(c.owner), list(c.users, name), c.changed!.join(', ')]),
    `No contract entry changed. The contract map has ${ledger.contracts.length}.`,
  )

const decisions = (rows: Decision[]) =>
  table(
    ['ID', 'Round', 'Question', 'Effect', 'State'],
    rows.map(d => [d.id, String(d.round), d.question, d.effect, DECISION_NAMES[d.state]]),
  )

const markerOf = (ledger: Ledger, heads: Heads) =>
  stackMarker({
    version: ledger.version,
    trunk: ledger.trunk,
    round: ledger.round,
    ...(ledger.rounds === undefined ? {} : { rounds: ledger.rounds }),
    stack: ledger.branches.map(b => ({ ...b, head: heads[b.branch]! })),
    contracts: ledger.contracts,
    messages: ledger.messages,
    decisions: ledger.decisions,
    ...(ledger.report === undefined ? {} : { report: ledger.report }),
  })

/** The summary text of a ledger at the given head of each branch. */
export function stackSummary(
  ledger: Ledger,
  heads: Record<string, string>,
  {
    byUser = false,
    report,
  }: {
    byUser?: boolean
    /** The stack report of `report` of the ledger: its link, else the path of its page. */
    report?: { url?: string; path?: string } | undefined
  } = {},
): string {
  const labels = new Map(
    ledger.branches.map(b => [b.branch, b.pr ? `#${b.pr}` : `\`${b.branch}\``]),
  )
  const name: Name = branch => labels.get(branch)!
  return [
    // The marker is the first line, also before the skillsaw line of a comment by the user.
    markerOf(ledger, heads),
    ...(byUser ? [`${EMOJI.saw} skillsaw review`] : []),
    title(ledger),
    stackTable(ledger, heads),
    ...reportLines(report),
    '#### Rounds',
    rounds(ledger, heads, name),
    '#### Messages',
    messages(ledger, name),
    '#### Contract entries that changed',
    contracts(ledger, name),
    ...(ledger.decisions.length ? ['#### Decisions of the user', decisions(ledger.decisions)] : []),
  ].join('\n\n')
}
