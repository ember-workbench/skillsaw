import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import type { AppDeps } from '../../src/polish/app'
import type { Exec } from '../../src/polish/exec'
import { DIFF, fakeExec, fakeFetch, record, type Call } from './helpers'

type Answer = ReturnType<Parameters<typeof fakeExec>[0]>

function repo(files: Record<string, unknown> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'polish-edges-'))
  for (const [name, data] of Object.entries({ 'round.json': record(), ...files }))
    writeFileSync(join(root, name), JSON.stringify(data))
  return root
}

/** git and gh of acme/widget. `over` gives an answer of its own to a call. */
const remote = (over: (c: Call, text: string) => Answer = () => undefined) =>
  fakeExec(c => {
    const o = over(c, c.args.join(' '))
    if (o) return o
    if (c.args.includes('get-url')) return { stdout: 'git@github.com:acme/widget.git\n' }
    return c.args.includes('diff') ? { stdout: DIFF } : undefined
  })

async function run(argv: string[], exec: Exec, root = repo(), over: Partial<AppDeps> = {}) {
  const deps = {
    fetch: fakeFetch().fetch,
    env: {},
    home: mkdtempSync(join(tmpdir(), 'polish-home-')),
    now: () => 1_800_000_000_000,
    ...over,
  }
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await polishCommand(exec, deps).run(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n'), root }
}

describe('an action of polish that is not there', () => {
  it.each(['constructor', 'toString', ''])('refuses %j', async word => {
    const { exec } = remote()
    await expect(run([word], exec)).rejects.toThrow('use `polish review`')
    await expect(run(['stack', word], exec)).rejects.toThrow('use `polish stack` with no action')
  })
})
