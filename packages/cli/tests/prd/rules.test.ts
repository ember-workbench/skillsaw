import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import { checkHeader, checkInterview, checkText } from '../../src/prd/check'
import { checkDataApi } from '../../src/prd/check-data'
import { checkDecisions } from '../../src/prd/check-decisions'
import { checkCompliance, checkFuture } from '../../src/prd/check-future'
import { checkUi } from '../../src/prd/check-ui'
import { checkRequirements, checkWorkItems } from '../../src/prd/check-work'
import { runPages } from '../../src/prd/cli'
import { checkDiagrams, checkPath, diagramDiff, diagramElements } from '../../src/prd/diagrams'
import { onePagerNotice, pageLink } from '../../src/prd/new'
import { applyPrdTests, prdTestWarnings } from '../../src/prd/tests'
import { io, makeRepo } from './helpers'

const root = makeRepo()
const path = join(root, 'docs/prd/x/index.html')
const page = (dir: string, html: string) => {
  mkdirSync(join(root, dir), { recursive: true })
  writeFileSync(join(root, dir, 'index.html'), html)
}

describe('the rules of the work items', () => {
  const errors = (html: string) => checkWorkItems(parse(html), [], new Set())

  it('names each part of a work item that is not good', () => {
    expect(errors('<article class="work"></article>')).toEqual([
      'work item id "" must look like WI-1',
      ' has no title (h3)',
      ' covers no requirements (data-reqs)',
      ' needs a data-team',
    ])
    const item = (attrs: string, h3 = 'T') =>
      `<article class="work" id="WI-1" data-team="A" data-reqs="FR-1" ${attrs}><h3>WI-1 ${h3}</h3></article>`
    const known = (html: string) => checkWorkItems(parse(html), ['FR-1'], new Set())
    expect(known(item(''))).toEqual([])
    expect(known(item('').repeat(2))).toEqual(Array(2).fill('duplicate work item id WI-1'))
    expect(known(item('', ''))).toEqual(['WI-1 has no title (h3)'])
    expect(known(item('data-estimate="2"', 'T <span class="pts">3 days</span>'))).toEqual([
      'WI-1 shows 3 days, but its data-estimate is 2',
    ])
    expect(known(item('data-estimate="2"', 'T <span class="pts">soon</span>'))).toEqual([])
    expect(known(item('data-estimate="x"', 'T <span class="pts">3 days</span>'))).toEqual([
      'WI-1 data-estimate must be a number of days',
    ])
    expect(known(item('data-estimate-min="1" data-estimate-max="x"'))).toEqual([
      'WI-1 data-estimate-max must be a number of days',
    ])
    expect(known(item('data-estimate-min="1" data-estimate-max="2"'))).toEqual([])
    expect(known(item('data-estimate-max="2"'))).toEqual([
      'WI-1 needs data-estimate-min and data-estimate-max together',
    ])
    expect(known(item('data-estimate="5" data-estimate-min="6" data-estimate-max="4"'))).toEqual([
      'WI-1 data-estimate-min (6) must not be over data-estimate (5)',
      'WI-1 data-estimate (5) must not be over data-estimate-max (4)',
    ])
    expect(known(item('data-state="x" data-issue="http://a" data-depends="WI-9"'))).toEqual([
      expect.stringMatching(/^WI-1 data-state must be one of: triage, /),
      'WI-1 data-issue must be the https URL of its issue in your tracker',
      'WI-1 depends on unknown work item WI-9',
    ])
    expect(known(item('data-depends="WI-1"'))).toEqual(['work item dependencies form a cycle'])
    expect(checkWorkItems(parse(''), ['FR-1', 'FR-2'], new Set(['FR-2']))).toEqual([
      'FR-1 is not covered by any work item or future work',
    ])
  })

  it('names each part of a requirement that is not good', () => {
    const step = (...words: string[]) => `<li>${words.map(w => `<b>${w}</b> x<br>`).join('')}</li>`
    const req = (id: string, ...items: string[]) =>
      `<article class="req" id="${id}"><ul class="ac">${items.join('')}</ul></article>`
    const check = (html: string) => checkRequirements(parse(html))
    expect(check(req('FR-1', step('Given', 'And', 'When', 'Then', 'But')))).toEqual({
      errors: [],
      reqIds: ['FR-1'],
    })
    expect(check('<article class="req"></article>').errors).toEqual([
      'requirement id "" must look like FR-1 or NFR-1',
      ' has no acceptance criteria (ul.ac)',
      'no functional requirements (FR-n)',
    ])
    const good = step('Given', 'When', 'Then')
    expect(check(req('FR-1', good) + req('FR-1', good)).errors).toEqual([
      'duplicate requirement id FR-1',
    ])
    const at = 'FR-1 acceptance criterion'
    expect(check(req('FR-1', '<li>x</li>', step('When', 'Given', 'Then'))).errors).toEqual([
      `${at} is missing Given/When/Then`,
      `${at} must start with Given`,
      `${at} steps are out of order; write Given, then When, then Then`,
    ])
    expect(check(req('FR-1', '<li><b>Given</b><b>Then</b></li>')).errors).toEqual([
      `${at} is missing When`,
      `${at}: put each Given/When/Then/And/But step on its own line, with <br> at its end`,
    ])
  })

  it('names each part of a future item that is not good', () => {
    const { errors: found, covered } = checkFuture(
      parse(
        `<article class="future" data-reqs="FR-9"></article><article class="work" id="WI-1"></article>
         <article class="future" id="FW-1" data-kind="spike" data-depends="WI-1 WI-2"><h3>FW-1 A</h3></article>
         <article class="future" id="FW-1" data-kind="spike" data-timebox="2w"><h3>B</h3><p class="decides">Decides: x</p></article>
         <article class="future" id="FW-2" data-kind="stretch" data-depends="FW-1"><h3>C</h3></article>`,
      ),
      [],
    )
    expect(found).toEqual([
      'future work id "" must look like FW-1',
      ' has no title (h3)',
      ' data-kind must be spike (research) or stretch (a stretch goal), not ""',
      ' links unknown requirement FR-9',
      'duplicate future work id FW-1',
      'FW-1 is a spike, so it needs data-timebox in days or weeks (5d, 2w)',
      'FW-1 is a spike, so it needs <p class="decides"> that says what it decides',
      'FW-1 depends on unknown item WI-2',
      'duplicate future work id FW-1',
    ])
    expect([...covered]).toEqual(['FR-9'])
  })
})

describe('the rules of the compliance table', () => {
  const row = (applies: string, cells: string) =>
    `<table><tr data-regime="gdpr" ${applies}>${cells}</tr></table>`
  const check = (html: string, status = 'draft') =>
    checkCompliance(parse(html), ['NFR-1'], status, ['GDPR'])

  it('names each part of a row that is not good', () => {
    const three = '<td>a</td><td>b</td><td>c <a>x</a></td>'
    expect(check('')).toEqual(['#compliance has no GDPR row (<tr data-regime="gdpr">)'])
    expect(check(row('', '<td>a</td>'))).toEqual([
      'GDPR data-applies must be yes, no or tbd, not ""',
      'GDPR needs a reason in its third cell',
    ])
    expect(check(row('data-applies="no"', '<td></td><td></td><td> </td>'))).toEqual([
      'GDPR needs a reason in its third cell',
    ])
    expect(check(row('data-applies="yes"', three))).toEqual([
      'GDPR applies, so link the requirement that handles it (<a href="#NFR-1">)',
    ])
    expect(check(row('data-applies="yes"', three.replace('<a>', '<a href="#NFR-1">')))).toEqual([])
    expect(check(row('data-applies="no"', three.replace('<a>', '<a href="#NFR-2">')))).toEqual([
      'GDPR links unknown requirement NFR-2',
    ])
    expect(check(row('data-applies="tbd"', three), 'in-review')).toEqual([])
    expect(check(row('data-applies="tbd"', three), 'shipped')).toEqual([
      'GDPR is still TBD; decide if it applies before the PRD is shipped',
    ])
  })
})

describe('the rules of the decisions', () => {
  it('names each part of a card that is not good', () => {
    const check = (html: string) => checkDecisions(parse(html), ['FR-1'])
    expect(check('')).toEqual([])
    expect(check('<section id="alternatives"></section>')).toEqual([
      '#alternatives needs at least one article.decision (a question with its options)',
    ])
    expect(check('<article class="decision"></article>')).toEqual([
      'decision id "" must look like DEC-1',
      ' needs data-kind: product or technical',
      ' needs at least two options in table.options',
      ' needs exactly one tr.chosen option, not 0',
      ' needs p.revisit: the signal that opens the decision again',
    ])
    const card = (id: string, kind: string, rows: string, more = '') =>
      `<article class="decision" id="${id}" data-kind="${kind}"><table class="options"><tr><th>h</th></tr>${rows}</table><p class="revisit">Revisit if: x</p>${more}</article>`
    const cells = (link: string) => `<td>a</td><td>b</td><td>c ${link}</td>`
    const chosen = `<tr class="chosen">${cells('<a href="#DEC-1">x</a><a href="y">y</a>')}</tr>`
    const nothing = `<tr class="do-nothing">${cells('')}</tr>`
    expect(check(card('DEC-1', 'product', chosen + nothing))).toEqual([])
    expect(check(card('DEC-1', 'technical', chosen + nothing))).toEqual([
      'DEC-1: do nothing is an option for product decisions only',
    ])
    expect(
      check(card('DEC-1', 'product', chosen.replace('#DEC-1', '#no') + '<tr><td>a</td></tr>')),
    ).toEqual([
      'DEC-1: the chosen option links #no, which is not in this PRD',
      'DEC-1: each option needs its name, cost and verdict',
      'DEC-1 is a product decision, so it needs a do nothing option (tr.do-nothing)',
    ])
    const empty = `<tr class="chosen"><td>a</td><td> </td><td>c<a>z</a></td></tr>`
    expect(check(card('DEC-1', 'product', empty + nothing, '<p class="adr"><a>x</a></p>'))).toEqual(
      [
        'DEC-1: the chosen option needs a link to where it is used (a section or requirement)',
        'DEC-1: each option needs its name, cost and verdict',
        'DEC-1: the ADR link must be a relative link to NNNN-slug/index.html of an ADR',
      ],
    )
    const adr = '<p class="adr"><a href="../../adr/0001-x/index.html">x</a></p>'
    const two = nothing.replace('do-nothing', 'x')
    expect(
      check(
        card('DEC-1', 'technical', chosen + two, adr) + card('DEC-2', 'product', chosen + nothing),
      ),
    ).toEqual(['#alternatives: put product decisions first, then technical ones'])
  })
})

describe('the rules of the UI section', () => {
  writeFileSync(join(root, 'src/a.png'), 'x')
  const check = (html: string, over: object = {}) =>
    checkUi(parse(`<section id="ui">${html}</section>`), {
      kind: 'standard',
      reqIds: [],
      status: 'draft',
      path,
      root,
      ...over,
    })
  const img = '<img src="../../../src/a.png" alt="A">'
  const prior = `<article class="prior" data-kind="standard"><h3> </h3><h3>P</h3>${img}<a class="source" href="http://p.dev">s</a></article>`
  const walk = '<a class="walkthrough" href="">W</a>'

  it('needs screens, a walkthrough and prior art, or a reason', () => {
    expect(checkUi(parse(''), {} as never)).toEqual([])
    expect(check('')).toEqual([
      '#ui has no screens; add a figure.screen, or a <p class="no-ui"> that says why no screen changes',
      '#ui needs a walkthrough link (<a class="walkthrough">)',
      '#ui needs prior art: at least one article.prior',
    ])
    expect(check(`<p class="no-ui">x</p>${prior}`)).toEqual([])
    expect(check(`<p class="no-ui">x</p>${prior}${walk}`, { status: 'shipped' })).toEqual([])
  })

  it('checks each walkthrough link', () => {
    const at = (href: string, status = 'draft') =>
      check(`<p class="no-ui">x</p>${prior}<a class="walkthrough" ${href}>W</a>`, { status })
    expect(at('')).toEqual([])
    expect(at('href="https://a.dev/w"')).toEqual([])
    expect(at('href="//a.dev"')).toEqual([
      'walkthrough link must be an https URL or a relative link, not //a.dev',
    ])
    expect(at('href="../../../src/a.png#x"')).toEqual([])
    expect(at('href="none.html"')).toEqual([
      'the walkthrough page none.html does not exist in the repo',
    ])
    expect(check(`<figure class="screen"></figure>${walk}${prior}`, { status: 'shipped' })[0]).toBe(
      'the walkthrough link is empty; a shipped PRD links the walkthrough of the built feature',
    )
  })

  it('names each part of a screen that is not good', () => {
    const screen = (html: string, kind = 'standard') => check(html + walk + prior, { kind })
    const who = '(screen without id)'
    expect(screen('<figure class="screen"><div class="screen-state"></div></figure>')).toEqual([
      'a figure.screen has no id',
      `${who} has no data-title`,
      `${who} has unknown screen data-state ""`,
      `${who} needs a proposed screen-state`,
      `${who} needs a before (current) state, or data-new if the screen is new`,
      `${who} needs data-where: where the screen is in the product and how people get to it`,
      `${who}  state needs an image with alt text, or an iframe of a mock-up page in the repo`,
    ])
    const good = (states: string[], attrs = '', shot = img) =>
      `<figure class="screen" id="s" data-title="S" data-where="w" ${attrs}>${states.map(st => `<div class="screen-state" data-state="${st}">${shot}</div>`).join('')}</figure>`
    expect(screen(good(['current', 'proposed']))).toEqual([])
    expect(screen(good(['proposed'], 'data-new'))).toEqual([])
    expect(screen(good(['proposed']), 'greenfield')).toEqual([])
    expect(screen(good(['current', 'proposed']), 'greenfield')).toEqual([
      's has a before (current) state, but greenfield screens are proposed only',
    ])
    expect(
      screen(good(['proposed'], 'data-new data-reqs="FR-1"', '<img><iframe></iframe>')),
    ).toEqual([
      's proposed state has an image without alt text',
      's proposed state image (no src) does not exist in the repo',
      's proposed state has an iframe without a title',
      's proposed state mock-up page (no src) does not exist in the repo',
      's links unknown requirement FR-1',
    ])
    const frame = (src: string) => `<iframe title="t" src="${src}"></iframe>`
    const shots = `<img alt="a" src="https://a/b"><img alt="a" src="data:image/png,x">${frame('../../../src/a.png')}`
    expect(screen(good(['proposed'], 'data-new', shots))).toEqual([])
    expect(screen(good(['proposed'], 'data-new', frame('/a') + frame('HTTP://b')))).toEqual(
      ['/a', 'HTTP://b'].map(
        src =>
          `s proposed state iframe must show a page of this repo through a relative link, not ${src}`,
      ),
    )
  })

  it('names each part of the prior art that is not good', () => {
    expect(
      check(`<p class="no-ui">x</p><article class="prior"><a class="source">x</a></article>`),
    ).toEqual([
      'an article.prior has no product name (h3)',
      'prior art "" needs an example to look at: an image with alt text or an iframe of a mock-up page',
      'prior art "" needs data-kind competitor or standard: cite a product or a known UX standard',
      'prior art "" needs a source: <a class="source" href="https://…"> to the thing that it describes',
    ])
  })
})

describe('the rules of the data model and the API', () => {
  const check = (html: string, more = '') =>
    checkDataApi(parse(`<section id="data-api">${html}</section>${more}`), ['FR-1'])
  const none = '<p class="no-change">x</p>'
  const model = `<div class="data-model">${none}</div>`
  const uml = (code: string, details = '{}', attrs = 'id="f" data-layer="backend"') =>
    `<figure class="uml" ${attrs}>${code}<script class="uml-details" type="application/json">${details}</script></figure>`
  const source = (code: string, state = '') =>
    `<script type="text/x-mermaid"${state && ` data-state="${state}"`}>${code}</script>`

  it('needs the two subsections', () => {
    expect(checkDataApi(parse(''), [])).toEqual([])
    expect(check('')).toEqual([
      '#data-api needs a div.data-model subsection (h3#data-model)',
      '#data-api needs a div.api subsection (h3#api)',
    ])
    expect(check('<div class="data-model"></div><div class="api"></div>')).toEqual([
      'div.data-model needs a diagram, or p.no-change that says why the data model does not change',
      'div.api needs a details.endpoint for each added, changed or removed endpoint, function or command, or p.no-change',
    ])
    expect(check(`${model}<div class="api">${none}</div>`)).toEqual([])
    const ui = (html: string) =>
      check(`${model}<div class="api">${none}</div>`, `<section id="ui">${html}</section>`)
    expect(ui('<p class="no-ui">x</p>')).toEqual([])
    expect(ui('')).toEqual([
      'the UI changes, so #data-api needs a div.frontend with a frontend class diagram (figure.uml data-layer="frontend")',
    ])
  })

  it('needs members and a why for the classes and the entities that change', () => {
    const at = (html: string) => check(`${model.replace(none, html)}<div class="api">${none}</div>`)
    expect(at('<figure class="uml"></figure>')).toEqual([])
    expect(at(uml(source('flowchart LR\nA')))).toEqual([])
    const cls = 'classDiagram\nclass A { x }\nclass B'
    const why = '{"A":{"why":"w"},"B":{"existing":true}}'
    expect(at(uml(source(cls), why))).toEqual([
      'f (current) class B shows no members or methods; list the ones that matter',
    ])
    expect(at(uml(source(cls), '{"A":{"why":" "},"B":null}', ''))).toEqual([
      '(figure) (current) class B shows no members or methods; list the ones that matter',
      '(figure) A is new or changed: its uml-details needs a why (why it must exist or change)',
      '(figure) B is new or changed: its uml-details needs a why (why it must exist or change)',
    ])
    const er =
      source('erDiagram\nA { int x }\nC { int z }', 'current') +
      source('erDiagram\nA { int y }\nB { int x }\nC { int z }', 'proposed')
    expect(at(uml(er, '{"A":"text"}'))).toEqual(
      ['B', 'A'].map(
        k => `f ${k} is new or changed: its uml-details needs a why (why it must exist or change)`,
      ),
    )
  })

  it('names each part of an endpoint that is not good', () => {
    const at = (attrs: string, html: string) =>
      check(
        `${model}<div class="api"><details class="endpoint" ${attrs}>${html}</details></div>${uml(source('classDiagram\nclass A { x }'), '{"A":{"why":"w"}}')}`,
      )
    const who = '(endpoint without id)'
    expect(at('', '')).toEqual([
      `${who}: summary needs span.method, one of DELETE GET PATCH POST PUT`,
      `${who}: summary needs code.route with the path, which starts with /`,
      `${who}: summary needs span.purpose, what it does in a few words`,
      `${who}: data-change must be one of added, changed, removed`,
      `${who}: name the requirements that need it (data-reqs)`,
      `${who}: div.semantics must say who calls it, what it changes, its permissions and its errors`,
    ])
    const good = 'id="e" data-reqs="FR-1" data-change='
    const purpose = '<span class="purpose">p</span>'
    const summary = `<summary><span class="method">GET</span><code class="route">/x</code>${purpose}</summary><div class="semantics">s</div>`
    const pre = '<pre class="request">a</pre><pre class="response">b</pre>'
    expect(at(`${good}"removed"`, summary)).toEqual([])
    expect(at(`${good}"added"`, summary + pre)).toEqual([])
    expect(at(`${good}"added"`, summary)).toEqual([
      'e: needs a pre.request example',
      'e: needs a pre.response example',
    ])
    const mark = 'e is changed: mark the change in the request or response with ins and del'
    expect(at(`${good}"changed"`, summary + pre)).toEqual([mark])
    for (const tag of ['ins', 'del'])
      expect(at(`${good}"changed"`, `${summary}${pre}<${tag}>x</${tag}>`)).toEqual([])
    expect(at(`${good}"removed" data-kind="job"`, summary)).toEqual([
      'e: data-kind must be one of command, function, http (no data-kind: http)',
    ])
    expect(at(`${good}"removed" data-kind="command"`, summary)).toEqual([
      'e: the summary of a command needs code.signature, how a caller writes it',
    ])
    expect(
      check(
        `${model}<div class="api"><details class="endpoint" ${good}"removed">${summary}</details></div>`,
      ),
    ).toEqual([
      '#data-api changes the API, so it needs a backend class diagram (figure.uml data-layer="backend")',
    ])
  })
})

describe('the rules of a diagram and of a cited path', () => {
  it('names each part of a figure that is not good', () => {
    const src = (code: string, attrs = '') =>
      `<script type="text/x-mermaid" ${attrs}>${code}</script>`
    const check = (html: string, kind?: string) => checkDiagrams(parse(html), root, [], kind).errors
    const who = '(figure without id)'
    expect(check('<figure class="uml" data-default="x"></figure>')).toEqual([
      'a figure.uml has no id',
      `${who} has no data-title`,
      `${who} has no <script type="text/x-mermaid"> source`,
      `${who} data-default="x" has no matching source`,
    ])
    const fig = (html: string, details = '{}') =>
      `<figure class="uml" id="f" data-title="F">${html}<script class="uml-details">${details}</script></figure>`
    expect(check(fig(src('pie', 'data-state="x"') + src('nope') + src('pie')))).toEqual([
      'f has unknown data-state "x"',
      'f repeats a data-state',
      'f starts with unknown Mermaid diagram type "nope"',
    ])
    const added = src('flowchart LR\n A:::added', 'data-state="proposed"')
    const good = '{"A":{"title":"a","summary":"s","body":"b"}}'
    expect(check(fig(added, good))[0]).toMatch(/^f marks elements added, changed or removed but/)
    expect(check(fig(added, good), 'greenfield')).toEqual([])
    expect(check(fig(src('pie'), '[1]'))).toEqual([
      'f details must be an object keyed by node id or label',
    ])
    expect(
      check(
        fig(
          src('pie'),
          '{"A":[],"B":{"title":" ","summary":1,"body":"b","reqs":["FR-1"],"paths":"x"},"C":null}',
        ),
      ),
    ).toEqual([
      'f details["A"] must be an object',
      'f details["B"] is missing title, summary',
      'f details["B"] links unknown requirement FR-1',
      'f details["B"].paths must be a list of strings',
      'f details["C"] must be an object',
    ])
    const cited = checkDiagrams(
      parse(
        `<section id="s"><code class="path">src</code></section><code class="path">no</code>${fig(src('pie'), good.replace('"b"', '"b","paths":["src/app.py:3"]'))}`,
      ),
      root,
      [],
    )
    expect(cited.errors).toEqual(['cited path does not exist: no'])
    expect([...cited.cited]).toEqual([
      ['s', ['src']],
      ['', ['no', 'src/app.py:3']],
    ])
  })

  it.each([
    ['src', undefined],
    ['src:9', undefined],
    [' src/app.py ', undefined],
    ['src/app.py:3', undefined],
    ['src/app.py:1-3', undefined],
    ['src/app.py:1-4', 'cited line is past the end of the file: src/app.py:1-4'],
    ['src/app.py:3-1', 'cited line range runs backwards: src/app.py:3-1'],
    ['', 'bad path reference ""'],
  ])('checks the path "%s"', (ref, want) => {
    expect(checkPath(ref, root)).toBe(want)
  })

  it('reads the odd lines of each diagram type', () => {
    const names = (code: string) => [...(diagramElements(code) ?? ['none'])].join(' ')
    expect(names('')).toBe('none')
    expect(names('%% only a comment')).toBe('none')
    expect(names('classDiagram\n???\nA : +x\nclass B {\n  C : y\n}')).toBe('A B')
    expect(names('stateDiagram-v2\n???\nA : text\nstate "Long" as B\n[*] --> C')).toBe('A B C')
    expect(names('erDiagram\n???\nA {\n B ||--o{ C : x\n}')).toBe('A')
    expect(names('gantt\n???\nsection S')).toBe('S')
    const empty = diagramDiff('erDiagram', 'erDiagram\nA { }', 'erDiagram\nA ||--|| B : x')
    expect(empty).toEqual({ added: ['B'], changed: [], removed: [] })
  })
})

describe('the header, the interview and the page', () => {
  it('names each cell of the header that is not good', () => {
    const cell = (name: string, text: string, attrs = '') =>
      `<dd data-meta="${name}" ${attrs}>${text}</dd>`
    expect(checkHeader(parse(''), ['a']).errors).toEqual(
      ['status', 'owner', 'created', 'updated'].map(k => `header is missing ${k}`),
    )
    const header =
      cell('status', 'x') +
      cell('owner', ' ') +
      cell('created', 'now') +
      cell('updated', '2026-01-02')
    expect(checkHeader(parse(header), ['a', 'b']).errors).toEqual([
      'header is missing owner',
      'status must be one of a, b',
      'created must be YYYY-MM-DD',
    ])
  })

  it('needs three cells with text in a row of the interview', () => {
    const rows = (html: string) =>
      checkInterview(parse(`<section id="interview"><table>${html}</table></section>`)).length
    expect(checkInterview(parse(''))).toEqual([])
    expect(rows('<tr><td>a</td><td>b</td></tr><tr><td>a</td><td> </td><td>c</td></tr>')).toBe(1)
    expect(rows('<tr><td>a</td><td>b</td><td>c</td><td></td></tr>')).toBe(0)
  })

  it('names the missing parts of a page with no content', () => {
    page('docs/prd/x', '')
    const at = (html: string) => checkText(html, root, path)
    const errors = at('')
    expect(errors[0]).toBe('missing runtime markers; start from the template of `skillsaw prd new`')
    expect(errors).toContain('missing <title>')
    expect(errors).toContain('missing required section #summary')
    expect(errors).not.toContain('missing required section #compliance')
    expect(errors).toContain(
      'header is missing one-pager (a link to the feature one-pager, or None)',
    )
    const idea = 'idea must link the index.html of the idea or say None'
    expect(errors).not.toContain(idea)
    expect(at('<dd data-meta="idea">x</dd>')).toContain(idea)
    expect(at('<dd data-meta="idea">None</dd>')).not.toContain(idea)
    expect(at('<dd data-meta="idea"><a>x</a></dd>')).toContain(
      'the idea link  does not point to the index.html of a idea',
    )
    expect(at('<dd data-meta="one-pager">x</dd>')).toContain(
      'one-pager must link the index.html of the feature one-pager or say None',
    )
    const sections = at(
      '<section id="summary">x</section><section id="current-state"><h2>C</h2></section><section id="customers"><h2>C</h2></section><section id="stakeholders"><h2>S</h2></section><section id="glossary"><h2>G</h2></section>',
    )
    for (const error of [
      'section #summary has no <h2>',
      'sections are out of order; expected ',
      'section #customers is empty; say who the change is for',
      'section #stakeholders is empty; name the internal stakeholders or write None',
      '#glossary needs a dl.glossary with at least one term (dt) and its definition (dd)',
      'current-state must cite at least one verified code path',
    ])
      expect(
        sections.some(e => e.startsWith(error)),
        error,
      ).toBe(true)
    const glossary = (dl: string) =>
      at(`<section id="glossary"><h2>G</h2><dl class="glossary">${dl}</dl></section>`).filter(e =>
        e.startsWith('#glossary'),
      )
    const pair = ['#glossary: each term (dt) needs a definition (dd) with text']
    expect(glossary('<dt>a</dt><dd>b</dd>')).toEqual([])
    expect(glossary('<dt>a</dt>')).toEqual(pair)
    expect(glossary('<dt>a</dt><dd> </dd>')).toEqual(pair)
  })

  it('links a page with no title by its folder, and tells the status that a page does not have', () => {
    page('docs/one-pagers/a', '<p>x</p>')
    expect(pageLink(root, 'docs/one-pagers/a', path, 'one-pager')).toBe(
      '<a href="../../one-pagers/a/index.html">a</a>',
    )
    expect(() => pageLink(root, 'docs/none', path, 'one-pager')).toThrow(
      'no one-pager at docs/none/index.html',
    )
    expect(() => pageLink(root, '../..', path, 'one-pager')).toThrow('no one-pager at')
    expect(onePagerNotice(root, 'docs/one-pagers/a')).toContain('has the status (none)')
    page('docs/one-pagers/b', '<dd data-meta="status" data-status="shipped">x</dd>')
    expect(onePagerNotice(root, 'docs/one-pagers/b')).toBeUndefined()
  })
})

describe('the commands of a page kind', () => {
  it('refuses an action, a flag or a file that it does not know', () => {
    const run =
      (...argv: string[]) =>
      () =>
        runPages('prd', argv, io(root), { create: () => join(root, 'x'), check: () => ['bad'] })
    expect(run('new')).toThrow('prd new needs a slug')
    expect(run('new', 'a')()).toBe(0)
    expect(run('lint')).toThrow('use `prd new`, `prd build` or `prd check`')
    expect(run()).toThrow('use `prd new`, `prd build` or `prd check`')
    expect(run('check')).toThrow('prd check needs one file or more')
    expect(run('check', 'none')).toThrow('none does not exist')
    expect(run('check', '--title')).toThrow('--title')
    expect(run('check', 'docs/prd/x')()).toBe(1)
  })
})

describe('the tests of the criteria', () => {
  const req = (id: string, ...items: string[]) =>
    `<article class="req" ${id && `id="${id}"`}><ul class="ac">${items.join('')}</ul></article>`
  const yes = '<li data-test="src/a.test.ts#one">x</li>'

  it('counts the criteria with no test of an FR only', () => {
    expect(prdTestWarnings(req('FR-1', '<li>x</li>'))).toEqual([])
    expect(
      prdTestWarnings(
        req('FR-1', yes, '<li>x</li>') +
          req('FR-2', '<li>a</li>', '<li>b</li>') +
          req('NFR-1', '<li>c</li>') +
          req('', '<li>d</li>'),
      ),
    ).toEqual(['FR-1: 1 of 2 criteria has no test', 'FR-2: 2 of 2 criteria have no test'])
    expect(prdTestWarnings('<article class="req" id="FR-1"></article>')).toEqual([])
  })

  it('writes the coverage only into a Tests section, and tells when there is no gap', () => {
    const marks = '<!-- sk-tests --><!-- /sk-tests -->'
    const build = (text: string) => applyPrdTests(text, root, root)
    expect(build(req('FR-1', '<li>x</li>') + marks)).toBe(req('FR-1', '<li>x</li>') + marks)
    const suggested =
      '<li data-test="src/a.test.ts#one">x<script type="text/x-suggested-test">it</script></li>'
    expect(build(req('FR-1', suggested))).not.toContain('<!-- sk-tests -->')
    expect(build(req('FR-1', suggested) + req('FR-2', suggested) + marks)).toContain(
      'Each of the 2 requirements has a test for each criterion. The tests did not run yet.',
    )
    expect(build(req('FR-1', suggested) + req('FR-2', suggested, '<li>y</li>') + marks)).toContain(
      '1 of the 2 requirements has a test for each criterion, and 1 has a gap.',
    )
    expect(build(req('FR-1', '<li data-test="bad">x</li>') + marks)).toBe(
      req('FR-1', '<li data-test="bad">x</li>') + marks,
    )
  })
})
