// The stack summary of `polish-stack`: one comment on the top pull request of a stack, with the
// rounds, each message and the contract entries that changed. No I/O here.
import { SEAM, type Decision, type Ledger, type Message } from './ledger'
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
const cell = (text: string) => text.replace(/\s*\n\s*/g, ' ').replace(/\|/g, '\\|')
const table = (head: string[], rows: string[][]) =>
  [
    `| ${head.join(' | ')} |`,
    `|${head.map(() => '---').join('|')}|`,
    ...rows.map(r => `| ${r.map(cell).join(' | ')} |`),
  ].join('\n')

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
  const name = new Map(ledger.branches.map(b => [b.branch, b.pr ? `#${b.pr}` : `\`${b.branch}\``]))
  const names = (list: string[]) => list.map(b => name.get(b)).join(', ')
  const waves = ledger.waves.filter(w => !w.finish)
  // A round ends where the next one starts; the last round ends at the heads of now.
  const moved = waves.map((w, i) =>
    ledger.branches
      .map(b => b.branch)
      .filter(b => w.start[b] !== (waves[i + 1]?.start[b] ?? heads[b])),
  )
  const state = (m: Message) => {
    if (m.state === 'open') return '⏳ Open'
    if (m.state === 'refused') return `${EMOJI.state['not-fixed']} Refused`
    return m.fixedIn
      ? `${EMOJI.state.fixed} Fixed in ${name.get(m.fixedIn)}`
      : `${EMOJI.state.fixed} Closed`
  }
  const place = (m: Message) =>
    m.file ? `\`${m.file}${m.line ? `:${m.line}` : ''}\` ` : m.contract ? `${m.contract}: ` : ''
  const changed = ledger.contracts.filter(c => c.changed?.length)
  const of = ledger.rounds === undefined ? '' : ` of ${ledger.rounds}`
  const count = ledger.branches.length
  const sections = [
    `### ${EMOJI.saw} Polish stack · round ${ledger.round}${of} · ${count} pull request${count === 1 ? '' : 's'}`,
    table(
      ['#', 'Pull request', 'Branch', 'Base', 'Head'],
      ledger.branches.map((b, i) => [
        String(i + 1),
        b.pr ? `#${b.pr}` : 'None',
        `\`${b.branch}\``,
        `\`${b.base}\``,
        `\`${heads[b.branch]!.slice(0, 9)}\``,
      ]),
    ),
    ...(report?.url
      ? [`The stack report: ${report.url}`]
      : report?.path
        ? [`The stack report: \`${report.path}\``]
        : []),
    '#### Rounds',
    waves.length
      ? table(
          ['Round', 'Heads that moved'],
          waves.map((w, i) => [String(w.round), moved[i]!.length ? names(moved[i]!) : 'None']),
        )
      : 'No round ran.',
    '#### Messages',
    ledger.messages.length
      ? table(
          ['ID', 'Round', 'Type', 'Raised in', 'For', 'Message', 'State'],
          ledger.messages.map(m => [
            m.id,
            String(m.round),
            TYPE_NAMES[m.type],
            m.from === SEAM ? 'Seam review' : name.get(m.from)!,
            names(m.to),
            `${place(m)}${m.text}`,
            state(m),
          ]),
        )
      : 'No loop sent a message.',
    '#### Contract entries that changed',
    changed.length
      ? table(
          ['ID', 'Kind', 'Name', 'Owner', 'Users', 'Rounds'],
          changed.map(c => [
            c.id,
            c.kind,
            c.name,
            name.get(c.owner)!,
            names(c.users),
            c.changed!.join(', '),
          ]),
        )
      : `No contract entry changed. The contract map has ${ledger.contracts.length}.`,
    ...(ledger.decisions.length
      ? [
          '#### Decisions of the user',
          table(
            ['ID', 'Round', 'Question', 'Effect', 'State'],
            ledger.decisions.map((d: Decision) => [
              d.id,
              String(d.round),
              d.question,
              d.effect,
              DECISION_NAMES[d.state],
            ]),
          ),
        ]
      : []),
  ]
  const marker = stackMarker({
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
  // The marker is the first line, also before the skillsaw line of a comment by the user.
  return `${marker}\n\n${byUser ? `${EMOJI.saw} skillsaw review\n\n` : ''}${sections.join('\n\n')}`
}
