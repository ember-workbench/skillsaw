import {
  cpSync,
  existsSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { cliVersion } from '../../src/bundle/assets'
import type { ViewerData } from '../../src/bundle/data'
import type { BundleResult } from '../../src/bundle/record'
import type { TreeFile } from '../../src/tree/core'
import { ADR, kbRepo, PRD, run } from './helpers'

const OUT = '.skillsaw/publish/tree'
const URL = 'https://claude.ai/code/artifacts/kb-1'
const ROOT_FILES = ['index.html', 'index.md', 'llms.txt', 'tree.json']

const treeJson = (root: string) =>
  JSON.parse(readFileSync(join(root, 'docs/tree.json'), 'utf8')) as TreeFile

function copy(from: string): string {
  const to = mkdtempSync(join(tmpdir(), 'skillsaw-record-'))
  cpSync(from, to, { recursive: true })
  return to
}

async function publish(root: string): Promise<BundleResult> {
  const res = await run(root, 'publish', 'tree', '--json')
  expect(res.code, res.err).toBe(0)
  return JSON.parse(res.out) as BundleResult
}

const changed = (r: BundleResult) => r.files.filter(f => f.changed).map(f => f.as)

/** The repo after the first publish, its record, the second publish and the second record. */
async function published(fixture: string): Promise<string> {
  const root = copy(fixture)
  await publish(root)
  expect((await run(root, 'tree', 'publish-record', 'tree', '--url', URL)).code).toBe(0)
  await publish(root)
  expect((await run(root, 'tree', 'publish-record', 'tree', '--url', URL)).code).toBe(0)
  return root
}

describe('the record of the bundle', () => {
  let fixture: string
  beforeAll(async () => {
    fixture = await kbRepo()
  }, 120_000)

  it('records the link, the digest of each page, the asset names, the CLI version and the mode', async () => {
    const root = copy(fixture)
    const first = await publish(root)
    expect(first.replace).toBe(true)
    const res = await run(root, 'tree', 'publish-record', 'tree', '--url', URL)
    const assets = readdirSync(join(root, OUT, 'assets')).sort()
    expect(res).toMatchObject({
      code: 0,
      out: `tree: published at ${URL}, 7 pages, ${assets.length} assets`,
    })
    const record = treeJson(root).published.tree!
    expect(record.url).toBe(URL)
    expect(record.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(record.root).toMatch(/^[0-9a-f]{64}$/)
    expect(record.assets).toEqual(assets)
    expect(record.cli).toBe(cliVersion())
    expect(record.mode).toBe('cdn')
    expect(Object.keys(record.pages!)).toEqual(
      expect.arrayContaining([PRD.replace('docs/', ''), 'adr/0001-example', 'prd/index', 'tree']),
    )
    expect(Object.keys(record.pages!)).toHaveLength(7 + 7 + 1)
  })

  it('refuses a link that is not a claude.ai link', async () => {
    const root = copy(fixture)
    await publish(root)
    expect(
      (await run(root, 'tree', 'publish-record', 'tree', '--url', 'https://x.test/a')).code,
    ).toBe(2)
  })

  it('changes only the four root files on the second publish of the first link', async () => {
    const root = copy(fixture)
    await publish(root)
    await run(root, 'tree', 'publish-record', 'tree', '--url', URL)
    const second = await publish(root)
    expect(second.replace).toBe(false)
    expect(changed(second)).toEqual(ROOT_FILES)
    expect(second.remove).toEqual([])
    const data = JSON.parse(readFileSync(join(root, OUT, 'tree.json'), 'utf8')) as ViewerData
    expect(data.team).toBe(URL)
    expect(readFileSync(join(root, OUT, 'index.md'), 'utf8')).toContain(
      `${URL}#prd-2026-12-01-example`,
    )
    // With the second record, nothing changed and nothing is stale.
    await run(root, 'tree', 'publish-record', 'tree', '--url', URL)
    expect(changed(await publish(root))).toEqual([])
    expect((await run(root, 'tree', 'stale')).out).toBe('none')
  })

  it('links the map of a bundle for the site to the public link, not to the team link', async () => {
    const root = copy(fixture)
    const site = 'https://docs.example.com/acme'
    expect((await run(root, 'tracker', 'set', '--pages-url', site)).code).toBe(0)
    await publish(root)
    await run(root, 'tree', 'publish-record', 'tree', '--url', URL)
    // The bundle on claude.ai (the CDN mode): its map links to the team link.
    await publish(root)
    expect(readFileSync(join(root, OUT, 'llms.txt'), 'utf8')).toContain(
      `${URL}#prd-2026-12-01-example`,
    )
    // The bundle of the public site (the files mode): a reader there cannot open the team link.
    const res = await run(root, 'publish', 'tree', '--assets', 'files', '--out', 'site/docs')
    expect(res.code, res.err).toBe(0)
    for (const file of ['index.md', 'llms.txt']) {
      const map = readFileSync(join(root, 'site/docs', file), 'utf8')
      expect(map).toContain(`${site}/docs/index.html#prd-2026-12-01-example`)
      expect(map).not.toContain(URL)
    }
  })

  it('sends the files of a new ADR, its kind index, the overview and the root files', async () => {
    const root = await published(fixture)
    const made = await run(
      root,
      'adr',
      'new',
      'queue-limit',
      '--title',
      'Limit the queue',
      '--owner',
      'Sam',
      '--date',
      '2026-12-04',
    )
    expect(made.code, made.err).toBe(0)
    expect((await run(root, 'adr', 'build', 'docs/adr/0002-queue-limit')).code).toBe(0)
    expect((await run(root, 'tree', 'stale')).out).toBe('tree  docs/index.html')
    const next = await publish(root)
    expect(changed(next).sort()).toEqual(
      [
        ...ROOT_FILES,
        'adr/0002-queue-limit/index.html',
        'adr/0002-queue-limit/index.md',
        'adr/index.html',
        'adr/index.md',
        'overview.html',
      ].sort(),
    )
    expect(next.remove).toEqual([])
  })

  it('lists the files of a removed page to remove, also with no old folder', async () => {
    const root = await published(fixture)
    rmSync(join(root, ADR), { recursive: true })
    await run(root, 'index', 'all')
    await run(root, 'tree', 'build')
    const next = await publish(root)
    expect(next.remove).toEqual(['adr/0001-example/index.html', 'adr/0001-example/index.md'])
    // A page with no link to the ADR does not change.
    expect(changed(next)).not.toContain('one-pagers/2026-03-01-hold-queue/index.html')
    expect(changed(next)).toEqual(expect.arrayContaining(['adr/index.html', 'overview.html']))

    // In a new clone, .skillsaw/publish/ is not there: the key gives the path.
    const clone = await published(fixture)
    rmSync(join(clone, ADR), { recursive: true })
    rmSync(join(clone, '.skillsaw/publish'), { recursive: true })
    await run(clone, 'index', 'all')
    await run(clone, 'tree', 'build')
    expect((await publish(clone)).remove).toEqual([
      'adr/0001-example/index.html',
      'adr/0001-example/index.md',
    ])
  })

  it('marks a new asset and each page that uses it, and lists the old asset to remove', async () => {
    const root = await published(fixture)
    const before = readdirSync(join(root, OUT, 'assets'))
    const prd = join(root, PRD, 'index.html')
    writeFileSync(
      prd,
      readFileSync(prd, 'utf8').replace('</style>', '.kb-test{color:inherit}</style>'),
    )
    const next = await publish(root)
    const assets = changed(next).filter(f => f.startsWith('assets/'))
    expect(assets).toHaveLength(1)
    expect(before).not.toContain(assets[0]!.slice('assets/'.length))
    expect(changed(next)).toContain('prd/2026-12-01-example/index.html')
    expect(changed(next)).not.toContain('adr/0001-example/index.html')
    expect(changed(next).filter(f => ROOT_FILES.includes(f))).toEqual([])
    // The old style part of the PRD: no other page uses it.
    expect(next.remove.every(f => f.startsWith('assets/') && f.endsWith('.css'))).toBe(true)
    expect(next.remove.length).toBeLessThanOrEqual(1)
  })

  it('publishes each file with the mode replace after an old record of the knowledge base page', async () => {
    const root = copy(fixture)
    const tree = treeJson(root)
    tree.published.tree = { url: URL, hash: 'a'.repeat(64) }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree))
    const next = await publish(root)
    expect(next.replace).toBe(true)
    expect(next.files.every(f => f.changed)).toBe(true)
    const res = await run(root, 'publish', 'tree')
    expect(res.out.split('\n')[1]).toBe(
      '  tree.json records no bundle: publish each file, with the mode replace',
    )
  })

  it('gives the links of a page in the bundle to tracker url: the viewer with the page link', async () => {
    const root = await published(fixture)
    const url = async (...args: string[]) => {
      const res = await run(root, 'tracker', 'url', ...args)
      expect(res.code, res.err).toBe(0)
      return res.out
    }
    expect(await url(PRD, '--team')).toBe(`${URL}#prd-2026-12-01-example`)
    expect(await url(`${PRD}/index.html`, '--team', '--part', 'goals')).toBe(
      `${URL}#prd-2026-12-01-example--goals`,
    )
    expect(await url('docs/adr/index.html', '--team')).toBe(`${URL}#adr`)
    expect(await url('docs/index.html', '--team')).toBe(URL)
    // The public link is the viewer under tracker.pagesUrl, as the Share panel of the viewer has it.
    expect(
      (await run(root, 'tracker', 'set', '--pages-url', 'https://example.com/site/')).code,
    ).toBe(0)
    expect(await url(ADR, '--part', 'decision')).toBe(
      'https://example.com/site/docs/index.html#adr-0001-example--decision',
    )
    // A page with its own link that the bundle does not have keeps its own link.
    const tree = treeJson(root)
    tree.bundle = { exclude: ['adr/0001-example'] }
    tree.published['adr/0001-example'] = {
      url: 'https://claude.ai/code/artifacts/adr-1',
      hash: 'x',
    }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree))
    await publish(root)
    await run(root, 'tree', 'publish-record', 'tree', '--url', URL)
    expect(await url(ADR, '--team')).toBe('https://claude.ai/code/artifacts/adr-1')
  })

  it('lists a page with its own stale link in tree stale, next to the bundle', async () => {
    const root = await published(fixture)
    await run(
      root,
      'tree',
      'publish-record',
      ADR,
      '--url',
      'https://claude.ai/code/artifacts/adr-1',
    )
    await run(root, 'tree', 'publish-record', 'tree', '--url', URL)
    expect((await run(root, 'tree', 'stale')).out).toBe('none')
    const adr = join(root, ADR, 'index.html')
    writeFileSync(adr, readFileSync(adr, 'utf8').replace('</main>', '<p>More.</p></main>'))
    expect((await run(root, 'tree', 'stale')).out.split('\n')).toEqual([
      `adr/0001-example  ${ADR}/index.html`,
      'tree  docs/index.html',
    ])
    expect(existsSync(join(root, OUT, 'index.html'))).toBe(true)
  })
})
