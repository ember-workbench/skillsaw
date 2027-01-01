import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { publishArgs, versionProblem } from './analysis-release.mjs'

const ROOT = join(import.meta.dirname, '..')
const read = path => readFileSync(join(ROOT, path), 'utf8')

/** A repo with one commit for each set of files. */
function repo(...commits) {
  const root = mkdtempSync(join(tmpdir(), 'analysis-release-'))
  const git = (...args) =>
    execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.com', ...args], {
      cwd: root,
    })
  git('init', '-q')
  for (const files of commits) {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(join(root, path)), { recursive: true })
      writeFileSync(join(root, path), text)
    }
    git('add', '-A')
    git('commit', '-qm', 'x')
  }
  return root
}
const pkg = version => ({ 'analysis/package.json': JSON.stringify({ version }) })

describe('the version of the analysis', () => {
  const old = { ...pkg('1.2.9'), 'analysis/src/a.ts': 'a' }

  it('must go up with a change of the code, the metrics or a guide', () => {
    const paths = [
      'src/a.ts',
      'assets/metrics.json',
      'assets/review-guides/go.md',
      'tsup.config.ts',
    ]
    for (const path of paths) {
      const change = { [`analysis/${path}`]: 'b' }
      assert.match(versionProblem(repo(old, change), 'HEAD^1'), /has the version 1\.2\.9/, path)
      assert.match(versionProblem(repo(old, { ...change, ...pkg('1.2.8') }), 'HEAD^1'), /1\.2\.8/)
      assert.equal(versionProblem(repo(old, { ...change, ...pkg('1.2.10') }), 'HEAD^1'), null)
    }
  })

  it('must go up with a change of only the package file: it says which files ship', () => {
    const files = { 'analysis/package.json': '{"version":"1.2.9","files":["dist"]}' }
    assert.match(versionProblem(repo(old, files), 'HEAD^1'), /1\.2\.9/)
  })

  it('can stay the same with a change of only a test, or of another folder', () => {
    const change = { 'analysis/tests/a.test.ts': 'b', 'packages/cli/src/a.ts': 'b' }
    assert.equal(versionProblem(repo(old, change), 'HEAD^1'), null)
  })

  it('can have each value in the change that adds the package', () => {
    assert.equal(versionProblem(repo({ 'README.md': 'a' }, old), 'HEAD^1'), null)
  })
})

describe('the release of the analysis', () => {
  it('moves the tag of the contract, and gives provenance only in GitHub Actions', () => {
    const args = ['publish', 'a.tgz', '--access', 'public', '--tag', 'stable-1']
    assert.deepEqual(publishArgs('a.tgz', {}), args)
    assert.deepEqual(publishArgs('a.tgz', { GITHUB_ACTIONS: 'true' }), [...args, '--provenance'])
  })

  it('is not in packages/, and changesets does not version it', () => {
    const { name, private: isPrivate, repository } = JSON.parse(read('analysis/package.json'))
    // npm compares it with the repo of the workflow, for the provenance.
    assert.equal(repository.url, 'git+https://github.com/ember-workbench/skillsaw.git')
    assert.equal(isPrivate, undefined)
    const packages = readdirSync(join(ROOT, 'packages'))
    for (const dir of packages)
      assert.notEqual(JSON.parse(read(`packages/${dir}/package.json`)).name, name)
    const config = JSON.parse(read('.changeset/config.json'))
    assert.deepEqual([config.ignore, config.fixed], [[name], []])
    // Changesets refuses a real dependency on a package that it ignores. The CLI bundles it.
    const cli = JSON.parse(read('packages/cli/package.json'))
    assert.equal(cli.dependencies[name], undefined)
    assert.equal(cli.devDependencies[name], 'workspace:*')
  })

  it('has a workflow that tests the package before it publishes it', () => {
    const [, test, npm] = read('.github/workflows/release-analysis.yml').split(
      /^ {2}(?:test|npm):$/m,
    )
    assert.match(test, /run test\n[^]*analysis-release\.mjs smoke/)
    // The token that can publish is not in the job that runs the tests.
    assert.doesNotMatch(test, /id-token/)
    assert.match(npm, /needs: test\n[^]*id-token: write[^]*analysis-release\.mjs publish/)
    assert.match(read('.github/workflows/ci.yml'), /analysis-release\.mjs version "\$BASE"/)
  })
})
