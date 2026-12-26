// The text that the CLI prints for the agent: the summary of the answers, and the invite.
import {
  activeIds,
  countedChoices,
  currentRound,
  estimateMinutes,
  noteText,
  progressOf,
  shownName,
  summarize,
  type ResponseRecord,
  type Review,
  type Step,
  valueLabel,
} from './core'
import { STATUS_TEXT } from './review'

/** The guarantee of who reads the answers, for the reviewers and the owner. */
export const PRIVACY = {
  claude:
    'Other reviewers do not see your answers until the review closes. The owner and the editors of this page can read them.',
  folder: 'Response files are in the repo: anyone with access to the repo can read them.',
}

/** Who answered in the current round and how far: counts only, no answers and no notes. */
export function progressLines(review: Review, records: ResponseRecord[]): string[] {
  const round = currentRound(review)
  const mine = records.filter(r => r.round === round)
  if (!mine.length) return [`Progress of round ${round}: nobody answered yet.`]
  return [
    `Progress of round ${round}:`,
    ...mine.map(r => {
      const p = progressOf(review, r)
      return `  ${shownName(r.reviewer)} (${r.role}): ${p.answered} of ${p.total} steps`
    }),
  ]
}

function stepLines(review: Review, step: Step, s: ReturnType<typeof summarize>[number]): string[] {
  const keys = countedChoices(review, step)
  const counts = keys.map(c => `${c.label}: ${s.counts[c.id] ?? 0}`).join(' · ')
  const notes = Object.entries(s.notes).flatMap(([role, list]) =>
    list.map(
      n =>
        `    ${role}: ${shownName(n.reviewer)} (${valueLabel(review, step, n.value)}): ${n.note}`,
    ),
  )
  const texts =
    step.type === 'text'
      ? s.answers.map(a => `    ${a.role}: ${shownName(a.reviewer)}: ${String(a.value)}`)
      : []
  return [
    '',
    `Step ${step.id}: ${step.title} [${step.section}]`,
    `  Answers: ${s.total}${counts ? `. ${counts}` : ''}`,
    `  Split: ${s.split ? 'YES: the reviewers disagree. The owner decides.' : 'no'}`,
    ...(texts.length ? ['  Text answers:', ...texts] : []),
    notes.length ? '  Notes by role:' : '  Notes by role: none',
    ...notes,
    '  Recommendation (agent): <the agent writes this; the CLI does not>',
  ]
}

/** The summary of a review for the agent: the progress, then each step with its counts, split and notes. */
export function summaryText(review: Review, records: ResponseRecord[]): string {
  const people = [...new Set(records.map(r => r.reviewer))]
  const roles = people.map(p => records.find(r => r.reviewer === p)!.role)
  const byRole = [...new Set(roles)]
    .map(role => `${role} ${roles.filter(r => r === role).length}`)
    .join(', ')
  const sums = summarize(review, records)
  return [
    `Design review: ${review.title} (${STATUS_TEXT[review.status] ?? review.status}, round ${currentRound(review)})`,
    `Reviewers: ${people.length}${byRole ? ` (${byRole})` : ''}`,
    ...progressLines(review, records),
    ...review.steps.flatMap((step, i) => stepLines(review, step, sums[i]!)),
  ].join('\n')
}

const plural = (n: number, noun: string): string => `${n} ${noun}${n === 1 ? '' : 's'}`

/** How a reviewer opens the review and gives the answers. */
function openLines(review: Review, where: { link?: string; path?: string }): string[] {
  if (where.link)
    return [
      `Open the review: ${where.link}`,
      'Sign in to claude.ai to save your answers for the owner.',
    ]
  return [
    `Open the file ${where.path}/index.html in a browser. At the end, download your answers and send the file to ${review.owner}.`,
    `With Claude Code, you can also run: /skillsaw:design-review respond ${where.path}`,
  ]
}

/** The invite for the reviewers, in ASD-STE100. The agent gives it to the owner; it sends nothing. */
export function inviteText(review: Review, where: { link?: string; path?: string }): string {
  const ids = activeIds(review)
  const steps = review.steps.filter(s => ids.includes(s.id))
  const size = `The review has ${plural(steps.length, 'step')} and takes about ${plural(estimateMinutes(steps), 'minute')}. For each step, choose an answer.`
  return [
    `Please review "${review.title}"${review.deadline ? ` before ${review.deadline}` : ''}.`,
    '',
    [review.context, review.purpose].filter(Boolean).join(' '),
    '',
    [size, noteText(review, steps)].filter(Boolean).join(' '),
    ...openLines(review, where),
    where.link ? PRIVACY.claude : PRIVACY.folder,
    'After the close, all reviewers see the summary.',
  ].join('\n')
}
