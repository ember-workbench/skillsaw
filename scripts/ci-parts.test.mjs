// ci.yml runs the tests in parts: the unit project, and each shard of the browser project. A test
// file that is in no part would not run in CI, and no job would fail. So the parts must have each
// test file of the package one time.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const cli = join(root, 'packages/cli')
const read = path => readFileSync(join(root, path), 'utf8')
const ci = read('.github/workflows/ci.yml')
const { scripts } = JSON.parse(read('packages/cli/package.json'))

/** The commands of ci.yml that run a script of the CLI package, with each value of the shard. */
const parts = [...ci.matchAll(/- run: pnpm --filter @skillsaw\/cli (test:\w+)(.*)$/gm)].flatMap(
  ([, script, flags]) => {
    const command = scripts[script]
    assert.ok(command?.startsWith('vitest run '), `${script} runs vitest`)
    const args = command.replace('vitest run ', '').split(' ')
    if (!flags) return [args]
    const count = /^ --shard=\$\{\{ matrix\.shard \}\}\/(\d+)$/.exec(flags)?.[1]
    assert.ok(count, `the flags of ${script} are one shard:${flags}`)
    const shards = JSON.parse(/^ +shard: (\[.*\])$/m.exec(ci)[1])
    assert.deepEqual(
      shards,
      Array.from({ length: Number(count) }, (_, i) => i + 1),
      'the matrix has each shard',
    )
    return shards.map(shard => [...args, `--shard=${shard}/${count}`])
  },
)

/** The test files that vitest runs with these arguments. */
function filesOf(args) {
  const out = join(mkdtempSync(join(tmpdir(), 'skillsaw-parts-')), 'files.json')
  const vitest = join(cli, '../../node_modules/vitest/vitest.mjs')
  execFileSync(process.execPath, [vitest, 'list', '--filesOnly', `--json=${out}`, ...args], {
    cwd: cli,
    stdio: 'ignore',
  })
  return JSON.parse(readFileSync(out, 'utf8')).map(({ file }) => relative(cli, file))
}

test('the parts of CI have each test file one time', () => {
  assert.ok(parts.length > 2, 'ci.yml has the unit project and the shards')
  const all = readdirSync(join(cli, 'tests'), { recursive: true })
    .filter(file => file.endsWith('.test.ts'))
    .map(file => join('tests', file))
  assert.ok(all.length > 100)
  assert.deepEqual(parts.flatMap(filesOf).sort(), all.sort())
})

test('the unit job also runs each test file of the analysis', () => {
  const [, job] = /^ {2}unit-tests:\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/m.exec(ci)
  assert.match(job, /^ +- run: pnpm --filter @skillsaw\/analysis test$/m)
  assert.equal(JSON.parse(read('analysis/package.json')).scripts.test, 'vitest run')
})

test('the job with the name of the full run fails unless each part passed', () => {
  const [, job] = /^ {2}test:\n([\s\S]*?)(?=^ {2}[\w-]+:\n)/m.exec(ci)
  assert.match(job, /^ {4}name: unit \(node \$\{\{ matrix\.node \}\}\)$/m)
  assert.match(job, /^ {4}needs: \[unit-tests, browser-tests\]$/m)
  assert.match(job, /^ {4}if: always\(\) && github\.event\.pull_request\.draft != true$/m)
  for (const part of ['unit-tests', 'browser-tests'])
    assert.ok(job.includes(`needs.${part}.result`), part)
})
