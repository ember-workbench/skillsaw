import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import type { Ledger } from '../../src/polish/ledger'
import { readStack } from '../../src/polish/stack'
import { fakeExec, fakeFetch, type Call } from './helpers'
import { ledger } from './stack-fixture'

const SHA = (c: string) => c.repeat(40)
const START = {
  'orders-model': SHA('a'),
  'orders-api': SHA('b'),
  'orders-page': SHA('c'),
  'orders-filter': SHA('d'),
}
type Answer = { code?: number; stdout?: string; stderr?: string } | undefined

/** A repo folder with a ledger, and a fake git whose branches have the heads of `heads`. */
function stack(
  change: (l: Ledger) => void = () => {},
  {
    heads = START,
    over = () => undefined,
  }: { heads?: Record<string, string>; over?: (c: Call, text: string) => Answer } = {},
) {
  const root = mkdtempSync(join(tmpdir(), 'polish-stack-'))
  const file = '.skillsaw/polish/stack-x/ledger.json'
  mkdirSync(dirname(join(root, file)), { recursive: true })
  const l = ledger()
  change(l)
  writeFileSync(join(root, file), JSON.stringify(l))
  const { exec, calls } = fakeExec(c => {
    const text = c.args.join(' ')
    const answer = over(c, text)
    if (answer) return answer
    if (text.includes('--show-current')) return { stdout: 'orders-page\n' }
    const branch = /rev-parse --verify --quiet refs\/heads\/(\S+)\^/.exec(text)?.[1]
    if (branch) return heads[branch] ? { stdout: heads[branch] } : { code: 1 }
    if (text.includes('refs/remotes/')) return { code: 1 }
    return c.cmd === 'gh' ? { code: 1 } : undefined
  })
  const run = async (...argv: string[]) => {
    const out: string[] = []
    const err: string[] = []
    const io = { cwd: root, out: (t: string) => out.push(t), err: (t: string) => err.push(t) }
    const deps = {
      fetch: fakeFetch().fetch,
      env: {},
      home: root,
      now: () => Date.parse('2026-12-10T12:00:00'),
    }
    const code = await polishCommand(exec, deps).run(['stack', ...argv], io)
    return { code, out, err }
  }
  const git = () => calls.filter(c => c.cmd === 'git').map(c => c.args.slice(4).join(' '))
  return {
    root,
    file,
    run,
    git,
    read: () => JSON.parse(readFileSync(join(root, file), 'utf8')) as Ledger,
  }
}

describe('a stack that the CLI cannot use', () => {
  it('reads the base branches when each branch of `gh stack` is merged, or when it gives no stack', () => {
    const prs = [{ number: 1, headRefName: 'a', baseRefName: 'main' }]
    for (const view of [
      { trunk: 'main', branches: [{ name: 'a', isMerged: true }] },
      { branches: 5 },
      null,
    ]) {
      const { exec } = fakeExec(c => {
        if (c.args[0] === 'stack') return { stdout: JSON.stringify(view) }
        return { stdout: c.cmd === 'git' ? 'a\n' : JSON.stringify(prs) }
      })
      expect(readStack(exec, '/r', undefined)).toEqual([{ number: 1, head: 'a', base: 'main' }])
    }
  })

  it('moves no branch back when the saved heads do not have each branch', async () => {
    const s = stack(l => delete l.waves[0]!.start['orders-page'])
    await expect(s.run('restore')).rejects.toThrow(
      'the saved heads do not have the branch orders-page',
    )
    expect(s.git().filter(c => /^(reset|branch --force|rebase)/.test(c))).toEqual([])
  })
})
