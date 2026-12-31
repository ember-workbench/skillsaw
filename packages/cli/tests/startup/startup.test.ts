// Each skill and each hook starts the CLI many times, so the start must stay small.
import { execFileSync, spawnSync } from 'node:child_process'
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'

const PKG = resolve(import.meta.dirname, '../..')
const bin = join(PKG, JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')).bin.skillsaw)

/** True when a source file is newer than the built entry, or when the entry is not there. */
function isStale(): boolean {
  if (!existsSync(bin)) return true
  const built = statSync(bin).mtimeMs
  return readdirSync(join(PKG, 'src'), { recursive: true, encoding: 'utf8' }).some(
    file => statSync(join(PKG, 'src', file)).mtimeMs > built,
  )
}

beforeAll(() => {
  // The entry is a built file. With an old build, these tests would check the code of that build.
  if (isStale()) execFileSync('npx', ['tsup'], { cwd: PKG, stdio: 'ignore' })
}, 60_000)

const start = (args: string[], env: Record<string, string> = {}) =>
  spawnSync(process.execPath, [bin, ...args], {
    encoding: 'utf8',
    cwd: PKG,
    env: { ...process.env, ...env },
  })

describe('the entry of the CLI', () => {
  it('runs a command, with its exit code', () => {
    expect(start(['help']).stdout).toContain('skillsaw <command> [arguments]')
    expect(start(['help']).status).toBe(0)
    const bad = start(['no-such-command'])
    expect([bad.status, bad.stderr.trim()]).toEqual([
      2,
      'error: skillsaw has no command "no-such-command". Run `skillsaw help`.',
    ])
  })

  it('does not load the highlighter for a command that shows no code', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skillsaw-start-'))
    const hook = join(dir, 'hook.mjs')
    writeFileSync(
      hook,
      `import { registerHooks } from 'node:module'
registerHooks?.({ load(url, context, next) {
  if (url.includes('/shiki/') || url.includes('/@shikijs/')) console.error('LOADED ' + url)
  return next(url, context)
} })`,
    )
    const r = start(['help'], { NODE_OPTIONS: `--import=${hook}` })
    expect(r.status).toBe(0)
    expect(r.stderr).not.toContain('LOADED')
  })

  it('keeps the compiled code for the next start', () => {
    const tmp = mkdtempSync(join(tmpdir(), 'skillsaw-cache-'))
    const { status } = start(['help'], { TMPDIR: tmp, TMP: tmp, TEMP: tmp, NODE_COMPILE_CACHE: '' })
    expect(status).toBe(0)
    expect(readdirSync(tmp)).toEqual(['node-compile-cache'])
  })
})
