// The parts of the report page that the CLI writes as HTML: the glossary, the notes and the records.
import { escapeHtml, fold } from '../core/html'
import { inlineJson } from '../core/runtime'
import type { Measurement } from '@skillsaw/analysis'
import type { Findings, HistoryRun } from './report-types'

const e = escapeHtml
/** Text with `code` spans for the parts in backticks. */
const rich = (s: string) => e(s).replace(/`([^`]+)`/g, '<code>$1</code>')
const tableHtml = (head: string[], rows: string[][], cls = '') =>
  `<div class="table-wrap"><table${cls && ` class="${cls}"`}><thead><tr>${head.map(h => `<th>${e(h)}</th>`).join('')}</tr></thead><tbody>\n${rows
    .map(r => `<tr>${r.map(c => `<td>${c}</td>`).join('')}</tr>`)
    .join('\n')}\n</tbody></table></div>`

const plural = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`

/**
 * The hidden cards that the hover card of base.js shows: one for each metric, and one each for
 * the two rows of the matrix that have no metric ID.
 */
export function tips({ legend }: Measurement): string {
  const fact = (label: string, value: string | undefined) =>
    value ? `<dt>${label}</dt><dd>${rich(value)}</dd>` : ''
  const cards = legend.metrics.map(
    x =>
      `<div id="tip-${e(x.id)}"><h4><span class="id">${e(x.id)}</span> ${e(x.name)}</h4><p>${rich(x.description)}</p>` +
      `<dl>${fact('Limit', x.threshold)}${fact('Tool', x.measuredBy)}${fact('Fix', x.fix)}</dl></div>`,
  )
  return (
    `<div hidden id="sk-tips">\n${cards.join('\n')}\n` +
    `<div id="tip-direction"><h4>Direction</h4><p>UP: the health went up by 1 or more. DOWN: it went down by 1 or more. No change: it is the same. NEW: new code, with no health at the base.</p></div>\n` +
    `<div id="tip-functions"><h4>Functions</h4><p>The number of functions that the tool found in the file. It has no limit.</p></div>\n</div>`
  )
}

export function glossary(m: Measurement): string {
  const { legend } = m
  const metrics = tableHtml(
    ['ID', 'Metric', 'Threshold', 'Measured by', 'Meaning'],
    legend.metrics.map(x => [
      `<span class="id" id="g-${e(x.id)}">${e(x.id)}</span>`,
      e(x.name),
      e(x.threshold),
      e(x.measuredBy),
      rich(x.description),
    ]),
  )
  const langs = Object.entries(m.thresholds)
  const limits = langs.length
    ? `<h3>Thresholds of this report</h3>` +
      tableHtml(
        ['Language', 'CQ-CC', 'CQ-FLOC', 'CQ-PARAM', 'CQ-NEST', 'CQ-LOC'],
        langs.map(([id, t]) => [
          e(legend.languages[id]?.name ?? id),
          ...[t.cc, t.floc, t.param, t.nest, t.loc].map(n => String(n)),
        ]),
      )
    : ''
  return (
    `<p>The direction, the ratchet, the levels and each metric. A metric ID on this page shows its meaning on hover.</p>` +
    fold('Show the glossary', glossaryBody(metrics, limits))
  )
}

function glossaryBody(metrics: string, limits: string): string {
  return (
    `<p><strong>Direction.</strong> <span class="q-pill q-up">▲ UP</span> the health went up by 1 or more. ` +
    `<span class="q-pill q-down">▼ DOWN</span> it went down by 1 or more. <span class="q-pill q-same">■ No change</span> it is the same. ` +
    `<span class="q-pill q-new">● NEW</span> new code: there is no health at the base to compare with.</p>` +
    `<p><strong>The health before and after.</strong> The health before is the mean of each function, at the base, of the product files that the change touches. ` +
    `The health after is the mean of each function, now, of the same files and of the new files. ` +
    `So one base and one set of changed files always give the same health before.</p>` +
    `<p><strong>A score of 0.</strong> A function at two times its limit and a function at ten times its limit have the same score: 0. ` +
    `So a split of a very large function into functions that are still above a limit moves the health only a little. The length of a file is not in the health: CQ-LOC reports it.</p>` +
    `<p><strong>The ratchet.</strong> A threshold applies to new or changed code only. A finding is a limit that the change broke or made worse.</p>` +
    `<p><strong>Levels.</strong> Important: the change breaks a limit or a rule. Nit: a small step down, or a finding of a linter rule from skillsaw that the config of the repo does not have. Good: a step up.</p>` +
    `<p><strong>Accepted.</strong> The team keeps the code as it is, and gives the reason. An accepted finding is not open, but its code stays in the health.</p>` +
    metrics +
    limits
  )
}

const EXEMPT_BY = {
  comment: 'A comment',
  framework: 'A framework signature',
  config: 'The config of the repo',
}

function notMeasured(m: Measurement): string {
  const { languages } = m.legend
  const notes = [...new Set(m.files.map(f => f.language))].flatMap(id => {
    const lang = languages[id]!
    const note = (ids: string, text: string) =>
      `<li><strong>${e(lang.name)}:</strong> ${ids}. ${e(text)}</li>`
    return [
      ...(lang.linterNote ? [note('CQ-BRANCH, CQ-SIMP', `${lang.linterNote}.`)] : []),
      ...(lang.couplingNote ? [note('CQ-COUP', lang.couplingNote)] : []),
    ]
  })
  const rows = m.notMeasured.map(
    n =>
      `<li><strong>${e(languages[n.language]?.name ?? n.language)}:</strong> ${e(n.metrics.join(', '))}. ${n.why ? `${e(n.why)}.` : `${e(n.tool)} is absent. Install: <code>${e(n.install ?? '')}</code>`}</li>`,
  )
  const noTool = m.noTool.length
    ? [
        `<li><strong>No tool reads this file type:</strong> ${m.noTool.map(f => `<code>${e(f)}</code>`).join(', ')}</li>`,
      ]
    : []
  const warnings = m.warnings.length
    ? `<div class="callout warn"><p><strong>Warnings.</strong> The numbers of this report are possibly not correct.</p><ul>${m.warnings.map(w => `<li>${e(w)}</li>`).join('')}</ul></div>`
    : ''
  if (!rows.length && !notes.length && !noTool.length) return warnings
  // A warning stays open: it is not optional.
  return (
    warnings +
    fold(
      'Show what was not measured',
      `<div class="callout warn"><p><strong>Not measured.</strong> A metric with no tool shows as n/a. It is not a failure.</p><ul>${[...rows, ...notes, ...noTool].join('')}</ul></div>`,
    )
  )
}

const commandsHtml = (review: Findings | undefined) =>
  review?.commands.length
    ? fold(
        'Show the commands of the review',
        `<ul>${review.commands.map(c => `<li><code>${e(c.command)}</code>: ${e(c.result)}</li>`).join('')}</ul>`,
      )
    : ''

const interviewHtml = (interview: Findings['interview']) =>
  interview.length
    ? fold(
        'Show the questions',
        tableHtml(
          ['Question', 'Answer', 'Source'],
          interview.map(q => [rich(q.question), rich(q.answer), rich(q.source)]),
          // The class of the interview record in each page kind: the base styles stack its rows on a phone.
          'interview',
        ),
      )
    : '<p>No interview record. The report used the default for each choice: the base that the CLI found and the thresholds of <code>.skillsaw/config.json</code>.</p>'

const changelogHtml = (runs: HistoryRun[]) =>
  runs
    .map(
      r =>
        // A short row: the index shows the newest one in a narrow cell, and the lead has the counts.
        `<tr><td>${e(r.date)}</td><td>${e(r.author)}</td><td>Measured <code>${e(r.head)}</code>: ${e(r.score === null ? 'no score' : `health ${r.score}`)}.</td></tr>`,
    )
    .join('\n')

/** What the template tokens of a report page become. */
export interface PageData {
  m: Measurement
  review: Findings | undefined
  findings: unknown[]
  runs: HistoryRun[]
  owner: string
  date: string
  counts: string
  health: string
}

/**
 * The exempt metrics: each function with a metric that is not in the health, and the reason.
 * The section shows them so that an exempt metric is never hidden.
 */
export function exemptSection(m: Measurement): string {
  if (!m.exemptions?.length) return ''
  const rows = m.exemptions.map(
    x =>
      `<tr><td><code>${e(x.file)}:${x.line}</code></td><td><code>${e(x.name)}</code></td><td>${e(x.id)}</td>` +
      `<td>${EXEMPT_BY[x.by]}</td><td>${e(x.reason)}</td></tr>`,
  )
  return (
    `<h3>Exempt metrics</h3>` +
    `<p>These metrics are not in the health and break no limit. A <code>skillsaw-exempt</code> comment or a signature that a framework sets makes a metric exempt.</p>` +
    `<table><thead><tr><th>Place</th><th>Function</th><th>Metric</th><th>Source</th><th>Reason</th></tr></thead><tbody>${rows.join('')}</tbody></table>`
  )
}

/** The colour and the word of each direction of the health. */
const DIRECTIONS: Record<Measurement['score']['direction'], { state: string; word: string }> = {
  UP: { state: 'up', word: 'UP' },
  DOWN: { state: 'down', word: 'DOWN' },
  SAME: { state: 'warn', word: 'No change' },
  NEW: { state: 'warn', word: 'New code' },
}

function trendLine(runs: HistoryRun[], after: number | null): string {
  const measured = runs.filter(r => r.score !== null).length
  const now = after === null ? '' : ` The health now is ${after}.`
  return `${plural(measured, 'run')} of this branch.${now}`
}

const couplingLine = (coupling: Measurement['coupling']) =>
  coupling
    ? `${plural(coupling.nodes.length, 'module')} and ${plural(coupling.edges.length, 'import')} in the graph.`
    : 'The coupling was not measured for this change.'

export function pageFill(d: PageData): Record<string, string> {
  const { m, review } = d
  // The cards and the glossary have the legend, and each finding has its fix: the data does not
  // repeat them.
  const { legend, ...rest } = m
  const shown = { ...rest, violations: m.violations.map(({ fix: _, ...v }) => v) }
  const { after, direction } = m.score
  const { state, word } = DIRECTIONS[direction]
  const lead = `${d.health.replace(':', '')}. ${d.counts} findings. Measured against ${m.base} at ${m.baseSha}.`
  const data = {
    schema: 1,
    m: shown,
    findings: d.findings,
    history: d.runs,
    healthy: legend.healthy,
  }
  return {
    TITLE: e(`Code quality: ${m.branch}`),
    LEAD: e(lead),
    STATE: state,
    STATUS: e(after === null ? 'Not measured' : `${word} · ${after}`),
    OWNER: e(d.owner),
    BRANCH: e(m.branch),
    BASE: e(`${m.base} (${m.baseSha})`),
    DATE: d.date,
    NOT_MEASURED: notMeasured(m) + exemptSection(m),
    COMMANDS: commandsHtml(review),
    TREND_LINE: e(trendLine(d.runs, after)),
    COUPLING_LINE: e(couplingLine(m.coupling)),
    GLOSSARY: glossary(m),
    TIPS: tips(m),
    INTERVIEW: interviewHtml(review?.interview ?? []),
    CHANGELOG: changelogHtml(d.runs),
    DATA: inlineJson(data),
  }
}
