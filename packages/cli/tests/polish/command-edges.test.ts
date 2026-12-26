import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import type { AppDeps } from '../../src/polish/app'
import type { Exec } from '../../src/polish/exec'
import { DIFF, HEAD, KEY, fakeExec, fakeFetch, record, type Call } from './helpers'
import { ledger } from './stack-fixture'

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

const REVIEW = ['review', '--record', 'round.json']
const noRepo = (c: Call, text: string): Answer =>
  text.includes('get-url') || c.args[0] === 'repo' ? { code: 1 } : undefined
const fails =
  (part: string, stderr = '') =>
  (_: Call, text: string) =>
    text.includes(part) ? { code: 1, stderr } : undefined
/** A runner for which one program is not installed. */
const without =
  (name: string, exec: Exec): Exec =>
  (cmd, ...rest) =>
    cmd === name ? null : exec(cmd, ...rest)

describe('polish review with each answer', () => {
  it('reads the diff of the pull request, with and with no repo', async () => {
    const known = remote()
    await run([...REVIEW, '--pr', '7'], known.exec)
    expect(known.calls.map(c => c.args.join(' '))).toContain(
      'pr diff 7 --repo acme/widget --color=never',
    )
    const unknown = remote(noRepo)
    expect((await run([...REVIEW, '--pr', '7'], unknown.exec)).code).toBe(0)
    expect(unknown.calls.map(c => c.args.join(' '))).toContain('pr diff 7 --color=never')
  })

  it('reads the diff of the base and the head of the record, and an absolute path', async () => {
    const root = repo()
    const { exec, calls } = remote()
    const out = join(root, 'a/plan.json')
    const argv = ['review', '--record', join(root, 'round.json'), '--base', 'main', '--out', out]
    expect((await run(argv, exec, root)).out).toBe(`Plan: ${out}`)
    expect(JSON.parse(readFileSync(out, 'utf8'))).toBeTruthy()
    expect(calls.map(c => c.args.slice(4).join(' '))).toContain(
      `diff --no-color --no-ext-diff main...${HEAD}`,
    )
  })

  it('names the program that is not installed, and the error of the one that fails', async () => {
    const { exec } = remote()
    await expect(run([...REVIEW, '--pr', '7'], without('gh', exec))).rejects.toThrow(
      'cannot get the diff: gh is not installed',
    )
    const git = remote(fails('diff', ' bad base \n')).exec
    await expect(run([...REVIEW, '--base', 'x'], git)).rejects.toThrow('the diff: bad base')
  })

  it('takes the date of today when git has no date for the head', async () => {
    const plan = async (day: string) => {
      const { exec } = remote((_, text) => (text.includes('%cs') ? { stdout: day } : undefined))
      return (await run([...REVIEW, '--base', 'main'], exec)).out
    }
    expect(await plan('2026-12-03\n')).toContain('2026-12-03')
    expect(await plan('unknown\n')).toContain('2027-01-15')
  })

  it('gives a usage error of the app to the caller, and other errors to stderr', async () => {
    const config = { polish: { app: { id: 42 } } }
    const root = repo()
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify(config))
    const post = [...REVIEW, '--pr', '7', '--post']
    await expect(run(post, remote().exec, root)).rejects.toThrow(/key/)
    const env = { SKILLSAW_APP_KEY: KEY }
    const down = fakeFetch(() => {
      throw new Error('no network')
    })
    const r = await run(post, remote().exec, root, { env, fetch: down.fetch })
    expect(r.code).toBe(1)
    expect(r.err).toContain('no network')
    const app = (over: Partial<AppDeps>, exec = remote().exec) => run(['app'], exec, root, over)
    await expect(app({})).rejects.toThrow(/key/)
    expect(await app({ env, fetch: down.fetch })).toMatchObject({ code: 1, out: '' })
    await expect(app({ env }, remote(noRepo).exec)).rejects.toThrow('cannot find the GitHub repo')
  })

  it('writes the app with no slug, and keeps the other keys of polish', async () => {
    const root = repo()
    mkdirSync(join(root, '.skillsaw'))
    const file = join(root, '.skillsaw/config.json')
    writeFileSync(file, JSON.stringify({ polish: { x: 1 } }))
    const set = (...argv: string[]) => run(['app', 'set', ...argv], remote().exec, root)
    expect((await set('--id', '42')).out).toMatch(/^Wrote polish\.app into .*: id 42, slug \S+\.$/)
    expect(JSON.parse(readFileSync(file, 'utf8')).polish).toEqual({ x: 1, app: { id: 42 } })
    await expect(set('--id', '0')).rejects.toThrow('--id must be the app ID')
    await expect(set()).rejects.toThrow('--id is necessary')
  })
})

describe('polish guides with no diff', () => {
  it('needs a pull request or a base, and reads each kind of change', async () => {
    const { exec } = remote()
    await expect(run(['guides'], exec)).rejects.toThrow('needs --pr NUMBER or --base REF')
    await expect(run(['guides', '--pr', '0'], exec)).rejects.toThrow('--pr must be a pull request')
    const root = repo()
    for (const dir of ['src', 'lib', 'new']) {
      mkdirSync(join(root, dir))
      writeFileSync(join(root, dir, 'REVIEW.md'), '# Guide\n')
    }
    const local = remote((_, text) => {
      if (text.endsWith('HEAD')) return { stdout: DIFF.replaceAll('src/jobs', 'lib') }
      return text.includes('ls-files') ? { stdout: 'new/a.ts\n' } : undefined
    })
    const all = (await run(['guides', '--pr', '7'], local.exec, root)).out
    expect(all.split('\n')).toEqual(['lib/REVIEW.md', 'new/REVIEW.md', 'src/REVIEW.md'])
    const only = remote((_, text) =>
      text.includes('ls-files') || text.endsWith('HEAD')
        ? { code: 1, stdout: 'new/a.ts' }
        : undefined,
    )
    expect((await run(['guides', '--pr', '7'], only.exec, root)).out).toBe('src/REVIEW.md')
  })
})

describe('polish remap with each answer', () => {
  const NEW = 'b'.repeat(40)
  it('takes the head of the pull request, and refuses a repo or a gh that is not there', async () => {
    const argv = ['remap', '--record', 'round.json', '--pr', '7']
    const { exec } = remote((_, text) => {
      if (text.includes('.head.sha')) return { stdout: `${NEW}\n` }
      return text.includes(`show ${NEW}:`) ? { code: 1 } : undefined
    })
    const r = await run([...argv, '--write'], exec)
    expect(r.out).toContain(`head ${HEAD} -> ${NEW}`)
    expect(r.out).toMatch(/3 findings go to the body\. Wrote round\.json\.$/)
    const written = JSON.parse(readFileSync(join(r.root, 'round.json'), 'utf8'))
    expect(written.head).toBe(NEW)
    expect(written.findings.map((f: { line?: number }) => f.line)).toEqual([
      undefined,
      undefined,
      undefined,
    ])
    await expect(run(argv, remote(noRepo).exec)).rejects.toThrow('cannot find the GitHub repo')
    await expect(run(argv, remote(fails('.head.sha', 'HTTP 404')).exec)).rejects.toThrow(
      'cannot read pull request 7: HTTP 404',
    )
    await expect(run(argv, without('gh', remote().exec))).rejects.toThrow(
      'cannot read pull request 7: gh is not installed',
    )
  })

  it('counts one finding, and reads a record with an absolute path', async () => {
    const one = record()
    one.findings = [one.findings[0]!]
    const root = repo({ 'one.json': one })
    const { exec } = remote((_, text) => {
      if (text.includes('rev-parse')) return { stdout: `${NEW}\n` }
      return text.includes(`show ${NEW}:`) ? { code: 1 } : undefined
    })
    const r = await run(['remap', '--record', join(root, 'one.json'), '--head', 'x'], exec, root)
    expect(r.out).toContain('1 finding goes to the body. Give --write to change')
  })
})

describe('polish stack summary --post', () => {
  const setup = () => {
    const root = repo()
    mkdirSync(join(root, '.skillsaw/polish/s'), { recursive: true })
    writeFileSync(join(root, '.skillsaw/polish/s/ledger.json'), JSON.stringify(ledger()))
    return root
  }
  const argv = ['stack', 'summary', '--post', '--ledger', '.skillsaw/polish/s/ledger.json']
  const top = (post: Answer) => (_: Call, text: string) => {
    if (text.includes('rev-parse') || text.includes('.head.sha')) return { stdout: 'd'.repeat(40) }
    return text.includes('/issues/14/comments') ? post : undefined
  }

  it('posts as the user, or as the app with its token', async () => {
    const mine = remote(top({ stdout: '{"html_url":"https://github.com/c1"}' }))
    const r = await run(argv, mine.exec, setup())
    expect(r.out).toBe('Summary: https://github.com/c1')
    expect(mine.calls.at(-1)).toMatchObject({
      args: ['api', '-X', 'POST', 'repos/acme/widget/issues/14/comments', '--input', '-'],
    })
    expect((mine.calls.at(-1)!.input as { body: string }).body).toContain('🪚 skillsaw review')
    expect(mine.calls.at(-1)!.env).toBeUndefined()

    const root = setup()
    writeFileSync(join(root, '.skillsaw/config.json'), '{"polish":{"app":{"id":42}}}')
    const app = remote(top({ stdout: '{"html_url":"u"}' }))
    await run(argv, app.exec, root, { env: { SKILLSAW_APP_KEY: KEY } })
    expect(app.calls.at(-1)!.env).toEqual({ GH_TOKEN: 'ghs_secret' })
    expect((app.calls.at(-1)!.input as { body: string }).body).not.toContain('🪚 skillsaw review')
  })

  it('gives the error of gh', async () => {
    const bad = remote(top({ code: 1, stderr: 'HTTP 403' }))
    await expect(run(argv, bad.exec, setup())).rejects.toThrow('cannot post the summary: HTTP 403')
    const none = remote(top({ code: 1 }))
    await expect(run(argv, none.exec, setup())).rejects.toThrow('gh is not installed')
  })
})
