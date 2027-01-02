// Runs the outcome evals (evals/outcomes/) on the plugin of one commit. Each run is a paid model call.
//
//   pnpm build && node scripts/eval-outcomes.mjs [--ref HEAD] [--runs 3] [--case GLOB]
//                                                [--one-arm] [--name NAME] [--max-cost-usd 20]
//
// It makes a clean worktree of the commit, because `claude plugin eval` does not start in a checkout
// with a large node_modules. The cases and the CLI copy come from this checkout, so two commits get
// the same cases. With no --one-arm, each case also runs with no plugin, and the report has the gain.
//
// Run it in a terminal: Claude Code asks one time for each run if you trust the plugin of that commit.
// The result is in evals/results/<name>/aggregate-result.json.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'
import { writeEvalCli } from './eval-cli.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')

/** The arguments of `claude plugin eval` for the outcome cases. */
export function evalArgs(o) {
  return [
    ...['plugin', 'eval', '.', '--tag', 'outcome'],
    ...['--ablation', o['one-arm'] ? 'none' : 'with-without'],
    ...['--runs', o.runs, '-j', '4', '--max-cost-usd', o['max-cost-usd']],
    ...['--scaffold', '--allow-tools', 'Bash', 'Write', 'Edit'],
    ...['--threshold', '0', '--no-publish', '--output-dir', join(root, 'evals/results', o.name)],
    ...(o.case ? ['--case', o.case] : []),
  ]
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const text = d => ({ type: 'string', ...(d ? { default: d } : {}) })
  const { values } = parseArgs({
    options: {
      ref: text('HEAD'),
      runs: text('3'),
      case: text(),
      name: text(),
      'max-cost-usd': text('20'),
      'one-arm': { type: 'boolean', default: false },
    },
  })
  const git = (...args) => spawnSync('git', ['-C', root, ...args], { encoding: 'utf8' })
  const sha = git('rev-parse', '--verify', '--short', `${values.ref}^{commit}`).stdout.trim()
  if (!sha) {
    console.error(`${values.ref} is not a commit of this repo`)
    process.exit(2)
  }
  const dir = join(mkdtempSync(join(tmpdir(), 'skillsaw-eval-')), 'plugin')
  try {
    const made = git('worktree', 'add', '--detach', dir, sha)
    if (made.status !== 0) throw new Error(made.stderr)
    rmSync(join(dir, 'evals/outcomes'), { recursive: true, force: true })
    cpSync(join(root, 'evals/outcomes'), join(dir, 'evals/outcomes'), { recursive: true })
    await writeEvalCli(join(dir, 'evals/outcomes/lib/cli'))
    const name = values.name ?? `${new Date().toISOString().replace(/[:.]/g, '-')}-${sha}`
    const r = spawnSync('claude', evalArgs({ ...values, name }), { cwd: dir, stdio: 'inherit' })
    process.exitCode = r.status ?? 1
  } finally {
    git('worktree', 'remove', '--force', dir)
  }
}
