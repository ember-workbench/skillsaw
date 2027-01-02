// The release of @skillsaw/analysis. It has its own version, so the release kit does not publish it.
//
//   node scripts/analysis-release.mjs version <base>  fail when the package changed and its version did not go up
//   node scripts/analysis-release.mjs smoke           pack it, install it in an empty folder, and use it
//   node scripts/analysis-release.mjs publish         publish the version, when npm does not have it
//
// The publish moves the npm tag `stable-1`. The number is the contract with skillsaw. To take a release
// back, move the tag from your own terminal: `npm dist-tag add @skillsaw/analysis@<version> stable-1`.
import { execFileSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const ROOT = join(import.meta.dirname, '..')
const NAME = '@skillsaw/analysis'
const TAG = 'stable-1'

const numbers = version => version.split('.').map(Number)
/** True when version `a` is higher than version `b`. */
function isHigher(a, b) {
  const [x, y] = [numbers(a), numbers(b)]
  const i = x.findIndex((n, at) => n !== y[at])
  return i >= 0 && x[i] > y[i]
}

/** Why the version of the package is not correct for the change since `base`, or null. */
export function versionProblem(root, base) {
  const git = (...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', stdio: 'pipe' })
  const tests = ['tests', 'vitest.config.ts', 'tsconfig.check.json', 'stryker.config.json']
  const shipped = ['analysis', ...tests.map(path => `:(exclude)analysis/${path}`)]
  if (!git('diff', '--name-only', base, 'HEAD', '--', ...shipped)) return null
  if (!git('ls-tree', '--name-only', base, 'analysis/package.json')) return null
  const versionAt = ref => JSON.parse(git('show', `${ref}:analysis/package.json`)).version
  const [now, before] = [versionAt('HEAD'), versionAt(base)]
  if (isHigher(now, before)) return null
  return `${NAME} changed, but it has the version ${now} (before: ${before}). Give it a higher version in analysis/package.json, or the change does not reach a user.`
}

/** The arguments of `npm publish`. Only GitHub Actions can give the provenance. */
export const publishArgs = (file, env) => [
  ...['publish', file, '--access', 'public', '--tag', TAG],
  ...(env.GITHUB_ACTIONS ? ['--provenance'] : []),
]

const run = (cmd, args, cwd) => execFileSync(cmd, args, { cwd, stdio: 'inherit' })

/** Packs the package into a new folder, and gives the path of the file. */
function pack() {
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw-analysis-'))
  run('pnpm', ['pack', '--pack-destination', dir], join(ROOT, 'analysis'))
  return join(dir, readdirSync(dir)[0])
}

const SMOKE = `
import assert from 'node:assert/strict'
import { guidesFor, loadSpec, measure, pluginHome } from '${NAME}'
assert.ok(loadSpec().metrics.length > 0)
const m = measure(process.cwd(), { base: 'HEAD' })
assert.deepEqual(m.files.map(f => f.path), ['a.py'])
const guides = guidesFor(process.cwd(), ['a.py'], { plugin: pluginHome() })
assert.deepEqual(guides.map(g => g.guide.name), ['python'])
`

/** Uses the packed package in an empty repo: a file that is missing from the package fails here. */
function smoke() {
  const file = pack()
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw-smoke-'))
  const git = (...args) =>
    run('git', ['-c', 'user.name=smoke', '-c', 'user.email=smoke@example.com', ...args], dir)
  writeFileSync(join(dir, 'package.json'), '{"private":true}')
  writeFileSync(join(dir, '.gitignore'), 'node_modules\npackage*.json\nsmoke.mjs\n')
  writeFileSync(join(dir, 'smoke.mjs'), SMOKE)
  run('npm', ['install', '--no-audit', '--no-fund', file], dir)
  writeFileSync(join(dir, 'a.py'), 'a = 1\n')
  git('init', '-q')
  git('add', '-A')
  git('commit', '-qm', 'smoke')
  writeFileSync(join(dir, 'a.py'), 'a = 2\n')
  run('node', ['smoke.mjs'], dir)
  console.log(`${NAME}: the packed package works`)
}

/** Asks the registry directly: `npm view` can answer from a cache. */
async function onNpm(version) {
  const r = await fetch(`https://registry.npmjs.org/${encodeURIComponent(NAME)}`)
  if (r.status === 404) return false
  if (!r.ok) throw new Error(`npm gave the status ${r.status}`)
  return version in (await r.json()).versions
}

async function publish() {
  const { version } = JSON.parse(readFileSync(join(ROOT, 'analysis/package.json'), 'utf8'))
  if (await onNpm(version)) return console.log(`${NAME}@${version} is on npm`)
  run('npm', publishArgs(pack(), process.env), ROOT)
}

async function main([action, base]) {
  if (action === 'smoke') return smoke()
  if (action === 'publish') return publish()
  if (action !== 'version' || !base) throw new Error('use version <base>, smoke or publish')
  const problem = versionProblem(ROOT, base)
  if (problem) throw new Error(problem)
}

if (import.meta.url === pathToFileURL(process.argv[1]).href)
  await main(process.argv.slice(2)).catch(e => {
    console.error(`error: ${e.message}`)
    process.exit(1)
  })
