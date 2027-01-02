// Writes the GitHub review of each polish round of the example run, with the CLI of this repo.
//
//   pnpm build && node scripts/site-review-examples.mjs
//
// Input:  site/examples/pr/round-<n>.md, the round comments of the real run of 2026-12-02. They
//         have the format of that day: one table with all the findings.
// Output: site/examples/pr/round-<n>.record.json, the round record of the findings, and
//         site/examples/pr/round-<n>.review.json, what `polish review --out` writes from it: the
//         review body, one inline comment for each finding with a line, and the reply to each.
//         The quality report of the round in site/examples/skillsaw/quality/ also gets the
//         section of the round that `quality report --record` writes: the review links it.
//
// The run had no pull request. So the script makes a scratch git repo whose diff has the line of
// each finding, and the CLI puts each finding with a line in an inline comment. The commit dates
// of the scratch repo are fixed, so two runs give the same bytes.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'site/examples/pr')
const cli = join(root, 'packages/cli/dist/cli.js')

// The words of 2026-12-02 that the prose check of the current CLI refuses, and the STE words.
const STE = [
  [', thus this is not Critical', ', so this is not Critical'],
  ['reads well; the rule comes from', 'reads well. The rule comes from'],
  [
    'got the same five values in each call: the design, the graph,',
    'got the same five values in each call. The values are the design, the graph,',
  ],
  [
    'shows the constant name (`2024Orders`), not the table name that the caller gave.',
    'shows the constant name (`2024Orders`). It must show the table name that the caller gave.',
  ],
]

// The quality report of each round, published with the site.
const REPORT = n =>
  `https://ember-workbench.dev/skillsaw/examples/skillsaw/quality/2026-12-02-feat-design-skill-0${n + 1}/index.html`

const cells = row =>
  row
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/ \| /)
    .map(c => c.trim())

const sentence = text => {
  const t = text.trim().replace(/\.$/, '')
  return `${t.charAt(0).toUpperCase()}${t.slice(1)}.`
}

// The rounds of 2026-12-02 are older than the proof of a finding, so no record has one.
const NO_PROOF = { proof: { unproven: 'This round is older than the proof of a finding.' } }
const needsProof = (pass, severity) => severity !== 'Nit' && /review$/.test(pass)

function finding(row) {
  const [, pass, severity, location, text, remediation, state] = cells(row)
  const [, file, line] = /^`([^`:]+)(?::(\d+))?`$/.exec(location)
  let f = {
    pass,
    severity,
    file,
    ...(line ? { line: Number(line) } : {}),
    finding: text,
    ...(needsProof(pass, severity) ? NO_PROOF : {}),
  }
  const fixed = /^Fixed in `([0-9a-f]+)`(, in part)?$/.exec(state)
  if (fixed) {
    const part = fixed[2] ? ' The fix is in part.' : ''
    return { ...f, remediation: `${remediation}${part}`, state: 'fixed', sha: fixed[1] }
  }
  const open = /^Not fixed: (.*)$/.exec(state)
  if (!open) throw new Error(`no state in: ${state}`)
  return { ...f, remediation, state: 'not-fixed', reason: sentence(open[1]) }
}

function gates(md) {
  const text = /^Gates: ([\s\S]*?)\n\n/m.exec(md)[1].replace(/\n/g, ' ')
  const out = [...text.matchAll(/`([^`]+)` (passed|failed)\./g)].map(m => ({
    command: m[1],
    result: m[2],
  }))
  const unit =
    /Unit tests of the two changed packages \(`([^`]+)`[^)]*\): (\d+ passed, \d+ failed)/.exec(text)
  if (unit) out.push({ command: `${unit[1]} (the two changed packages)`, result: unit[2] })
  return out
}

function record(md, n) {
  const [, round, rounds, level] = /^### Polish round (\d+) of (\d+) \(level: (\w+)\)/.exec(md)
  const [, commit, before, after] =
    /Commit: `([0-9a-f]+)`\. Quality score: (\d+) before, (\d+) after/.exec(md)
  return {
    round: Number(round),
    rounds: Number(rounds),
    level,
    commit,
    head: '',
    score: { before: Number(before), after: Number(after) },
    gates: gates(md),
    report: REPORT(n),
    notes: [
      'The findings and the fixes are from the real round of 2026-12-02. The current CLI wrote this review from them.',
    ],
    guides: [],
    findings: md
      .split('\n')
      .filter(l => /^\| \d+ \|/.test(l))
      .map(finding),
  }
}

function git(cwd, ...args) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'skillsaw example',
      GIT_AUTHOR_EMAIL: 'example@example.com',
      GIT_COMMITTER_NAME: 'skillsaw example',
      GIT_COMMITTER_EMAIL: 'example@example.com',
      GIT_AUTHOR_DATE: '2026-12-02T12:00:00Z',
      GIT_COMMITTER_DATE: '2026-12-02T12:00:00Z',
    },
  })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

/** A scratch repo whose diff from its base adds each line of each file of the findings. */
function scratch(findings) {
  const repo = mkdtempSync(join(tmpdir(), 'skillsaw-review-'))
  git(repo, 'init', '-q', '-b', 'main')
  writeFileSync(join(repo, 'README.md'), 'The scratch repo of the site review examples.\n')
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'base')
  const base = git(repo, 'rev-parse', 'HEAD')
  const last = new Map()
  for (const f of findings) last.set(f.file, Math.max(last.get(f.file) ?? 1, f.line ?? 1))
  for (const [file, n] of last) {
    mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, file), Array.from({ length: n }, (_, i) => `line ${i + 1}\n`).join(''))
  }
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', 'head')
  return { repo, base, head: git(repo, 'rev-parse', 'HEAD') }
}

const ROUND = /[ \t]*<section id="round">[\s\S]*?<\/section>\n*/

/**
 * Puts the section of the round into the example report that the review links. The scratch repo
 * gives the section only: the rest of the example report is the page of the real run.
 */
function addRoundSection(r, recordPath, repo, base) {
  const out = join(repo, 'report')
  const run = spawnSync(
    'node',
    [cli, 'quality', 'report', '--base', base, '--record', recordPath, '--out', out],
    { cwd: repo, encoding: 'utf8' },
  )
  if (run.status !== 0)
    throw new Error(`quality report, round ${r.round}:\n${run.stdout}${run.stderr}`)
  const section = ROUND.exec(readFileSync(join(out, 'index.html'), 'utf8'))
  if (!section) throw new Error(`quality report, round ${r.round}: the page has no round section`)
  const page = join(root, 'site', r.report.slice('https://ember-workbench.dev/skillsaw/'.length))
  const html = readFileSync(page, 'utf8').replace(ROUND, '')
  const trend = html.indexOf('<section id="trend">')
  if (trend < 0) throw new Error(`${page}: no history section`)
  const at = html.lastIndexOf('\n', trend) + 1
  writeFileSync(page, `${html.slice(0, at)}  ${section[0].trim()}\n\n${html.slice(at)}`)
}

for (const n of [1, 2]) {
  let md = readFileSync(join(dir, `round-${n}.md`), 'utf8')
  for (const [from, to] of STE) md = md.replace(from, to)
  const r = record(md, n)
  const { repo, base, head } = scratch(r.findings)
  r.head = head
  const recordPath = join(dir, `round-${n}.record.json`)
  writeFileSync(recordPath, `${JSON.stringify(r, null, 2)}\n`)
  const out = join(repo, 'review.json')
  const run = spawnSync(
    'node',
    [cli, 'polish', 'review', '--record', recordPath, '--base', base, '--out', out],
    { cwd: repo, encoding: 'utf8' },
  )
  if (run.status !== 0) throw new Error(`polish review, round ${n}:\n${run.stdout}${run.stderr}`)
  writeFileSync(join(dir, `round-${n}.review.json`), readFileSync(out, 'utf8'))
  addRoundSection(r, recordPath, repo, base)
  rmSync(repo, { recursive: true, force: true })
  console.log(`round ${n}: ${r.findings.length} findings, review written`)
}
