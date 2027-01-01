import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import type { Ledger } from '../../src/polish/ledger'
import { readStack } from '../../src/polish/stack'
import { stackReportFill } from '../../src/polish/stack-report'
import { stackSummary } from '../../src/polish/summary'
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

/** A ledger with a branch that has no pull request, and one message of each state and place. */
const mixed = (): Ledger => {
  const l = ledger()
  delete l.branches[1]!.pr
  delete l.rounds
  const base = { round: 1, type: 'restack' as const, from: 'orders-api', to: ['orders-page'] }
  l.messages = [
    { ...base, id: 'M-1', text: 'a | b\n  c', state: 'open', contract: 'C-1' },
    { ...base, id: 'M-2', text: 'two', state: 'refused', file: 'src/a.ts' },
    { ...base, id: 'M-3', text: 'three', state: 'closed', from: 'seam' },
  ] as Ledger['messages']
  l.decisions = (['pending', 'refused'] as const).map((state, i) => ({
    id: `D-${i + 1}`,
    round: 1,
    question: 'Why?',
    effect: 'None.',
    branches: ['orders-api'],
    state,
  }))
  return l
}

describe('the texts of a stack with each state', () => {
  it('keeps a Markdown pipe escape in a message cell', () => {
    const l = mixed()
    l.messages[0]!.text = String.raw`Use A \| B.`
    expect(stackSummary(l, START)).toContain(String.raw`C-1: Use A \| B. | ⏳ Open |`)
  })

  it('writes the summary', () => {
    const text = stackSummary(mixed(), START, { report: { path: 'docs/quality/x/index.html' } })
    expect(text).toContain('### 🪚 Polish stack · round 1 · 4 pull requests')
    expect(text).toContain('| 2 | None | `orders-api` | `orders-model` | `bbbbbbbbb` |')
    expect(text).toContain('The stack report: `docs/quality/x/index.html`')
    expect(text).toContain('| 1 | None |')
    expect(text).toContain('| M-1 | 1 | Restack | `orders-api` | #13 | C-1: a \\| b c | ⏳ Open |')
    expect(text).toMatch(/\| #13 \| `src\/a.ts` two \| \S+ Refused \|/)
    expect(text).toMatch(/\| Seam review \| #13 \| three \| \S+ Closed \|/)
    expect(text).toContain('| Why? | None. | ⏳ Pending |')
    expect(text).toMatch(/\| Why\? \| None. \| \S+ Refused \|/)
    expect(text).not.toContain('"rounds"')
  })

  it('writes the summary of a stack with one branch and no round', () => {
    const l = { ...ledger(), waves: [], messages: [], contracts: [], decisions: [] }
    l.branches = [l.branches[0]!]
    const text = stackSummary(l, START, { byUser: true })
    expect(text).toMatch(/^<!-- .* -->\n\n🪚 skillsaw review\n\n### 🪚 .* · 1 pull request\n/)
    expect(text).toContain('No round ran.')
    expect(text).toContain('No loop sent a message.')
    expect(text).toContain('No contract entry changed. The contract map has 0.')
    expect(text).not.toContain('Decisions of the user')
    expect(text).not.toContain('The stack report')
  })

  it('writes the report', () => {
    const l = mixed()
    l.contracts[0]!.changed = [1, 2]
    const fill = stackReportFill({ ledger: l, heads: START, pulls: {}, owner: 'O', date: 'D' })
    expect(fill.MESSAGES).toContain('<td>orders-api</td><td>#13</td><td>C-1: a | b')
    expect(fill.MESSAGES).toContain('<code>src/a.ts</code> two</td><td>Refused</td><td>None</td>')
    expect(fill.MESSAGES).toContain('<td>Seam review</td><td>#13</td><td>three</td><td>Closed</td>')
    expect(fill.MESSAGES).toContain('3 messages, 1 open. 1 decision waits for the user.')
    expect(fill.CONTRACTS).toContain('Changed in rounds 1, 2')
    expect(fill.STACK).toContain('id="pr-orders-api"><h3>orders-api</h3>')
    expect(fill.ROUND).toBe('1')
    expect(fill.STATUS).toBe('Stopped')
    expect(fill.END).toContain('class="callout bad"')
  })
})

describe('polish stack with each answer of git', () => {
  it('finds the ledger of the branch, and refuses none and two', async () => {
    const s = stack()
    const other = join(s.root, '.skillsaw/polish/other')
    mkdirSync(join(s.root, '.skillsaw/polish/empty'))
    mkdirSync(other)
    for (const text of ['{', '{}', '{"branches":[null,{"branch":"z"}]}']) {
      writeFileSync(join(other, 'ledger.json'), text)
      expect((await s.run('check')).out).toEqual([`${s.file}: ok`])
    }
    writeFileSync(join(other, 'ledger.json'), JSON.stringify(ledger()))
    await expect(s.run('check')).rejects.toThrow('2 ledgers have the branch orders-page: give')
    expect((await s.run('check', '--ledger', join(s.root, s.file))).code).toBe(0)
    await expect(s.run('check', '--ledger', 'no.json')).rejects.toThrow(
      'cannot read the ledger no.json: ',
    )
  })

  it('takes each ledger when no branch is checked out', async () => {
    const over = (_: Call, text: string) =>
      text.includes('--show-current') ? { stdout: '' } : undefined
    const s = stack(undefined, { over })
    expect((await s.run('check')).code).toBe(0)
    mkdirSync(join(s.root, '.skillsaw/polish/other'))
    writeFileSync(join(s.root, '.skillsaw/polish/other/ledger.json'), JSON.stringify(ledger()))
    await expect(s.run('check')).rejects.toThrow('2 ledgers have the branch (none): give')
  })

  it('aborts the operation that stopped, and only that one', async () => {
    const abort = async (name: string, absolute = false) => {
      const over = (_: Call, text: string) =>
        text.includes('--git-path')
          ? { stdout: absolute ? join(s.root, text.split(' ').at(-1)!) : text.split(' ').at(-1)! }
          : undefined
      const s: ReturnType<typeof stack> = stack(undefined, { over })
      if (name) writeFileSync(join(s.root, name), '')
      await s.run('restore')
      return s.git().filter(c => c.endsWith('--abort'))
    }
    expect(await abort('')).toEqual([])
    expect(await abort('rebase-merge')).toEqual(['rebase --abort'])
    expect(await abort('rebase-apply', true)).toEqual(['rebase --abort'])
    expect(await abort('MERGE_HEAD')).toEqual(['merge --abort'])
    expect(await abort('CHERRY_PICK_HEAD')).toEqual(['cherry-pick --abort'])
  })

  it('names each branch that a restore cannot move, and does not mark the round', async () => {
    const heads = {
      ...START,
      'orders-model': SHA('e'),
      'orders-api': '',
      'orders-filter': SHA('f'),
    }
    const over = (_: Call, text: string) =>
      text.includes('branch --force orders-model') ? { code: 1 } : undefined
    const s = stack(l => (l.waves[0]!.finish = true), { heads, over })
    const r = await s.run('restore')
    expect(r.code).toBe(1)
    expect(r.out).toEqual([
      'orders-model: cannot move it to aaaaaaaaa',
      'orders-api: absent -> bbbbbbbbb',
      'orders-page: no change',
      'orders-filter: fffffffff -> ddddddddd',
    ])
    expect(r.err).toEqual(['error: 1 branch did not move: orders-model'])
    expect(s.read().waves[0]!.restored).toBeUndefined()
    const good = stack(l => (l.waves[0]!.finish = true))
    expect((await good.run('restore')).out.at(-1)).toBe(
      'Each branch is at its head of the start of the report pass.',
    )
    // The current branch gets its files back, also with no new head.
    expect(good.git()).toContain(`reset --hard --quiet ${SHA('c')}`)
    expect(good.git().some(c => c.startsWith('branch --force'))).toBe(false)
  })

  it('prints a branch with no pull request in the status and in the owner', async () => {
    const over = (_: Call, text: string) =>
      text.includes(' blame ') ? { stdout: `${SHA('9')} 1 1 1` } : undefined
    const s = stack(
      l => {
        delete l.branches[0]!.pr
        delete l.rounds
        l.waves = []
        l.messages = []
        l.contracts = []
        l.decisions[0]!.state = 'pending'
      },
      { over },
    )
    const status = (await s.run('status')).out
    expect(status[0]).toBe('Round 1')
    expect(status[1]).toBe('1. orders-model on main: no saved head, 0 open messages, review: yes')
    expect(status).toContain('Stable: no (no round is complete)')
    // The merge base of the trunk is '' here: no trunk, so the first branch is the owner.
    expect((await s.run('owner', 'src/a.ts:1')).out).toEqual([
      'Owner: orders-model, commit 999999999',
    ])
  })

  it('is not stable with a pending decision', async () => {
    const s = stack(l => {
      l.messages = []
      l.decisions[0]!.state = 'pending'
    })
    const { out } = await s.run('status')
    expect(out).toContain('Stable: no (0 branches changed, 0 open messages, 1 pending decision)')
    expect(JSON.parse((await s.run('status', '--json')).out.join('')).rounds).toBe(5)
  })

  it('restacks from the merge base when the saved head is not in the branch', async () => {
    const over = (_: Call, text: string) => {
      if (text.includes('--is-ancestor')) return { code: 1 }
      if (/merge-base orders-model orders-api$/.test(text)) return { stdout: 'base1' }
      return /merge-base orders-\S+ orders-\S+$/.test(text) ? { code: 1 } : undefined
    }
    const { out } = await stack(undefined, { over }).run('status')
    expect(out.filter(l => l.startsWith('Restack'))).toEqual([
      'Restack: git rebase --onto orders-model base1 orders-api',
    ])
  })
})

describe('polish stack summary --out and --post', () => {
  const HEAD = SHA('d')
  const gh = (answer: Answer) => (c: Call, text: string) =>
    text.includes('--jq .head.sha') ? answer : c.cmd === 'gh' ? { code: 1 } : undefined

  it('writes the file of --out in a new folder', async () => {
    const s = stack()
    expect((await s.run('summary', '--out', 'a/b/s.md')).out).toEqual(['Summary: a/b/s.md'])
    const path = join(s.root, 'c/s.md')
    expect((await s.run('summary', '--out', path)).out).toEqual([`Summary: ${path}`])
    expect(readFileSync(path, 'utf8')).toBe(readFileSync(join(s.root, 'a/b/s.md'), 'utf8'))
    expect(readFileSync(path, 'utf8')).toMatch(/[^\n]\n$/)
  })

  it('refuses a post that cannot be correct', async () => {
    const post = (s: ReturnType<typeof stack>, ...more: string[]) =>
      s.run('summary', '--post', ...more)
    const repo = ['--repo', 'acme/shop']
    const none = stack(l => delete l.branches[3]!.pr)
    await expect(post(none, ...repo)).rejects.toThrow(
      'the top branch orders-filter has no pull request',
    )
    await expect(post(stack())).rejects.toThrow('cannot find the GitHub repo: give --repo')
    const fails = stack(undefined, { over: gh({ code: 1, stderr: 'no access\n' }) })
    await expect(post(fails, ...repo)).rejects.toThrow('cannot read pull request 14: no access')
    const other = stack(undefined, { over: gh({ stdout: SHA('0') }) })
    await expect(post(other, ...repo)).rejects.toThrow('is not the local head of orders-filter')
    expect(HEAD).toBe(START['orders-filter'])
  })
})

describe('the stack from the base branches', () => {
  const prs = [
    { number: 1, headRefName: 'a', baseRefName: 'main' },
    { number: 2, headRefName: 'b', baseRefName: 'a' },
    { number: 3, headRefName: 'z', baseRefName: 'main' },
  ]
  const read = (answer: Answer, at = {}) =>
    readStack(
      fakeExec(c => (c.args[0] === 'stack' ? { stdout: '{' } : answer)).exec,
      '/r',
      'o/n',
      at,
    )

  it('refuses a list that fails, a top with no pull request and a start that is not below the top', () => {
    expect(() => read({ code: 1, stderr: ' no login ' })).toThrow('pull requests: no login')
    expect(() => read({ code: 1 })).toThrow('pull requests: gh is not installed')
    const list = { stdout: JSON.stringify(prs) }
    expect(() => read(list, { branch: 'a', top: 'q' })).toThrow('the branch q has no open pull')
    expect(() => read(list, { branch: 'z', top: 'b' })).toThrow('z is not below the top b')
    expect(() => read(list, { pr: '1', branch: 'a' })).toThrow('only one of --pr and --branch')
    expect(() => read(list, { pr: '9' })).toThrow('pull request 9 is not open')
    expect(() => read({ stdout: '[]' }, { branch: '' })).toThrow('the branch (none) has no open')
    expect(read(list, { branch: 'a', top: 'b' }).map(p => p.head)).toEqual(['a', 'b'])
  })
})

describe('polish stack report with each answer of git and gh', () => {
  const page = (s: ReturnType<typeof stack>, dir: string) =>
    readFileSync(join(dir.startsWith('/') ? dir : join(s.root, dir), 'index.html'), 'utf8')
  it('writes the size, the title and the owner that git and gh give', async () => {
    const over = (_: Call, text: string) => {
      if (text.includes('--shortstat origin')) return { stdout: 'x' }
      if (text.includes('...orders-model')) return { stdout: ' 2 files changed, 3 insertions(+)' }
      if (text.includes('...orders-api')) return { stdout: ' 1 file changed, 4 deletions(-)' }
      if (text.includes('...orders-page')) return { stdout: '' }
      if (text.includes('...orders-filter')) return { code: 1 }
      if (text.includes('pulls/11 --jq .title')) return { stdout: 'The model\n' }
      return undefined
    }
    const s = stack(l => delete l.branches[1]!.pr, { over })
    const out = join(s.root, 'far/away')
    const r = await s.run('report', '--out', out, '--repo', 'acme/shop')
    expect(r.out).toEqual([`Stack report: ${out}/index.html`])
    const html = page(s, out)
    expect(html).toContain('2 files, +3 −0')
    expect(html).toContain('1 file, +0 −4')
    expect(html).toContain('0 files, +0 −0')
    expect(html).toContain('<dd>Not measured</dd>')
    expect(html).toContain('<h3>The model</h3>')
    expect(html).toContain('<h3>orders-page</h3>')
    expect(html).toContain('<td>unknown</td>')
    expect(s.read().report).toBeUndefined()
    expect(existsSync(join(s.root, 'docs'))).toBe(false)
    // The base of the bottom branch is the local trunk, because the remote does not have it.
    expect(s.git()).toContain('diff --shortstat main...orders-model')
  })

  it('takes the trunk of the remote', async () => {
    const over = (_: Call, text: string) =>
      text.includes('refs/remotes/') ? { stdout: SHA('7') } : undefined
    const s = stack(undefined, { over })
    await s.run('report', '--out', 'x')
    expect(s.git()).toContain('diff --shortstat refs/remotes/origin/main...orders-model')
    expect(s.git()).toContain('diff --shortstat orders-model...orders-api')
  })

  it('links the report of the last round record that has one', async () => {
    const cell = async (reports: (string | undefined)[], ...argv: string[]) => {
      const s = stack(l => (l.round = 10))
      const dir = join(s.root, '.skillsaw/polish/orders-api')
      mkdirSync(dir, { recursive: true })
      writeFileSync(join(dir, 'round-1.md'), 'not a record')
      reports.forEach((report, i) => {
        const round = [2, 10, 11][i]!
        const record = {
          round,
          level: 'medium',
          commit: null,
          head: SHA('b'),
          gates: [],
          findings: [],
          report,
        }
        writeFileSync(join(dir, `round-${round}.record.json`), JSON.stringify(record))
      })
      const { out } = await s.run('report', ...argv)
      const html = page(s, dirname(out[0]!.slice('Stack report: '.length)))
      return html.split('<dt>Quality report</dt><dd>')[2]!.split('</dd>')[0]
    }
    const url = 'https://example.com/r'
    const key = 'quality/2026-12-10-orders-api'
    expect(await cell([undefined])).toBe('None')
    expect(await cell([url, undefined, 'https://example.com/later'])).toBe(
      `<a href="${url}">Report of round 2</a>`,
    )
    expect(await cell(['a.html', 'docs/r.html'])).toBe('<code>docs/r.html</code>')
    expect(await cell([url, key])).toBe(
      '<a href="../2026-12-10-orders-api/index.html">Report of round 10</a>',
    )
    expect(await cell([key], '--out', 'x')).toBe(`<code>docs/${key}/index.html</code>`)
  })
})
