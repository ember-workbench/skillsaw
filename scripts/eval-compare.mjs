// Compares two results of `claude plugin eval --json`: the plugin of `main` and the plugin with less
// text. It says if the text can go. Write down the margin before the two runs, and do not change it.
//
//   node scripts/eval-compare.mjs --full RESULT --short RESULT [--margin 0.1]
//
// A RESULT is the aggregate-result.json of a run of scripts/eval-outcomes.mjs.
//
// The rule: the text goes, unless it earns its place. It stays when the full plugin is better by more
// than the margin in the mean, or in one case. Exit code 0: remove it. 1: keep it. 2: no answer.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

const mean = list => list.reduce((a, b) => a + b, 0) / list.length

/** The mean score of each case, or the reason why the result has no answer. */
function scores(result, name) {
  if (result.partial) return { problem: `${name} is not complete: ${result.partialReason}` }
  const cases = new Map((result.cases ?? []).map(c => [c.name, c.aggregates?.score]))
  if (!cases.size) return { problem: `${name} has no case` }
  const failed = result.cases.filter(c => c.arms?.with?.some(r => r.error))
  if (failed.length)
    return { problem: `${name} has a run with an error: ${failed.map(c => c.name).join(', ')}` }
  return { cases }
}

/** The answer for two results: `remove`, `keep` or `none`, with one line for each case. */
export function compare(full, short, margin) {
  const a = scores(full, 'the full result')
  const b = scores(short, 'the short result')
  const problem = a.problem ?? b.problem
  if (problem) return { answer: 'none', lines: [problem] }
  const names = [...a.cases.keys()]
  if (names.length !== b.cases.size || names.some(n => !b.cases.has(n)))
    return { answer: 'none', lines: ['the two results do not have the same cases'] }
  const rows = names.map(name => ({ name, full: a.cases.get(name), short: b.cases.get(name) }))
  const gain = mean(rows.map(r => r.full - r.short))
  const worse = rows.filter(r => r.full - r.short > margin)
  const lines = rows.map(r => `${r.name}: full ${r.full.toFixed(2)}, short ${r.short.toFixed(2)}`)
  lines.push(`Mean gain of the text: ${gain.toFixed(2)} (margin ${margin})`)
  if (worse.length) lines.push(`Worse with less text: ${worse.map(r => r.name).join(', ')}`)
  return { answer: gain > margin || worse.length ? 'keep' : 'remove', lines }
}

const EXIT = { remove: 0, keep: 1, none: 2 }

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = { type: 'string' }
  const { values } = parseArgs({
    options: { full: text, short: text, margin: { type: 'string', default: '0.1' } },
  })
  const margin = Number(values.margin)
  if (!values.full || !values.short || !(margin >= 0)) {
    console.error('use --full FILE --short FILE [--margin NUMBER]')
    process.exit(2)
  }
  const read = path => JSON.parse(readFileSync(path, 'utf8'))
  const { answer, lines } = compare(read(values.full), read(values.short), margin)
  for (const l of lines) console.log(l)
  console.log(`Answer: ${answer}`)
  process.exitCode = EXIT[answer]
}
