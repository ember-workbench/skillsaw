// The section of the quality report for one polish round: the parts that the review comment
// does not show when the report is published (the table, the checks, the notes, the gates).
import { escapeHtml as e, fold } from '../core/html'
import { proofLine } from './proof'
import type { RoundRecord } from './record'
import { passTexts, roundTitle, sortFindings, stateText, timeText, verifyLine } from './review'

/** Text with `code` spans for the parts in backticks. */
const rich = (s: string) => e(s).replace(/`([^`]+)`/g, '<code>$1</code>')
const list = (items: string[]) => `<ul>${items.map(i => `<li>${i}</li>`).join('')}</ul>`

function findingsTable(r: RoundRecord): string {
  if (!r.findings.length) return '<p>The four passes found nothing.</p>'
  const rows = sortFindings(r.findings).map(({ f }, n) => {
    const where = `${f.file}${f.line ? `:${f.line}` : ''}`
    const cells = [
      String(n + 1),
      e(f.pass),
      e(f.severity),
      `<code>${e(where)}</code>`,
      [`${f.id ? `${f.id}: ` : ''}${f.finding}`, proofLine(f)]
        .filter(Boolean)
        .map(rich)
        .join('<br>'),
      rich(f.remediation.trim() === 'None.' ? '' : f.remediation),
      rich(stateText(f, r.commit)),
    ]
    return `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`
  })
  const head = ['#', 'Pass', 'Severity', 'Location', 'Finding', 'Remediation', 'State']
  return `<div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div>`
}

/** A heading and its list, or nothing for an empty list. */
const listPart = (title: string, items: string[]): string[] =>
  items.length ? [`<h3>${title}</h3>`, list(items)] : []

/** The HTML section of the round, or '' with no record. */
export function roundSection(r: RoundRecord | undefined): string {
  if (!r) return ''
  const notes = [...(r.notes ?? []), ...(r.stop ? [r.stop] : [])]
  const gates = r.gates.map(g => `<code>${e(g.command)}</code>: ${rich(g.result)}`)
  const verify = r.verify && verifyLine(r.verify).replace(/^Verify: /, '')
  const body = [
    ...listPart('Passes', passTexts(r).map(rich)),
    ...(r.times?.length ? ['<h3>Time</h3>', `<p>${e(timeText(r.times))}</p>`] : []),
    '<h3>Findings of the round</h3>',
    findingsTable(r),
    ...listPart('Notes', notes.map(rich)),
    ...listPart(
      'Review guides',
      (r.guides ?? []).map(g => `<code>${e(g)}</code>`),
    ),
    ...listPart('Gates', gates),
    ...(verify === undefined ? [] : ['<h3>Verify</h3>', `<p>${rich(verify)}</p>`]),
  ]
  // The title stays. One line, then a fold with the parts of the round.
  const count = r.findings.length
  return (
    `<section id="round">\n<h2>${e(roundTitle(r))}</h2>\n<p>${count} ${count === 1 ? 'finding' : 'findings'} in the round.</p>\n` +
    `${fold('Show the round', `\n${body.join('\n')}\n`)}\n</section>`
  )
}
