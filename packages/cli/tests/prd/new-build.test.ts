import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { SCRIPT_BLOCK, STYLE_BLOCK } from '../../src/core/comment-block'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { command } from '../../src/commands/prd'
import { UsageError } from '../../src/core/command'
import { buildPage, EMPTY_SCRIPT, syncVendor, vendor, vendorErrors } from '../../src/prd/build'
import { newOnePager } from '../../src/one-pager/one-pager'
import { newPrd } from '../../src/prd/new'
import { fill, io, makeRepo } from './helpers'

const ARGS = ['new', 'sample', '--title', 'Sample PRD', '--owner', 'Joe', '--date', '2026-10-23']
let root: string
let path: string

beforeEach(async () => {
  root = makeRepo()
  expect(await command.run(ARGS, io(root))).toBe(0)
  path = join(root, 'docs/prd/2026-10-23-sample/index.html')
})
afterEach(() => vi.restoreAllMocks())

describe('prd new', () => {
  it('leaves a small page with empty runtime blocks, which an agent can read in one piece', () => {
    const text = readFileSync(path, 'utf8')
    expect(text).toContain(EMPTY_SCRIPT)
    expect(text).toContain('<!-- skillsaw:style --><!-- /skillsaw:style -->')
    expect(text.length).toBeLessThan(32_000)
  })

  it('fills the title, the owner and the date, and prints the path', async () => {
    const text = readFileSync(path, 'utf8')
    expect(text).toContain('<title>Sample PRD</title>')
    expect(text).toContain('data-meta="owner">Joe<')
    expect(text).toContain('<time>2026-10-23</time>')
    const out = io(root)
    await command.run(['new', 'other', '--title', 'O', '--owner', 'J', '--date', '2026-10-23'], out)
    expect(out.lines).toEqual(['docs/prd/2026-10-23-other/index.html'])
  })

  it('does not write on top of a PRD', () => {
    expect(() => command.run(ARGS, io(root))).toThrow(UsageError)
  })

  it('refuses a date that is not YYYY-MM-DD', () => {
    for (const date of ['../../escape', '2026-10-23<b>', '23/10/2026']) {
      expect(() =>
        command.run(['new', 'dated', '--title', 'X', '--owner', 'Y', '--date', date], io(root)),
      ).toThrow(/YYYY-MM-DD/)
    }
    expect(readdirSync(join(root, 'docs/prd')).sort()).toEqual(['2026-10-23-sample', 'index.html'])
  })

  it('refuses a slug that is not kebab-case, and a missing flag', () => {
    expect(() =>
      command.run(['new', 'Bad_Slug', '--title', 'X', '--owner', 'Y'], io(root)),
    ).toThrow(UsageError)
    expect(() => command.run(['new', 'ok', '--owner', 'Y'], io(root))).toThrow(UsageError)
  })

  it('escapes the title and the owner', async () => {
    await command.run(
      ['new', 'esc', '--title', 'A <b> & B', '--owner', '<i>', '--date', '2026-10-23'],
      io(root),
    )
    const text = readFileSync(join(root, 'docs/prd/2026-10-23-esc/index.html'), 'utf8')
    expect(text).toContain('<title>A &lt;b&gt; &amp; B</title>')
    expect(SCRIPT_BLOCK.replace(text, '')).not.toContain('<i>')
  })

  it('adds the PRD to the index', () => {
    const index = readFileSync(join(root, 'docs/prd/index.html'), 'utf8')
    expect(index).toContain('"href":"2026-10-23-sample/index.html"')
    expect(index).toContain('Sample PRD')
  })

  it('says None when there is no one-pager', () => {
    expect(readFileSync(path, 'utf8')).toContain('<dd data-meta="one-pager">None</dd>')
  })

  it('links the one-pager that the PRD comes from', async () => {
    newOnePager(root, { slug: 'sample', title: 'Sample & more', owner: 'J', date: '2026-10-20' })
    const args = [
      'new',
      'linked',
      '--title',
      'L',
      '--owner',
      'J',
      '--date',
      '2026-10-23',
      '--one-pager',
    ]
    await command.run([...args, 'docs/one-pagers/2026-10-20-sample/'], io(root))
    const text = readFileSync(join(root, 'docs/prd/2026-10-23-linked/index.html'), 'utf8')
    expect(text).toContain(
      '<dd data-meta="one-pager"><a href="../../one-pagers/2026-10-20-sample/index.html">Sample &amp; more</a></dd>',
    )
    expect(() => command.run([...args.with(1, 'gone'), 'docs/one-pagers/nope'], io(root))).toThrow(
      /one-pager/,
    )
    expect(() => command.run([...args.with(1, 'out'), '../outside'], io(root))).toThrow(UsageError)
  })

  it('prints a notice when the one-pager is not approved, and the regimes that it used', async () => {
    newOnePager(root, { slug: 'plan', title: 'Plan', owner: 'J', date: '2026-10-20' })
    const args = ['--title', 'L', '--owner', 'J', '--date', '2026-10-23', '--one-pager']
    const draft = io(root)
    await command.run(['new', 'early', ...args, 'docs/one-pagers/2026-10-20-plan'], draft)
    expect(draft.lines).toEqual(['docs/prd/2026-10-23-early/index.html'])
    expect(draft.errors.join('\n')).toMatch(/one-pager.*status draft.*not approved.*Draft/)
    expect(draft.errors.join('\n')).toMatch(/regimes: none/)
    const page = join(root, 'docs/one-pagers/2026-10-20-plan/index.html')
    writeFileSync(
      page,
      readFileSync(page, 'utf8').replace('data-status="draft"', 'data-status="approved"'),
    )
    const approved = io(root)
    await command.run(['new', 'late', ...args, 'docs/one-pagers/2026-10-20-plan'], approved)
    expect(approved.errors.join('\n')).not.toMatch(/not approved/)
  })

  it('marks a greenfield PRD and uses the landscape section', async () => {
    await command.run(
      ['new', 'green', '--title', 'G', '--owner', 'J', '--date', '2026-10-23', '--greenfield'],
      io(root),
    )
    const text = readFileSync(join(root, 'docs/prd/2026-10-23-green/index.html'), 'utf8')
    expect(text).toContain('<meta name="prd:kind" content="greenfield">')
    expect(text).toContain('<section id="landscape">')
    expect(text).not.toContain('<section id="current-state">')
    expect(STYLE_BLOCK.replace(SCRIPT_BLOCK.replace(text, ''), '')).not.toContain(
      'data-state="current"',
    )
  })

  it('makes one compliance row for each regime of the config', async () => {
    // No config: no regime, so no compliance section.
    expect(readFileSync(path, 'utf8')).not.toContain('id="compliance"')
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({ prd: { regimes: ['SOC 2'] } }),
    )
    await command.run(
      ['new', 'soc', '--title', 'S', '--owner', 'J', '--date', '2026-10-23'],
      io(root),
    )
    const soc = readFileSync(join(root, 'docs/prd/2026-10-23-soc/index.html'), 'utf8')
    expect(soc).toContain('<tr data-regime="soc-2" data-applies="tbd"><td>SOC 2</td>')
    expect(soc).not.toContain('data-regime="gdpr"')
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ prd: { regimes: [] } }))
    await command.run(
      ['new', 'none', '--title', 'N', '--owner', 'J', '--date', '2026-10-23'],
      io(root),
    )
    expect(readFileSync(join(root, 'docs/prd/2026-10-23-none/index.html'), 'utf8')).not.toContain(
      'id="compliance"',
    )
  })

  it('leaves no folder when Mermaid is missing, so a second try works', () => {
    const spy = vi.spyOn(vendor, 'dir').mockImplementation(() => {
      throw new UsageError('mermaid is missing')
    })
    const opts = { slug: 'retry', title: 'Retry', owner: 'Joe', date: '2026-10-23' }
    expect(() => newPrd(root, opts)).toThrow(UsageError)
    expect(existsSync(join(root, 'docs/prd/2026-10-23-retry'))).toBe(false)
    spy.mockRestore()
    expect(existsSync(newPrd(root, opts))).toBe(true)
  })
})

describe('prd build', () => {
  const PAGE = 'docs/prd/2026-10-23-sample/index.html'
  const assets = () => join(root, 'docs/prd/_assets')
  const version = () => {
    const pkg = createRequire(import.meta.url).resolve('mermaid/package.json')
    return (JSON.parse(readFileSync(pkg, 'utf8')) as { version: string }).version
  }

  it('puts the runtime into the page and gives the same text a second time', async () => {
    const out = io(root)
    expect(await command.run(['build', PAGE], out)).toBe(0)
    const once = readFileSync(path, 'utf8')
    expect(once).toContain('class Diagram')
    expect(once).toContain('--accent:')
    const block = SCRIPT_BLOCK.read(once)!
    // The Mermaid file, the page data, base.js, markdown.js, prd.js and share.js: no script closes
    // before its end.
    expect(block.match(/<\/script/gi)).toHaveLength(6)
    expect(await command.run(['build', PAGE], out)).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe(once)
    expect(out.lines).toEqual([`built ${PAGE}`, `built ${PAGE}`])
    // The folder of the page is a permitted argument too.
    expect(await command.run(['build', 'docs/prd/2026-10-23-sample'], out)).toBe(0)
    expect(readFileSync(path, 'utf8')).toBe(once)
  })

  it('loads Mermaid from the shared asset file, so the page stays small', async () => {
    await command.run(['build', PAGE], io(root))
    const text = readFileSync(path, 'utf8')
    expect(text).toContain('<script src="../_assets/mermaid.min.js"></script>')
    expect(text).toContain(`<!-- mermaid ${version()}:`)
    expect(text.length).toBeLessThan(200_000)
    expect(readFileSync(join(assets(), 'mermaid.min.js')).length).toBeGreaterThan(1_000_000)
    const licence = readFileSync(join(assets(), 'mermaid.LICENSE.txt'), 'utf8')
    expect(licence).toContain(`mermaid ${version()}\n`)
    expect(licence).toContain('Copyright (c) 2014 - 2022 Knut Sveidqvist')
    // The index lists pages only.
    expect(readFileSync(join(root, 'docs/prd/index.html'), 'utf8')).not.toContain('_assets')
  })

  it('writes the asset again when it is missing or is of a different Mermaid version', async () => {
    await command.run(['build', PAGE], io(root))
    writeFileSync(join(assets(), 'mermaid.LICENSE.txt'), 'mermaid 0.0.1\n\nold')
    writeFileSync(join(assets(), 'mermaid.min.js'), 'old')
    expect(vendorErrors(path, 'prd').join()).toMatch(/prd build/)
    syncVendor(path)
    expect(readFileSync(join(assets(), 'mermaid.min.js')).length).toBeGreaterThan(1_000_000)
    expect(vendorErrors(path, 'prd')).toEqual([])
  })

  it('check fails with a clear message when the asset is missing', async () => {
    writeFileSync(path, fill(path, root))
    rmSync(assets(), { recursive: true })
    const out = io(root)
    expect(await command.run(['check', PAGE], out)).toBe(1)
    expect(out.lines.join('\n')).toMatch(/_assets\/mermaid\.min\.js is missing.*prd build/)
  })

  it('--inline writes one portable file next to the page, and the page stays small', async () => {
    const out = io(root)
    expect(await command.run(['build', PAGE, '--inline'], out)).toBe(0)
    const inline = join(dirname(path), 'index.inline.html')
    expect(out.lines).toEqual([
      `built ${PAGE}`,
      'built docs/prd/2026-10-23-sample/index.inline.html',
    ])
    const block = SCRIPT_BLOCK.read(readFileSync(inline, 'utf8'))!
    expect(block.length).toBeGreaterThan(1_000_000)
    expect(block).not.toContain('_assets')
    expect(block).toContain('Copyright (c) 2014 - 2022 Knut Sveidqvist')
    expect(block).toContain(`<!-- mermaid ${version()}\n`)
    expect(readFileSync(path, 'utf8').length).toBeLessThan(200_000)
    expect(readFileSync(join(root, 'docs/prd/index.html'), 'utf8')).not.toContain('index.inline')
  })

  it('tells the user how to install Mermaid when it is missing', () => {
    vi.spyOn(vendor, 'dir').mockReturnValue(join(root, 'no-mermaid'))
    expect(() => buildPage(readFileSync(path, 'utf8'), root)).toThrow(/mermaid.*install/i)
  })

  it('uses the livery of the repo', async () => {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({ livery: { accent: '#0ea5e9', name: 'Demo' } }),
    )
    await command.run(['build', 'docs/prd/2026-10-23-sample/index.html'], io(root))
    const text = readFileSync(path, 'utf8')
    expect(text).toContain('--accent:#0ea5e9')
    expect(text).toContain('Demo')
  })

  it('writes the index again', async () => {
    writeFileSync(path, fill(path, root).replace('<h1>Sample PRD</h1>', '<h1>New Name</h1>'))
    await command.run(['build', 'docs/prd/2026-10-23-sample/index.html'], io(root))
    expect(readFileSync(join(dirname(dirname(path)), 'index.html'), 'utf8')).toContain('New Name')
  })

  it('fails for a file that is not there or has no markers', () => {
    expect(() => command.run(['build', 'docs/prd/nope/index.html'], io(root))).toThrow(UsageError)
    writeFileSync(join(root, 'plain.html'), '<h1>x</h1>')
    expect(() => command.run(['build', 'plain.html'], io(root))).toThrow(/markers/)
    expect(() => command.run(['build'], io(root))).toThrow(UsageError)
    expect(() => command.run(['frobnicate'], io(root))).toThrow(UsageError)
  })
})

describe('prd check command', () => {
  it('gives 0 for a good page and 1 with one line for each problem', async () => {
    writeFileSync(path, fill(path, root))
    const good = io(root)
    expect(await command.run(['check', 'docs/prd/2026-10-23-sample/index.html'], good)).toBe(0)
    expect(good.lines).toEqual(['docs/prd/2026-10-23-sample/index.html: ok'])
    writeFileSync(path, fill(path, root).replace('id="FR-1"', 'id="FR-one"'))
    const bad = io(root)
    expect(await command.run(['check', 'docs/prd/2026-10-23-sample/index.html'], bad)).toBe(1)
    expect(bad.lines[0]).toMatch(/: \d+ problems?$/)
    expect(bad.lines.slice(1).every(l => l.startsWith('  - '))).toBe(true)
  })
})
