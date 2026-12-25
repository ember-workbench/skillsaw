import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { checkFile as checkAdr } from '../../src/adr/adr'
import { main } from '../../src/cli'
import { pageUrl, trackerErrors, trackerTarget } from '../../src/core/tracker'
import { parse } from '../../src/core/html'
import { checkOnePager } from '../../src/one-pager/one-pager'
import { fill, has, makeRepo } from '../prd/helpers'

const EPIC = 'https://tracker.example.com/team/epic/42'

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { cwd, out: l => out.push(l), err: l => err.push(l) })
  return { code, out, err }
}

const cell = (kind: string, href: string) =>
  `<dl class="meta"><div><dt>Epic</dt><dd data-meta="tracker" data-tracker="${kind}"><a href="${href}">${href}</a></dd></div></dl>`

describe('trackerErrors', () => {
  it('accepts no cell, an epic and a project', () => {
    expect(trackerErrors(parse('<dl class="meta"></dl>'))).toEqual([])
    expect(trackerErrors(parse(cell('epic', EPIC)))).toEqual([])
    expect(trackerErrors(parse(cell('project', EPIC)))).toEqual([])
  })

  it('refuses a bad kind, a link that is not http(s) and a cell with no link', () => {
    expect(trackerErrors(parse(cell('story', EPIC)))[0]).toMatch(/epic or project/)
    expect(trackerErrors(parse(cell('epic', 'javascript:alert(1)')))[0]).toMatch(/http/)
    expect(
      trackerErrors(parse('<dd data-meta="tracker" data-tracker="epic">None</dd>'))[0],
    ).toMatch(/link/)
  })
})

describe('adr new --epic / --project', () => {
  it('writes the tracker cell, and the filled page passes the check', async () => {
    const root = makeRepo()
    const r = await run(
      root,
      'adr',
      'new',
      'queue',
      '--title',
      'Q',
      '--owner',
      'Jo',
      '--epic',
      EPIC,
    )
    expect(r.code).toBe(0)
    const path = join(root, r.out[0]!)
    const text = readFileSync(path, 'utf8')
    expect(text).toContain(`<dd data-meta="tracker" data-tracker="epic"><a href="${EPIC}">`)
    writeFileSync(path, fill(path, root, 'adr'))
    expect(checkAdr(path, root)).toEqual([])
  })

  it('refuses --epic with --project, and a URL that is not http(s)', async () => {
    const root = makeRepo()
    const base = ['adr', 'new', 'queue', '--title', 'Q', '--owner', 'Jo']
    expect((await run(root, ...base, '--epic', EPIC, '--project', EPIC)).code).toBe(2)
    expect((await run(root, ...base, '--project', 'ftp://x/y')).code).toBe(2)
  })

  it('makes check fail on a bad tracker cell', async () => {
    const root = makeRepo()
    const r = await run(
      root,
      'adr',
      'new',
      'queue',
      '--title',
      'Q',
      '--owner',
      'Jo',
      '--epic',
      EPIC,
    )
    const path = join(root, r.out[0]!)
    writeFileSync(path, fill(path, root, 'adr').replace('data-tracker="epic"', 'data-tracker="x"'))
    expect(has(checkAdr(path, root), 'epic or project')).toBe(true)
  })
})

describe('one-pager new --epic / --project', () => {
  it('writes the tracker cell, and check reads it', async () => {
    const root = makeRepo()
    const argv = ['one-pager', 'new', 'hold', '--title', 'H', '--owner', 'Sam']
    const r = await run(root, ...argv, '--project', EPIC)
    expect(r.code).toBe(0)
    const text = readFileSync(join(root, r.out[0]!), 'utf8')
    expect(text).toContain(`<dd data-meta="tracker" data-tracker="project"><a href="${EPIC}">`)
    expect(checkOnePager(text.replace('data-tracker="project"', 'data-tracker="x"'))).toEqual(
      expect.arrayContaining([expect.stringMatching(/epic or project/)]),
    )
    expect((await run(root, ...argv, '--epic', EPIC, '--project', EPIC)).code).toBe(2)
  })
})

describe('tracker', () => {
  it('show has exit code 1 with no tracker, and set writes it', async () => {
    const root = makeRepo()
    expect((await run(root, 'tracker', 'show')).code).toBe(1)
    const set = await run(
      root,
      'tracker',
      'set',
      '--kind',
      'github',
      '--space',
      'acme/shop',
      '--pages-url',
      'https://acme.example.com/shop/',
    )
    expect(set.code).toBe(0)
    const show = await run(root, 'tracker', 'show')
    expect(show.code).toBe(0)
    expect(JSON.parse(show.out.join('\n'))).toEqual({
      kind: 'github',
      space: 'acme/shop',
      pagesUrl: 'https://acme.example.com/shop/',
    })
  })

  it('set refuses a bad kind and a pages URL that is not https', async () => {
    const root = makeRepo()
    expect((await run(root, 'tracker', 'set', '--kind', 'trello')).code).toBe(2)
    expect((await run(root, 'tracker', 'set', '--pages-url', 'http://x.example/')).code).toBe(2)
  })

  it('url gives the page under the pages URL', async () => {
    const root = makeRepo()
    await run(root, 'tracker', 'set', '--pages-url', 'https://acme.example.com/shop')
    const r = await run(root, 'tracker', 'url', 'docs/adr/0001-queue')
    expect(r.out).toEqual(['https://acme.example.com/shop/docs/adr/0001-queue/index.html'])
  })

  it('url falls back to the blob URL of a GitHub remote, and fails with no remote', async () => {
    const root = makeRepo()
    expect((await run(root, 'tracker', 'url', 'docs/prd/x/index.html')).code).toBe(2)
    execFileSync('git', ['init', '-q', root])
    execFileSync('git', ['-C', root, 'remote', 'add', 'origin', 'git@github.com:acme/shop.git'])
    const r = await run(root, 'tracker', 'url', 'docs/prd/x/index.html')
    expect(r.out).toEqual(['https://github.com/acme/shop/blob/HEAD/docs/prd/x/index.html'])
  })

  it('url reads a remote with an SSH host alias, as polish review does', async () => {
    const root = makeRepo()
    execFileSync('git', ['init', '-q', root])
    execFileSync('git', [
      '-C',
      root,
      'remote',
      'add',
      'origin',
      'git@github.com-work:acme/shop.git',
    ])
    const r = await run(root, 'tracker', 'url', 'docs/prd/x/index.html')
    expect(r.out).toEqual(['https://github.com/acme/shop/blob/HEAD/docs/prd/x/index.html'])
  })
})

describe('trackerTarget', () => {
  it('names the flag that has the bad URL, also for an empty URL', () => {
    const target = (flags: Record<string, string>) => trackerTarget({ positionals: [], flags })
    expect(() => target({ epic: '' })).toThrow('--epic must be an http(s) URL')
    expect(() => target({ project: 'x' })).toThrow('--project must be an http(s) URL')
    expect(target({})).toBeUndefined()
    expect(target({ project: 'https://x.test' })).toEqual({
      kind: 'project',
      url: 'https://x.test',
    })
  })

  it('takes the epic when the project is empty, as from a script with an empty variable', () => {
    const target = (flags: Record<string, string>) => trackerTarget({ positionals: [], flags })
    expect(target({ epic: EPIC, project: '' })).toEqual({ kind: 'epic', url: EPIC })
    expect(() => target({ epic: '', project: EPIC })).toThrow('--epic must be an http(s) URL')
    expect(() => target({ epic: EPIC, project: EPIC })).toThrow('not both')
  })

  it('refuses a page out of the repo', () => {
    expect(() => pageUrl('/repo', '../x', 'https://x.test')).toThrow('../x is not in the repo')
  })
})
