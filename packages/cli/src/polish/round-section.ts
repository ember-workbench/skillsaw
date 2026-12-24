// The section of the quality report for one polish round: the parts that the review comment
// does not show when the report is published (the table, the checks, the notes, the gates).
import { escapeHtml as e, fold } from '../core/html'
import type { RoundRecord } from './record'
import { passTexts, roundTitle, sortFindings, stateText, verifyLine } from './review'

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
      rich(`${f.id ? `${f.id}: ` : ''}${f.finding}`),
      rich(f.remediation.trim() === 'None.' ? '' : f.remediation),
      rich(stateText(f, r.commit)),
    ]
    return `<tr>${cells.map(c => `<td>${c}</td>`).join('')}</tr>`
  })
  const head = ['#', 'Pass', 'Severity', 'Location', 'Finding', 'Remediation', 'State']
  return `<div class="table-wrap"><table><thead><tr>${head.map(h => `<th>${h}</th>`).join('')}</tr></thead><tbody>\n${rows.join('\n')}\n</tbody></table></div>`
}

/** The HTML section of the round, or '' with no record. */
export function roundSection(r: RoundRecord | undefined): string {
  if (!r) return ''
  const parts = [
    `<h2>${e(roundTitle(r))}</h2>`,
    '<h3>Passes</h3>',
    list(passTexts(r).map(rich)),
    '<h3>Findings of the round</h3>',
    findingsTable(r),
  ]
  const notes = [...(r.notes ?? []), ...(r.stop ? [r.stop] : [])]
  if (notes.length) parts.push('<h3>Notes</h3>', list(notes.map(rich)))
  if (r.guides?.length)
    parts.push('<h3>Review guides</h3>', list(r.guides.map(g => `<code>${e(g)}</code>`)))
  if (r.gates.length)
    parts.push(
      '<h3>Gates</h3>',
      list(r.gates.map(g => `<code>${e(g.command)}</code>: ${rich(g.result)}`)),
    )
  if (r.verify)
    parts.push('<h3>Verify</h3>', `<p>${rich(verifyLine(r.verify).replace(/^Verify: /, ''))}</p>`)
  // The title stays. One line, then a fold with the parts of the round.
  const [title, ...body] = parts
  const count = r.findings.length
  return (
    `<section id="round">\n${title}\n<p>${count} ${count === 1 ? 'finding' : 'findings'} in the round.</p>\n` +
    `${fold('Show the round', `\n${body.join('\n')}\n`)}\n</section>`
  )
}
