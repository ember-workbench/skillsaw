// The measurement as text for a terminal.
import type { Measurement } from './measure'

/** One line for the health and its direction. */
export function healthLine(s: Measurement['score']): string {
  if (s.after === null) return 'Health: not measured'
  if (s.before === null) return `Health: ${s.after} (${s.direction}, new code only)`
  return `Health: ${s.before === s.after ? s.after : `${s.before} → ${s.after}`} (${s.direction})`
}

/** The note on a finding of a linter rule that skillsaw adds to the config of the repo. */
export const OWN_RULE = 'a skillsaw rule that the repo config does not set'

const LIZARD_KEYS = ['cc', 'floc', 'param', 'nest', 'loc'] as const
const HEAD_ROW = [
  'File',
  'Direction',
  'Health',
  'CC',
  'Lines',
  'Params',
  'Nesting',
  'File lines',
  'Instability',
]

const show = (base: number | null | undefined, head: number | null) =>
  head === null
    ? 'n/a'
    : base === null || base === undefined || base === head
      ? String(head)
      : `${base}→${head}`

/** One row for each measured file, in columns of the same width. */
function fileRows(m: Measurement): string[] {
  if (!m.files.length) return ['No changed file of a language that skillsaw measures.']
  const rows = [
    HEAD_ROW,
    ...m.files.map(f => [
      f.path,
      f.direction,
      show(f.health.before, f.health.after),
      ...([...LIZARD_KEYS, 'instability'] as const).map(k => show(f.base?.[k], f.head[k])),
    ]),
  ]
  const widths = HEAD_ROW.map((_, i) => Math.max(...rows.map(r => r[i]!.length)))
  return rows.map(r =>
    r
      .map((c, i) => c.padEnd(widths[i]!))
      .join('  ')
      .trimEnd(),
  )
}

/**
 * The count of the broken limits with the count for each metric ID, then one line for each.
 * A limit can break with no number in the table: a linter finding has no column, and a table
 * with no lizard value shows "n/a". The note says so, because the count is then hard to read.
 */
function brokenLines(m: Measurement): string[] {
  if (!m.violations.length) return ['Limits broken: 0']
  const counts = new Map<string, number>()
  for (const v of m.violations) counts.set(v.id, (counts.get(v.id) ?? 0) + 1)
  const ids = [...counts].map(([id, n]) => `${id} ${n}`).join(', ')
  const noNumbers = m.files.every(f => LIZARD_KEYS.every(k => f.head[k] === null))
  const note = [
    '  The table has no number for these limits: lizard gave no value, and the table has no column for a linter finding.',
    '  Each line below is one broken limit, from the linter or the dependency tool.',
  ]
  return [
    `Limits broken: ${m.violations.length} (${ids})`,
    ...(noNumbers ? note : []),
    ...m.violations.map(
      v =>
        `  ${v.id} ${v.file}${v.line ? `:${v.line}` : ''} ${v.measured}${v.skillsawRule ? ` (${OWN_RULE})` : ''}`,
    ),
  ]
}

/** The metrics and the files that have no value, each with its cause. */
function notMeasuredLines(m: Measurement): string[] {
  const other = m.skipped.length - m.noTool.length
  const files = `${m.noTool.length} ${m.noTool.length === 1 ? 'file' : 'files'}`
  return [
    ...m.notMeasured.map(
      n =>
        `Not measured (${n.language}): ${n.metrics.join(', ')}. ${n.why ?? `${n.tool} is absent. Install: ${n.install}`}`,
    ),
    ...(m.noTool.length ? [`Not measured: no tool reads this file type (${files}):`] : []),
    ...m.noTool.map(f => `  ${f}`),
    ...(other ? [`Not source code: ${other} changed file(s).`] : []),
  ]
}

/** The count of the exempt metrics, then one line for each, with its source and its reason. */
function exemptLines(m: Measurement): string[] {
  if (!m.exemptions.length) return []
  return [
    `Exempt: ${m.exemptions.length}`,
    ...m.exemptions.map(x => `  ${x.file}:${x.line} ${x.name} ${x.id} (${x.by}): ${x.reason}`),
  ]
}

/** The measurement as a text table, for a terminal. The first line names the base. */
export function table(m: Measurement): string[] {
  const title = `Quality of ${m.branch} against ${m.base} (${m.baseSha})`
  if (!m.files.length && !m.skipped.length) {
    const atHead =
      'The base is the commit of HEAD, and the work tree has no change. ' +
      'To measure the commits before HEAD, give an older base with --base, for example --base HEAD~1.'
    return [
      title,
      `Nothing changed: no file is different from the base ${m.base} (${m.baseSha}).`,
      ...(m.baseSha === m.head ? [atHead] : []),
    ]
  }
  return [
    title,
    healthLine(m.score),
    ...m.warnings.map(w => `Warning: ${w}`),
    '',
    ...fileRows(m),
    '',
    ...brokenLines(m),
    ...exemptLines(m),
    ...notMeasuredLines(m),
  ]
}
