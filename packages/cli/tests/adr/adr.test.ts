import { stripCrumbs } from '../../src/core/crumbs'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { checkFile, newAdr } from '../../src/adr/adr'
import { command } from '../../src/commands/adr'
import { UsageError } from '../../src/core/command'
import { parse } from '../../src/core/html'
import { newPrd } from '../../src/prd/new'
import { fill, has, io, makeRepo } from '../prd/helpers'

let root: string
let path: string
let base: string

const create = (slug: string, extra: Partial<Parameters<typeof newAdr>[1]> = {}): string =>
  newAdr(root, { slug, title: 'Queue Choice', owner: 'Joe', date: '2026-10-24', ...extra })
const check = (text: string): string[] => {
  writeFileSync(path, text)
  return checkFile(path, root)
}

beforeEach(() => {
  root = makeRepo()
  path = create('queue-choice')
  base = fill(path, root, 'adr')
})

describe('adr new', () => {
  it('gives each ADR the next number', () => {
    expect(path).toBe(join(root, 'docs/adr/0001-queue-choice/index.html'))
    const second = readFileSync(create('cache-choice'), 'utf8')
    expect(second).toContain('ADR-0002')
    expect(second).toContain('<meta name="adr:number" content="0002">')
  })

  it('takes one more than the highest folder number', () => {
    mkdirSync(join(root, 'docs/adr/0007-older'))
    expect(create('log-choice')).toContain('0008-log-choice')
  })

  it('counts a folder whose slug has a form that the CLI does not write', () => {
    mkdirSync(join(root, 'docs/adr/0009-OAuth_Flow'))
    expect(create('log-choice')).toContain('0010-log-choice')
  })

  it('counts the Markdown ADRs, so a new page does not get the number of one of them', () => {
    writeFileSync(join(root, 'docs/adr/0007-old-markdown.md'), '# 7. Old')
    expect(create('log-choice')).toContain('0008-log-choice')
    writeFileSync(join(root, 'docs/adr/README.md'), '# ADRs')
    writeFileSync(join(root, 'docs/adr/12-short.md'), '# Not a number of an ADR')
    expect(create('cache-choice')).toContain('0009-cache-choice')
  })

  it('uses the docs folder of the config', () => {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({ docs: { adr: 'decisions' } }),
    )
    expect(create('moved')).toBe(join(root, 'decisions/0001-moved/index.html'))
  })

  it('leaves a small page with empty runtime blocks, and the build gives it the runtime', async () => {
    const fresh = readFileSync(path, 'utf8')
    expect(fresh).toContain('<!-- skillsaw:script --><!-- /skillsaw:script -->')
    expect(fresh.length).toBeLessThan(8000)
    await command.run(['build', 'docs/adr/0001-queue-choice'], io(root))
    const text = readFileSync(path, 'utf8')
    expect(text).toContain('--accent:')
    expect(text).toContain('class Diagram')
    expect(text).toContain('<link rel="icon" href="data:image/svg+xml;base64,')
    expect(text).toContain('<script src="../_assets/mermaid.min.js"></script>')
    expect(existsSync(join(root, 'docs/adr/_assets/mermaid.min.js'))).toBe(true)
    expect(existsSync(join(root, 'docs/adr/_assets/mermaid.LICENSE.txt'))).toBe(true)
    // The folder of the assets does not count as an ADR number, and the index does not list it.
    expect(create('next')).toContain('0002-next')
    expect(readFileSync(join(root, 'docs/adr/index.html'), 'utf8')).not.toContain('_assets')
  })

  it('adds the ADR to the index', () => {
    const index = readFileSync(join(root, 'docs/adr/index.html'), 'utf8')
    expect(index).toContain('"href":"0001-queue-choice/index.html"')
    expect(index).toContain('ADR index')
  })

  it('says None when there is no PRD, and links a PRD that is given', () => {
    expect(readFileSync(path, 'utf8')).toContain('<dd data-meta="prd">None</dd>')
    newPrd(root, { slug: 'sample', title: 'Sample', owner: 'Joe', date: '2026-10-23' })
    const linked = readFileSync(create('linked', { prd: 'docs/prd/2026-10-23-sample' }), 'utf8')
    expect(linked).toContain('href="../../prd/2026-10-23-sample/index.html"')
    expect(() => create('x', { prd: 'docs/prd/nope' })).toThrow(UsageError)
  })

  it('with --decision, writes the ADR link on that decision card of the PRD', () => {
    const prd = newPrd(root, { slug: 'sample', title: 'Sample', owner: 'Joe', date: '2026-10-23' })
    const opts = { prd: 'docs/prd/2026-10-23-sample', decision: 'DEC-2' }
    create('linked', opts)
    const text = readFileSync(prd, 'utf8')
    const card = /<article class="decision" id="DEC-2".*?<\/article>/s.exec(text)![0]
    expect(card).toContain(
      '<p class="adr">Recorded in <a href="../../adr/0002-linked/index.html">ADR-0002</a>.</p>',
    )
    expect(/<article class="decision" id="DEC-1".*?<\/article>/s.exec(text)![0]).not.toContain(
      'class="adr"',
    )
    // A second ADR for the same decision replaces the line.
    create('again', opts)
    const again = /<article class="decision" id="DEC-2".*?<\/article>/s.exec(
      readFileSync(prd, 'utf8'),
    )![0]
    expect(again.match(/class="adr"/g)).toHaveLength(1)
    expect(again).toContain('0003-again')
    expect(() => create('lost', { ...opts, decision: 'DEC-9' })).toThrow(/DEC-9/)
    expect(() => create('alone', { decision: 'DEC-1' })).toThrow(/--prd/)
    expect(existsSync(join(root, 'docs/adr/0004-lost'))).toBe(false)
  })

  it('refuses a bad slug and a bad date', () => {
    expect(() => create('Bad Slug')).toThrow(UsageError)
    expect(() => create('ok', { date: '24/10/2026' })).toThrow(/YYYY-MM-DD/)
  })
})

describe('the template', () => {
  const doc = () => parse(readFileSync(path, 'utf8'))
  const section = (id: string) => doc().byId(id)!

  it('has the shared top with no picture, and the decision in a callout under the header', () => {
    const page = doc()
    const header = page.findAll('header')[0]!
    expect(header.findAll(undefined, 'tldr')).toEqual([])
    expect(header.findAll('img')).toEqual([])
    const main = page.findAll('main')[0]!.elements()
    const next = main[main.indexOf(header) + 1]!
    expect(next.attrs.id).toBe('decide')
    expect([...next.classes()]).toEqual(['callout', 'ok'])
    expect(next.findAll('p', 'chosen')).toHaveLength(1)
  })

  it('gives each section an h2 as the first child, then a one-line summary', () => {
    for (const sec of doc().findAll('section')) {
      const [h2, summary] = sec.elements()
      expect(h2!.tag, sec.attrs.id).toBe('h2')
      expect(summary!.tag, sec.attrs.id).toBe('p')
    }
  })

  it('puts the detail in folds, and the interview record and changelog in closed folds', () => {
    for (const id of ['context', 'confirmation', 'interview', 'changelog']) {
      const fold = section(id).findAll('details', 'more')[0]
      expect(fold, id).toBeDefined()
      expect(fold!.attrs.open, id).toBeUndefined()
      expect(fold!.findAll('summary')[0]!.text(), id).toMatch(/^Show /)
      expect(fold!.findAll('div', 'more-body'), id).toHaveLength(1)
    }
    const interview = section('interview').findAll('details', 'more')[0]!
    expect(interview.findAll('table', 'interview')).toHaveLength(1)
    expect(section('interview').elements()[1]!.text()).toMatch(/questions made this ADR/)
  })
})

describe('adr command', () => {
  it('new prints the path, build and check give their result', async () => {
    const out = io(root)
    const args = [
      'new',
      'cache-choice',
      '--title',
      'Cache <Choice>',
      '--owner',
      'Ann',
      '--date',
      '2026-10-25',
    ]
    expect(await command.run(args, out)).toBe(0)
    expect(out.lines).toEqual(['docs/adr/0002-cache-choice/index.html'])
    expect(readFileSync(join(root, out.lines[0]!), 'utf8')).toContain(
      '<h1>Cache &lt;Choice&gt;</h1>',
    )
    expect(await command.run(['check', out.lines[0]!], out)).toBe(1)
    writeFileSync(path, base)
    const good = io(root)
    expect(await command.run(['build', 'docs/adr/0001-queue-choice/index.html'], good)).toBe(0)
    expect(await command.run(['check', 'docs/adr/0001-queue-choice/index.html'], good)).toBe(0)
    expect(good.lines).toEqual([
      'built docs/adr/0001-queue-choice/index.html',
      'docs/adr/0001-queue-choice/index.html: ok',
    ])
    // The tree in the crumb block now also lists the second ADR; the rest of the page is the same.
    expect(stripCrumbs(readFileSync(path, 'utf8'))).toBe(stripCrumbs(base))
    expect(() => command.run(['new', 'x', '--title', 'X'], io(root))).toThrow(UsageError)
    expect(() => command.run(['row', 'x'], io(root))).toThrow(UsageError)
  })

  it('build writes the index again', async () => {
    writeFileSync(
      path,
      base.replace(
        'data-status="proposed"><span class="tag">Proposed',
        'data-status="accepted"><span class="tag">Accepted',
      ),
    )
    await command.run(['build', 'docs/adr/0001-queue-choice/index.html'], io(root))
    expect(readFileSync(join(root, 'docs/adr/index.html'), 'utf8')).toContain('"state":"accepted"')
  })
})

describe('adr check', () => {
  it('passes the filled template and fails the new template', () => {
    expect(has(checkFile(path, root), 'placeholder')).toBe(true)
    expect(check(base)).toEqual([])
  })

  it('finds a missing or empty section', () => {
    expect(
      has(check(base.replace(/<section id="confirmation">.*?<\/section>/s, '')), '#confirmation'),
    ).toBe(true)
    const empty = base.replace(
      /(<section id="confirmation">\s*<h2>.*?<\/h2>).*?(<\/section>)/s,
      '$1$2',
    )
    expect(has(check(empty), '#confirmation')).toBe(true)
  })

  it('needs two options', () => {
    const text = base.replace(/<article class="option" id="OPT-2">.*?<\/article>/s, '')
    expect(has(check(text), 'at least two options')).toBe(true)
  })

  it('needs a decision that names a known option', () => {
    const text = base.replace(
      'class="chosen" data-option="OPT-1"',
      'class="chosen" data-option="OPT-9"',
    )
    expect(has(check(text), 'OPT-9')).toBe(true)
  })

  it('needs a score for each driver and option in the matrix', () => {
    expect(
      has(check(base.replace('<td data-score="neutral">', '<td data-score="great">')), 'score'),
    ).toBe(true)
    expect(has(check(base.replace(/<tr data-driver="D-2">.*?<\/tr>/s, '')), 'D-2', 'matrix')).toBe(
      true,
    )
    expect(
      has(check(base.replace('<td data-score="bad">filled</td></tr>', '</tr>')), 'D-1', 'OPT-2'),
    ).toBe(true)
  })

  it('needs a kind on each consequence', () => {
    expect(has(check(base.replace('<li data-kind="bad">', '<li>')), 'consequence')).toBe(true)
  })

  it('checks the status, and the link of a superseded ADR', () => {
    const shipped = base.replace(
      '<dd data-meta="status" data-status="proposed">',
      '<dd data-meta="status" data-status="shipped">',
    )
    expect(has(check(shipped), 'status')).toBe(true)
    const superseded = base.replace(
      'data-status="proposed"><span class="tag">Proposed</span>',
      'data-status="superseded"><span class="tag">Superseded</span>',
    )
    expect(has(check(superseded), 'superseded')).toBe(true)
    const by = superseded.replace(
      '<span class="tag">Superseded</span>',
      '<span class="tag">Superseded</span> by <a href="../0002-next/index.html">ADR-0002</a>',
    )
    expect(has(check(by), 'superseded')).toBe(true)
    mkdirSync(join(root, 'docs/adr/0002-next'))
    writeFileSync(join(root, 'docs/adr/0002-next/index.html'), '<p>next</p>')
    expect(check(by)).toEqual([])
  })

  it('refuses a superseded ADR that links itself', () => {
    const self = base.replace(
      'data-status="proposed"><span class="tag">Proposed</span>',
      'data-status="superseded"><span class="tag">Superseded</span> by <a href="index.html">this</a>',
    )
    expect(check(self)).toEqual([
      'a superseded ADR links the ADR that replaced it in the status cell',
    ])
  })

  it('gives one line for each broken rule of the options, in order', () => {
    const errors = (from: string | RegExp, to: string) => check(base.replace(from, to))
    expect(errors(/<ol class="drivers">[\s\S]*?<\/ol>/, '<ol class="drivers"></ol>')).toEqual([
      '#drivers needs at least one li with an id such as D-1',
      'matrix row D-1 is not a driver',
      'matrix row D-2 is not a driver',
    ])
    expect(errors(/id="OPT-2"/, 'id="B"').slice(0, 2)).toEqual([
      'option id "B" must look like OPT-1',
      'matrix columns OPT-1, OPT-2 must be the options OPT-1, B',
    ])
    expect(errors(/<ul class="pros">[\s\S]*?<\/ul>/, '')).toEqual([
      'OPT-1 needs at least one item in ul.pros',
    ])
    expect(errors(/<table class="matrix">[\s\S]*?<\/table>/, '')).toEqual([
      '#options needs a table.matrix with a score for each option and each driver',
    ])
    expect(errors(/<p class="chosen"[^>]*>/, '<p>')).toEqual([
      '#decision needs p.chosen with data-option="OPT-n"',
    ])
  })

  it('finds sections out of order, no consequence and a header with no prd cell', () => {
    const drivers = /<section id="drivers">[\s\S]*?<\/section>/.exec(base)![0]
    const moved = base.replace(drivers, '').replace('<section id="context">', `${drivers}$&`)
    expect(check(moved)).toEqual([
      'sections are out of order; expected context, drivers, options, decision, consequences, confirmation, interview, changelog',
    ])
    expect(check(base.replace(/<ul class="consequences">/, '<ul>'))).toEqual([
      '#consequences needs ul.consequences with at least one item',
    ])
    expect(check(base.replace('<dd data-meta="prd">None</dd>', ''))).toEqual([
      'header is missing prd (a PRD link, or None)',
    ])
  })

  it('needs the number of the folder', () => {
    expect(has(check(base.replace('content="0001"', 'content="0007"')), 'number')).toBe(true)
  })

  it('needs the PRD link in the two directions', () => {
    const dir = join(root, 'docs/prd/2026-10-23-sample')
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'index.html'), '<dd data-meta="related">None</dd>')
    const linked = base.replace(
      '<dd data-meta="prd">None</dd>',
      '<dd data-meta="prd"><a href="../../prd/2026-10-23-sample/index.html">Sample</a></dd>',
    )
    expect(has(check(linked), 'does not list')).toBe(true)
    writeFileSync(
      join(dir, 'index.html'),
      '<dd data-meta="related"><a href="../../adr/0001-queue-choice/index.html">ADR-0001</a></dd>',
    )
    expect(check(linked)).toEqual([])
    expect(has(check(linked.replace('2026-10-23-sample', '2026-01-01-gone')), 'PRD')).toBe(true)
    expect(
      has(
        check(base.replace('<dd data-meta="prd">None</dd>', '<dd data-meta="prd">Later</dd>')),
        'prd',
        'None',
      ),
    ).toBe(true)
  })

  it('verifies the cited paths', () => {
    const text = base.replace('<p>filled</p>', '<p><code class="path">src/app.py:9</code></p>')
    expect(has(check(text), 'past the end')).toBe(true)
  })

  it('needs the interview record: one row of question, answer and source', () => {
    expect(
      has(check(base.replace(/<section id="interview">.*?<\/section>/s, '')), '#interview'),
    ).toBe(true)
    const nothing = base.replace(/(<table class="interview">.*?<tbody>).*?(<\/tbody>)/s, '$1$2')
    expect(has(check(nothing), '#interview', 'source')).toBe(true)
  })

  it('permits reqs in a diagram only for requirement ids of the linked PRD', () => {
    const figure = (req: string) =>
      '<figure class="uml" id="fig-x" data-title="X"><script type="text/x-mermaid">\n' +
      'classDiagram\n  class A\n</script><script type="application/json" class="uml-details">' +
      `{"A": {"title": "A", "summary": "a", "body": "a", "reqs": ["${req}"]}}</script></figure>`
    const withFigure = (text: string, req: string) =>
      text.replace('<h2>Context</h2>', '<h2>Context</h2>' + figure(req))
    expect(has(check(withFigure(base, 'FR-1')), 'fig-x', 'FR-1', 'links no PRD')).toBe(true)

    const dir = join(root, 'docs/prd/2026-10-23-sample')
    mkdirSync(dir, { recursive: true })
    writeFileSync(
      join(dir, 'index.html'),
      '<dd data-meta="related"><a href="../../adr/0001-queue-choice/index.html">ADR-0001</a></dd>' +
        '<article class="req" id="FR-1"></article>',
    )
    const linked = base.replace(
      '<dd data-meta="prd">None</dd>',
      '<dd data-meta="prd"><a href="../../prd/2026-10-23-sample/index.html">Sample</a></dd>',
    )
    expect(check(withFigure(linked, 'FR-1'))).toEqual([])
    expect(has(check(withFigure(linked, 'FR-9')), 'fig-x', 'FR-9', 'linked PRD')).toBe(true)
  })

  it('finds a runtime that is not current', () => {
    expect(has(check(base.replace('class Diagram', 'class Diagrm')), 'adr build')).toBe(true)
  })
})
