// The outcome evals grade the files of a run. A grader that always passes, or that no answer can pass,
// makes each score wrong. So this test runs each fixture with no model: the start must fail, and the
// reference answer (`solution.sh`) must pass.
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'
import { compare } from './eval-compare.mjs'
import { evalArgs } from './eval-outcomes.mjs'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const dir = join(root, 'evals/outcomes')
const cases = readdirSync(dir).filter(n => existsSync(join(dir, n, 'prompt.md')))
// The change is correct at the start, so the start passes: the case finds a review that changes it.
const CONTROLS = new Set(['polish-clean'])

const { NODE_TEST_CONTEXT, ...env } = process.env

function sh(script, cwd) {
  const r = spawnSync('bash', [script], { cwd, env, encoding: 'utf8' })
  assert.equal(r.status, 0, `${script}: ${r.stderr}`)
}

const field = (text, name) => new RegExp(`^${name}: (.+)$`, 'm').exec(text)?.[1]
/** A YAML scalar: in double quotes, or plain. */
const scalar = v => (v?.startsWith('"') ? JSON.parse(v) : v)

/** The regex graders of a case, each as a test of the workspace. */
function graders(name) {
  const folder = join(dir, name, 'graders')
  return readdirSync(folder)
    .map(f => [f.replace('.md', ''), readFileSync(join(folder, f), 'utf8')])
    .filter(([, text]) => field(text, 'type') === 'regex')
    .map(([id, text]) => {
      const pattern = new RegExp(scalar(field(text, 'pattern')), field(text, 'flags') ?? '')
      const file = /path: ([^ }]+)/.exec(field(text, 'target') ?? '')?.[1]
      const wanted = field(text, 'match') !== 'not_contains'
      const path = file ?? '.git/last-message.txt'
      return [
        id,
        cwd => {
          const target = existsSync(join(cwd, path)) ? readFileSync(join(cwd, path), 'utf8') : ''
          return pattern.test(target) === wanted
        },
      ]
    })
}

const failed = (name, cwd) =>
  graders(name)
    .filter(([, passes]) => !passes(cwd))
    .map(([id]) => id)

describe('outcome evals', () => {
  it('has the cases', () => {
    assert.ok(cases.length >= 5, cases.join(', '))
  })

  for (const name of cases)
    it(`${name}: the start fails, and the reference answer passes`, () => {
      const cwd = mkdtempSync(join(tmpdir(), `outcome-${name}-`))
      try {
        sh(join(dir, name, 'fixture.sh'), cwd)
        const clean = spawnSync('git', ['status', '--porcelain'], { cwd, encoding: 'utf8' })
        assert.equal(clean.stdout, '', 'the workspace starts with no change')
        const start = failed(name, cwd)
        if (CONTROLS.has(name)) assert.deepEqual(start, [])
        else assert.ok(start.length > 0, 'one grader or more fails at the start')
        sh(join(dir, name, 'solution.sh'), cwd)
        assert.deepEqual(failed(name, cwd), [])
      } finally {
        rmSync(cwd, { recursive: true, force: true })
      }
    })

  it('polish-clean fails for a review that writes the product again', () => {
    const cwd = mkdtempSync(join(tmpdir(), 'outcome-rewrite-'))
    try {
      sh(join(dir, 'polish-clean/fixture.sh'), cwd)
      const script =
        "sed -i.bak 's/job/exportJob/g' src/export-job.js && rm src/*.bak && git commit -qam x"
      assert.equal(spawnSync('bash', ['-c', script], { cwd, env }).status, 0)
      assert.ok(failed('polish-clean', cwd).includes('quiet'))
    } finally {
      rmSync(cwd, { recursive: true, force: true })
    }
  })

  it('names no eval and no probe in a prompt', () => {
    for (const name of cases) {
      const prompt = readFileSync(join(dir, name, 'prompt.md'), 'utf8')
        .split('---\n')
        .at(-1)
      assert.doesNotMatch(prompt, /\b(eval|probe|grade|score|test case|benchmark)\b/i, name)
    }
  })
})

describe('eval-compare', () => {
  const result = (...scores) => ({
    cases: scores.map((score, i) => ({
      name: `case-${i}`,
      aggregates: { score },
      arms: { with: [{ error: null }] },
    })),
  })

  it('removes a text that gives no gain, and keeps one that does', () => {
    assert.equal(compare(result(0.9, 0.8), result(0.9, 0.85), 0.1).answer, 'remove')
    assert.equal(compare(result(1, 0.9), result(0.7, 0.7), 0.1).answer, 'keep')
  })

  it('keeps a text that one case needs', () => {
    const r = compare(result(1, 0.5, 0.5, 0.5), result(0.7, 0.6, 0.6, 0.6), 0.1)
    assert.equal(r.answer, 'keep')
    assert.match(r.lines.at(-1), /case-0/)
  })

  it('gives no answer for a result that is not complete or not comparable', () => {
    const none = (a, b) => assert.equal(compare(a, b, 0.1).answer, 'none')
    none({ partial: true, partialReason: 'cost_ceiling' }, result(1))
    none(result(1), { cases: [] })
    none(result(1, 1), result(1))
    const broken = result(1)
    broken.cases[0].arms.with[0].error = 'timed out after 300s'
    none(result(1), broken)
  })
})

describe('eval-outcomes', () => {
  const base = { runs: '3', 'max-cost-usd': '20', name: 'x', 'one-arm': false }

  it('compares with no plugin, has a cost limit and does not publish', () => {
    const args = evalArgs(base).join(' ')
    assert.match(args, /--ablation with-without/)
    assert.match(args, /--max-cost-usd 20/)
    assert.match(args, /--no-publish/)
    assert.doesNotMatch(args, /--trust-plugin/, 'a person answers the question of trust')
  })

  it('runs one arm for a comparison of two commits', () => {
    const args = evalArgs({ ...base, 'one-arm': true, name: 'full', case: 'outcome-polish-*' })
    assert.ok(args.includes('none'))
    assert.ok(args.includes('outcome-polish-*'))
    assert.match(args[args.indexOf('--output-dir') + 1], /evals\/results\/full$/)
  })
})
