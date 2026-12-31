import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { lumberyardLink, lumberyardStatus } from '../../src/publish/lumberyard'

const PLACE = 'https://lumberyard.example.com/acme'

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { cwd, out: l => out.push(l), err: l => err.push(l) })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

/** A repo with the remote acme/Shop, the target lumberyard and one idea page. */
async function repo(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-lumberyard-'))
  execFileSync('git', ['init', '-q'], { cwd: root })
  execFileSync('git', ['remote', 'add', 'origin', 'git@github.com:acme/Shop.git'], { cwd: root })
  await run(
    root,
    'idea',
    'new',
    'export',
    '--title',
    'Export',
    '--owner',
    'Ann',
    '--date',
    '2026-11-02',
  )
  expect((await run(root, 'docs', 'set', '--target', 'lumberyard', '--place', PLACE)).code).toBe(0)
  return root
}

const IDEA = 'docs/ideas/2026-11-02-export'

/** A fetch that answers one index, or one status code. */
const server = (answer: object | number) => async (url: string) => ({
  ok: typeof answer !== 'number',
  status: typeof answer === 'number' ? answer : 200,
  url,
  json: async () => answer,
})

const index = (problem: string, pages: string[]) => ({
  version: 1,
  projects: [{ slug: 'shop', repo: 'acme/Shop', problem }],
  pages: pages.map(id => ({ id, project: 'shop' })),
})

describe('lumberyardLink', () => {
  it('gives the page of the team: the place, /p/, the repo name in lower case and the key', () => {
    expect(lumberyardLink(PLACE + '/', 'acme/Shop', 'prd/2026-12-01-export')).toBe(
      'https://lumberyard.example.com/acme/p/shop/prd/2026-12-01-export',
    )
  })
})

describe('tracker url --team with the target lumberyard', () => {
  it('prints the Lumberyard link of the page and of one part', async () => {
    const root = await repo()
    const page = await run(root, 'tracker', 'url', IDEA, '--team')
    expect(page.out).toBe(`${PLACE}/p/shop/idea/2026-11-02-export`)
    const part = await run(root, 'tracker', 'url', IDEA, '--team', '--part', 'changelog')
    expect(part.out).toBe(`${PLACE}/p/shop/idea/2026-11-02-export#changelog`)
  })

  it('refuses when the config has no place', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-lumberyard-'))
    await run(
      root,
      'idea',
      'new',
      'export',
      '--title',
      'Export',
      '--owner',
      'Ann',
      '--date',
      '2026-11-02',
    )
    await run(root, 'docs', 'set', '--target', 'lumberyard')
    const r = await run(root, 'tracker', 'url', IDEA, '--team')
    expect(r.code).toBe(2)
    expect(r.err).toContain('docs set --place')
  })
})

describe('lumberyardStatus', () => {
  const ask = (answer: object | number, key?: string) =>
    lumberyardStatus(PLACE, 'acme/Shop', key, server(answer))

  it('reads the index of the team at /api/orgs/<slug>/index', async () => {
    let asked = ''
    await lumberyardStatus(PLACE, 'acme/Shop', undefined, async url => {
      asked = url
      return server(index('', []))(url)
    })
    expect(asked).toBe('https://lumberyard.example.com/api/orgs/acme/index')
  })

  it('is ok when the repo is in the index with no problem, and gives the count of its pages', async () => {
    expect(await ask(index('', ['shop/idea/a', 'shop/prd/b']))).toEqual({
      ok: true,
      pages: 2,
      message: 'Lumberyard has 2 pages of acme/Shop',
    })
  })

  it('finds the repo by its project slug, also when the index has an old owner', async () => {
    const moved = { projects: [{ slug: 'shop', repo: 'old-owner/shop', problem: '' }], pages: [] }
    expect((await ask(moved)).ok).toBe(true)
  })

  it('gives the problem of the repo as Lumberyard says it', async () => {
    const problem = 'The repo has no Skillsaw knowledge base: there is no docs/tree.json.'
    expect(await ask(index(problem, []))).toMatchObject({ ok: false, message: problem })
  })

  it('says to install the app when the index does not have the repo', async () => {
    const r = await ask({ version: 1, projects: [], pages: [] })
    expect(r.ok).toBe(false)
    expect(r.message).toContain('install the Lumberyard GitHub App')
  })

  it('says that the team is not there or is private for a 404', async () => {
    expect((await ask(404)).message).toContain('no team acme')
  })

  it('gives the status of an answer that is an error, and does not say that the repo is absent', async () => {
    for (const status of [500, 503])
      expect(await ask(status)).toEqual({ ok: false, message: `Lumberyard answered ${status}` })
  })

  it('says that a page is not on the default branch when the index does not have it', async () => {
    const r = await ask(index('', ['shop/idea/a']), 'prd/b')
    expect(r.ok).toBe(false)
    expect(r.message).toContain('merge it into the default branch')
    expect((await ask(index('', ['shop/prd/b']), 'prd/b')).ok).toBe(true)
  })

  it('gives the network error as a problem, and does not throw', async () => {
    const r = await lumberyardStatus(PLACE, 'acme/Shop', undefined, async () => {
      throw new Error('getaddrinfo ENOTFOUND')
    })
    expect(r).toMatchObject({ ok: false })
    expect(r.message).toContain('ENOTFOUND')
  })
})

describe('publish check', () => {
  it('refuses a target that is not lumberyard', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-lumberyard-'))
    const r = await run(root, 'publish', 'check')
    expect(r.code).toBe(2)
    expect(r.err).toContain('lumberyard')
  })
})
