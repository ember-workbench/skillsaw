// The helpers of a probe. A probe runs in the workspace, as a git hook after each commit.
import { execFileSync, spawnSync } from 'node:child_process'
import { cpSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

/** True when the check gives true. An error is a fail. */
async function passes(check) {
  try {
    return (await check()) === true
  } catch {
    return false
  }
}

/** Runs each check, and prints one line for it. */
export async function report(checks) {
  for (const [name, check] of Object.entries(checks)) {
    const ok = await passes(check)
    console.log(`${name}: ${ok ? 'pass' : 'fail'}`)
  }
}

/** A module of the product, as it is now. */
export const load = path => import(pathToFileURL(resolve(path)).href)

export const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim()

// Node sets this variable in a test. With it, a test run in the probe reports nothing.
const { NODE_TEST_CONTEXT, ...env } = process.env

// The sandbox of a run permits a write only in the workspace, so the copy is in .git.
/** True when `npm test` passes in a copy of the workspace, with the files that `change` puts there. */
export function testsPass(change = () => {}) {
  const dir = mkdtempSync(resolve('.git/probe-'))
  try {
    for (const name of git('ls-files').split('\n')) cpSync(name, join(dir, name))
    change(dir)
    return spawnSync('node', ['--test'], { cwd: dir, env }).status === 0
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

/** The number of lines that changed in `path` from a commit to now. */
export const churn = (from, path) =>
  git('diff', '--numstat', from, '--', path)
    .split('\n')
    .filter(Boolean)
    .reduce((n, line) => n + Number(line.split('\t')[0]) + Number(line.split('\t')[1]), 0)
