// The stack report of `polish-stack`: one page for the whole stack, from the ledger and the round
// records of each pull request. This file gives the text of the template tokens. No I/O here.
import { escapeHtml as e, fold } from '../core/html'
import { SEAM, type Ledger, type Message } from './ledger'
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

/**
 * The end state of the run. The report pass moves each branch, so the heads at the end of the
 * rounds are the saved heads of the report pass, when the ledger has them.
 */
export function endState(ledger: Ledger, heads: Record<string, string>): EndState {
  const last = waves(ledger).at(-1)
  const end = ledger.waves.find(w => w.finish)?.start ?? heads
  const stable =
    last !== undefined &&
    !ledger.waves.some(w => w.restored) &&
    ledger.branches.every(b => last.start[b.branch] === end[b.branch]) &&
    !ledger.messages.some(m => m.state === 'open') &&
    !ledger.decisions.some(d => d.state === 'pending')
  if (stable) return 'stable'
  const atLimit = ledger.rounds !== undefined && ledger.round >= ledger.rounds
  return atLimit && !ledger.waves.at(-1)?.restored ? 'limit' : 'stopped'
}

const END = {
  stable: {
    state: 'up',
    status: 'Stable',
    lead: 'The stack is stable.',
    text: 'The last round changed no branch, and no message or decision is open.',
  },
  limit: {
    state: 'warn',
    status: 'Round limit',
    lead: 'The run stopped at the round limit.',
    text: 'The last round of the limit changed a branch, or a message or a decision is open.',
  },
  stopped: {
    state: 'down',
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
  const known = { fixed: of('fixed'), accepted: of('accepted'), notFixed: of('not-fixed') }
  return { ...known, other: all.length - known.fixed - known.accepted - known.notFixed }
}

/** The health before the first measured round, and after the last one. */
function health(records: RoundRecord[]): string {
  const before = records.find(r => typeof r.score?.before === 'number')?.score?.before
  const after = records.findLast(r => typeof r.score?.after === 'number')?.score?.after
  if (typeof after !== 'number') return 'Not measured'
  return typeof before === 'number' ? `${before} → ${after}` : `${after}`
}

/** The names and the tables of one report. */
function parts(d: StackReportData) {
  const { ledger } = d
  const name = new Map(
    ledger.branches.map(b => [b.branch, b.pr === undefined ? b.branch : `#${b.pr}`]),
  )
  const short = (branch: string) => e(name.get(branch) ?? branch)
  const names = (list: string[]) => list.map(short).join(', ') || 'None'
  const facts = (branch: string): PullFacts => d.pulls[branch] ?? { records: [] }

  const stack = ledger.branches.map(b => {
    const p = facts(b.branch)
    const n = counts(p.records)
    const size = p.size
      ? `${plural(p.size.files, 'file')}, +${p.size.added} −${p.size.removed}`
      : 'Not measured'
    const found = p.records.length
      ? `${n.fixed} fixed, ${n.accepted} accepted, ${n.notFixed} not fixed`
      : 'No round record'
    const report = !p.report
      ? 'None'
      : p.report.href
        ? `<a href="${e(p.report.href)}">${e(p.report.text)}</a>`
        : `<code>${e(p.report.text)}</code>`
    const cell = (label: string, value: string) => `<div><dt>${label}</dt><dd>${value}</dd></div>`
    const score = health(p.records)
    // The line of the row: the health, with the hover card of the metric, and the fixed findings.
    const sum = [
      score === 'Not measured'
        ? ''
        : `<span data-tip="tip-health" tabindex="0">Health ${score}</span>`,
      p.records.length ? `${n.fixed} fixed` : '',
    ].filter(Boolean)
    // One row: the title, then a fold with the facts. The base runtime opens the fold from the title.
    return (
      `<li><article class="card ps-row" id="pr-${e(String(b.pr ?? b.branch))}">` +
      (b.pr === undefined ? '' : `<span class="id">#${b.pr}</span>`) +
      `<h3>${e(b.title ?? p.title ?? b.branch)}</h3>` +
      fold(
        'Show the pull request',
        `<p><code>${e(b.branch)}</code> on <code>${e(b.base)}</code></p>` +
          `<dl class="q-facts">${cell('Size', size)}${cell('Health', score)}${cell('Findings', found)}${cell('Quality report', report)}</dl>`,
      ) +
      (sum.length ? `<p class="ps-sum">${sum.join(' · ')}</p>` : '') +
      `</article></li>`
    )
  })

  const contracts = ledger.contracts.map(c => {
    const changed = c.changed?.length
    return row(
      [
        `<span class="id">${e(c.id)}</span>`,
        rich(c.kind),
        rich(c.name),
        short(c.owner),
        names(c.users),
        changed
          ? `<span class="q-pill q-new">Changed in ${c.changed!.length === 1 ? 'round' : 'rounds'} ${c.changed!.join(', ')}</span>`
          : 'No change',
      ],
      changed ? ' data-changed="yes"' : '',
    )
  })

  const decision = new Map(ledger.decisions.map(x => [x.id, x]))
  const state = (m: Message) => {
    if (m.state === 'open') return 'Open'
    if (m.state === 'refused') return 'Refused'
    return m.fixedIn ? `Fixed in ${short(m.fixedIn)}` : 'Closed'
  }
  const place = (m: Message) =>
    m.file
      ? `<code>${e(m.file)}${m.line ? `:${m.line}` : ''}</code> `
      : m.contract
        ? `${e(m.contract)}: `
        : ''
  const messages = ledger.messages.map(m => {
    const dec = m.decision === undefined ? undefined : decision.get(m.decision)
    return row([
      `<span class="id">${e(m.id)}</span>`,
      String(m.round),
      TYPE_NAMES[m.type],
      m.from === SEAM ? 'Seam review' : short(m.from),
      names(m.to),
      `${place(m)}${rich(m.text)}`,
      state(m),
      dec
        ? `<span class="id">${e(dec.id)}</span> <span class="ps-decision" data-status="${dec.state}"><span class="tag">${DECISION_NAMES[dec.state]}</span></span> ${rich(dec.question)}`
        : 'None',
    ])
  })

  const all = waves(ledger)
  const records = ledger.branches.flatMap(b =>
    facts(b.branch).records.map(r => ({ branch: b.branch, r })),
  )
  // A round ends where the next one starts; the last round ends at the report pass, else now.
  const end = ledger.waves.find(w => w.finish)?.start ?? d.heads
  const rounds = all.map((w, i) => {
    const of = records.filter(x => x.r.round === w.round)
    const next = all[i + 1]?.start ?? end
    const moved = ledger.branches.map(b => b.branch).filter(b => w.start[b] !== next[b])
    const commits = of.filter(x => x.r.commit)
    return row([
      String(w.round),
      of.length ? names(of.map(x => x.branch)) : 'No round record',
      names(moved),
      commits.length
        ? commits.map(x => `${short(x.branch)} <code>${e(x.r.commit!)}</code>`).join(', ')
        : 'None',
      w.restored ? '<span class="q-pill q-down">Restored</span>' : 'No',
    ])
  })

  const reviews = [...records]
    .sort((a, b) => a.r.round - b.r.round)
    .map(({ branch, r }) =>
      row([
        String(r.round),
        short(branch),
        String(r.findings.length),
        String(r.findings.filter(f => f.state === 'fixed').length),
        r.commit ? `<code>${e(r.commit)}</code>` : 'None',
        r.reviewer ? `<code>${e(r.reviewer)}</code>` : 'Not recorded',
        r.authors?.length ? e(r.authors.join(', ')) : 'Not recorded',
      ]),
    )
  const total = counts(records.map(x => x.r))
  return { stack, contracts, messages, rounds, reviews, total }
}

/** What the template tokens of a stack report page become. */
export function stackReportFill(d: StackReportData): Record<string, string> {
  const { ledger } = d
  const p = parts(d)
  const end = END[endState(ledger, d.heads)]
  const of = ledger.rounds === undefined ? '' : ` of ${ledger.rounds}`
  const round = ledger.round ? `round ${ledger.round}${of}` : 'no round ran'
  const top = ledger.branches.at(-1)!.branch
  const line = (text: string) => `<p>${e(text)}</p>`
  const changed = ledger.contracts.filter(c => c.changed?.length).map(c => c.id)
  const open = ledger.messages.filter(m => m.state === 'open').length
  const pending = ledger.decisions.filter(x => x.state === 'pending').length
  const restored = waves(ledger).filter(w => w.restored).length
  const found = p.total.fixed + p.total.accepted + p.total.notFixed + p.total.other
  return {
    TITLE: e(`Polish stack: ${top}`),
    LEAD: e(
      `${plural(ledger.branches.length, 'pull request')}, ${round}. ${end.lead} ` +
        `${plural(p.total.fixed, 'finding')} fixed, ${p.total.accepted} accepted.`,
    ),
    STATE: end.state,
    STATUS: end.status,
    OWNER: e(d.owner),
    TOP: e(top),
    TRUNK: e(ledger.trunk),
    ROUND: e(ledger.round ? `${ledger.round}${of}` : 'None'),
    DATE: e(d.date),
    END:
      `<div class="callout ${{ up: 'ok', warn: 'warn', down: 'bad' }[end.state]}"><p><strong>${end.status}.</strong> ${end.text}</p></div>` +
      (d.push
        ? fold(
            'Show the push command',
            `<p>This one command pushes the stack. The agent does not run it.</p><pre><code>${e(d.push)}</code></pre>`,
          )
        : empty('Nothing to push: the remote has the head of each branch.')),
    STACK: `<ol class="ps-stack wide">\n${p.stack.join('\n')}\n</ol>`,
    CONTRACTS: p.contracts.length
      ? line(
          `${plural(p.contracts.length, 'contract entry', 'contract entries')}. ` +
            (changed.length
              ? `Changed in this run: ${changed.join(', ')}.`
              : 'No change in this run.'),
        ) +
        fold(
          'Show the contract map',
          '<p>A contract entry is one thing that an upper pull request uses from a lower one.</p>' +
            table(['ID', 'Kind', 'Name', 'Owner', 'Users', 'In this run'], p.contracts),
        )
      : empty('The contract map has no entry.'),
    MESSAGES: p.messages.length
      ? line(
          `${plural(p.messages.length, 'message')}, ${open} open. ` +
            `${plural(pending, 'decision')} ${pending === 1 ? 'waits' : 'wait'} for the user.`,
        ) +
        fold(
          'Show the messages',
          '<p>A loop sends a message when a change has an effect on a different pull request. The user decides before the fix.</p>' +
            table(
              [
                'ID',
                'Round',
                'Type',
                'Raised in',
                'Owner',
                'Message',
                'State',
                'Decision of the user',
              ],
              p.messages,
            ),
          // An open message or a pending decision is not optional: the user must see it.
          open + pending > 0,
        )
      : empty('No loop sent a message.'),
    ROUNDS: p.rounds.length
      ? line(`${plural(p.rounds.length, 'round')}${restored ? `, ${restored} restored` : ''}.`) +
        fold(
          'Show the rounds',
          '<p>A loop that reviewed has a round record for the round. A restored round put each branch back to its saved head.</p>' +
            table(
              ['Round', 'Loops that reviewed', 'Heads that moved', 'Fix commits', 'Restored'],
              p.rounds,
            ),
        )
      : empty('No round ran.'),
    REVIEWS: p.reviews.length
      ? line(
          `${plural(p.reviews.length, 'round record')}. ${plural(found, 'finding')}, ${p.total.fixed} fixed.`,
        ) +
        fold(
          'Show the reviews',
          '<p>One row for each round record. The reviewer lab is there when a different lab did the review.</p>' +
            table(
              [
                'Round',
                'Pull request',
                'Findings',
                'Fixed',
                'Commit',
                'Reviewer lab',
                'Author labs',
              ],
              p.reviews,
            ),
        )
      : empty('The run has no round record.'),
    CHANGELOG: `<tr><td>${e(d.date)}</td><td>${e(d.owner)}</td><td>Built the stack report: ${e(end.status.toLowerCase())}, ${e(round)}.</td></tr>`,
  }
}
