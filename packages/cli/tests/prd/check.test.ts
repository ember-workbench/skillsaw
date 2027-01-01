import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { checkFile } from '../../src/prd/check'
import { newPrd } from '../../src/prd/new'
import { fill, has, makeRepo, rebuild } from './helpers'

const first = (text: string, re: RegExp): string => re.exec(text)![0]

function suite(greenfield: boolean, config?: object) {
  const root = makeRepo()
  if (config) {
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify(config))
  }
  const path = newPrd(root, {
    slug: 'sample',
    title: 'Sample PRD',
    owner: 'Joe',
    date: '2026-10-23',
    greenfield,
  })
  const fresh = readFileSync(path, 'utf8')
  const base = fill(path, root)
  const check = (text: string): string[] => {
    writeFileSync(path, text)
    return checkFile(path, root)
  }
  return { root, path, fresh, base, check }
}

describe('prd check', () => {
  let s: ReturnType<typeof suite>
  let base: string
  let check: (text: string) => string[]
  beforeAll(() => {
    s = suite(false, { prd: { regimes: ['HIPAA', 'CCPA/CPRA', 'GDPR'] } })
    ;({ base, check } = s)
  })

  it('passes the template with each placeholder filled', () => {
    expect(check(base)).toEqual([])
  })

  it('fails a new template on its placeholders', () => {
    expect(has(check(s.fresh), 'placeholder')).toBe(true)
  })

  it('finds a missing section and sections out of order', () => {
    expect(has(check(base.replace(/<section id="risks">.*?<\/section>/s, '')), 'risks')).toBe(true)
    const risks = first(base, /<section id="risks">.*?<\/section>/s)
    const moved = base
      .replace(risks, '')
      .replace('<section id="summary">', risks + '\n<section id="summary">')
    expect(has(check(moved), 'order')).toBe(true)
  })

  it('permits each optional section to be absent, and keeps its rules when it is there', () => {
    const optional = [
      'glossary',
      'customers',
      'stakeholders',
      'current-state',
      'observability',
      'future-work',
      'alternatives',
    ]
    for (const id of optional) {
      const without = base.replace(new RegExp(`<section id="${id}">.*?</section>`, 's'), '')
      expect(without).not.toEqual(base)
      expect(check(without), id).toEqual([])
    }
    const all = optional.reduce(
      (text, id) => text.replace(new RegExp(`<section id="${id}">.*?</section>`, 's'), ''),
      base,
    )
    expect(check(all)).toEqual([])
    const emptyCards = base.replace(/<article class="decision".*?<\/article>/gs, '')
    expect(has(check(emptyCards), 'decision', '#alternatives')).toBe(true)
    expect(has(check(base.replace(/<section id="problem">.*?<\/section>/s, '')), '#problem')).toBe(
      true,
    )
  })

  it('needs Given, When and Then in each criterion, in that order', () => {
    expect(has(check(base.replace('<b>Then</b> filled', '')), 'FR-1', 'Then')).toBe(true)
    const swapped = base.replace(
      '<b>When</b> filled<br><b>Then</b> filled<br>',
      '<b>Then</b> filled<br><b>When</b> filled<br>',
    )
    expect(has(check(swapped), 'FR-1', 'order')).toBe(true)
    expect(
      check(base.replace('<b>Then</b> filled<br>', '<b>And</b> filled<br><b>Then</b> filled<br>')),
    ).toEqual([])
  })

  it('needs each step on its own line', () => {
    expect(has(check(base.replace('<br><b>When</b>', ' <b>When</b>')), 'FR-1', 'own line')).toBe(
      true,
    )
  })

  it('needs Given first and permits And and But', () => {
    const extra = base.replace(
      '<b>Then</b> filled<br></li>',
      '<b>Then</b> filled<br><b>And</b> more<br><b>But</b> not that<br></li>',
    )
    expect(check(extra)).toEqual([])
    const swapped = base.replace('<li><b>Given</b>', '<li><b>When</b> first<br><b>Given</b>')
    expect(has(check(swapped), 'FR-1', 'start with Given')).toBe(true)
  })

  it('keeps the data model and the API as two subsections', () => {
    const noModel = base.replace(
      /<div class="data-model">.*?<\/div>\n {2}<div class="api">/s,
      '<div class="api">',
    )
    expect(has(check(noModel), 'div.data-model')).toBe(true)
    const noApi = base.replace(
      /<div class="api">.*?<\/div>\n {2}<div class="frontend">/s,
      '<div class="frontend">',
    )
    expect(has(check(noApi), 'div.api')).toBe(true)
    const none = base.replace(
      /(<div class="api">\s*<h3 id="api">API<\/h3>).*?<\/details>/s,
      '$1<p class="no-change">No API change.</p>',
    )
    expect(check(none)).toEqual([])
  })

  it('needs members in each class', () => {
    const bare = base.replace(
      /class NewService \{\s*\+do_work\(model\) Result\s*\}/,
      'class NewService',
    )
    expect(bare).not.toBe(base)
    expect(has(check(bare), 'fig-backend', 'NewService', 'members')).toBe(true)
  })

  it('needs a backend class diagram for an API change and a frontend one for a UI change', () => {
    const noBackend = base.replace(/<figure class="uml" id="fig-backend".*?<\/figure>/s, '')
    expect(has(check(noBackend), 'backend', 'class diagram')).toBe(true)
    const noFrontend = base.replace(/<div class="frontend">.*?<\/figure>\n {2}<\/div>/s, '')
    expect(noFrontend).not.toEqual(base)
    expect(has(check(noFrontend), 'frontend', 'class diagram')).toBe(true)
  })

  it('needs a why for each new or changed class and entity', () => {
    const cls = base.replace(
      /(<figure class="uml" id="fig-backend".*?"NewService": \{[^}]*?), "why": "filled"/s,
      '$1',
    )
    expect(has(check(cls), 'fig-backend', 'NewService', 'why')).toBe(true)
    for (const key of ['NEW_ENTITY', 'EXISTING']) {
      const text = base.replace(new RegExp(`("${key}": \\{[^}]*?), "why": "filled"`), '$1')
      expect(has(check(text), key, 'why'), key).toBe(true)
    }
    expect(
      check(base.replace('"OWNER": {"title": "filled"', '"OWNER": {"why": "", "title": "filled"')),
    ).toEqual([])
  })

  it('needs the method, route, semantics, examples and requirements of an endpoint', () => {
    const method = base.replace(
      '<span class="method">POST</span>',
      '<span class="method">SEND</span>',
    )
    expect(has(check(method), 'api-1', 'method')).toBe(true)
    const route = base.replace(
      '<code class="route">/api/filled/</code>',
      '<code class="route">filled</code>',
    )
    expect(has(check(route), 'api-1', 'route')).toBe(true)
    const semantics = base.replace(
      /<div class="semantics">.*?<\/div>/s,
      '<div class="semantics"></div>',
    )
    expect(has(check(semantics), 'api-1', 'semantics')).toBe(true)
    expect(
      has(check(base.replace(/<pre class="response">.*?<\/pre>/s, '')), 'api-1', 'response'),
    ).toBe(true)
    const reqs = base.replace(
      'id="api-1" data-change="added" data-reqs="FR-1"',
      'id="api-1" data-change="added" data-reqs=""',
    )
    expect(has(check(reqs), 'api-1', 'requirement')).toBe(true)
  })

  it('permits a function or a command in the API, with a signature in place of method and route', () => {
    const card = (kind: string, signature: string) =>
      base.replace(
        /<details class="endpoint" id="api-1"(.*?)<summary>.*?<\/summary>/s,
        (_, attrs: string) =>
          `<details class="endpoint" id="api-1" data-kind="${kind}"${attrs}<summary>${signature}<span class="purpose">Counts the states</span></summary>`,
      )
    const fn = card('function', '<code class="signature">coverage(machine): Report</code>')
    expect(check(fn)).toEqual([])
    expect(check(card('command', '<code class="signature">app coverage [--json]</code>'))).toEqual(
      [],
    )
    expect(has(check(card('function', '')), 'api-1', 'code.signature')).toBe(true)
    expect(has(check(fn.replace('data-kind="function"', 'data-kind="rpc"')), 'data-kind')).toBe(
      true,
    )
    expect(
      has(check(fn.replace(/<pre class="response">.*?<\/pre>/s, '')), 'api-1', 'response'),
    ).toBe(true)
  })

  it('needs ins or del in a changed endpoint', () => {
    const changed = base.replace(
      'id="api-1" data-change="added"',
      'id="api-1" data-change="changed"',
    )
    expect(has(check(changed), 'api-1', 'ins')).toBe(true)
    const marked = changed.replace(
      '<pre class="response"><code>filled',
      '<pre class="response"><code><ins>"new": 1</ins>filled',
    )
    expect(check(marked)).toEqual([])
  })

  it('needs decision cards in the alternatives, product first', () => {
    const gone = base.replace(/<article class="decision".*?<\/article>/gs, '')
    expect(has(check(gone), 'decision', '#alternatives')).toBe(true)
    const kind = base.replace('data-kind="product" data-reqs', 'data-kind="mechanical" data-reqs')
    expect(has(check(kind), 'DEC-1', 'kind')).toBe(true)
    const swapped = base
      .replace('data-kind="product" data-reqs', 'data-kind="tmp" data-reqs')
      .replace('data-kind="technical" data-reqs', 'data-kind="product" data-reqs')
      .replace('data-kind="tmp" data-reqs', 'data-kind="technical" data-reqs')
    expect(has(check(swapped), 'product decisions first')).toBe(true)
  })

  it('needs one chosen option, with a link into the page', () => {
    expect(has(check(base.replace('<tr class="chosen">', '<tr>')), 'DEC-1', 'chosen')).toBe(true)
    expect(
      has(check(base.replace('<a href="#requirements">filled</a>', '')), 'DEC-1', 'link'),
    ).toBe(true)
    const badLink = base.replace('<a href="#requirements">filled</a>', '<a href="#nowhere">x</a>')
    expect(has(check(badLink), '#nowhere')).toBe(true)
    const alone = base.replace(
      /(<article class="decision" id="DEC-2".*?)<tr><td>filled<\/td><td>filled<\/td><td>filled<\/td><\/tr>/s,
      '$1',
    )
    expect(has(check(alone), 'DEC-2', 'two options')).toBe(true)
  })

  it('needs a cost for each option and a revisit signal', () => {
    const noCost = base.replace(
      '<tr><td>filled</td><td>filled</td><td>filled</td></tr>',
      '<tr><td>filled</td><td></td><td>filled</td></tr>',
    )
    expect(has(check(noCost), 'DEC-1', 'cost')).toBe(true)
    expect(has(check(base.replace(/<p class="revisit">.*?<\/p>/s, '')), 'DEC-1', 'revisit')).toBe(
      true,
    )
  })

  it('keeps "do nothing" for product decisions', () => {
    expect(has(check(base.replace('<tr class="do-nothing">', '<tr>')), 'DEC-1', 'do nothing')).toBe(
      true,
    )
    const technical = base.replace(
      /(<article class="decision" id="DEC-2".*?<tbody>)/s,
      '$1<tr class="do-nothing"><td>Do nothing</td><td>x</td><td>x</td></tr>',
    )
    expect(has(check(technical), 'DEC-2', 'product')).toBe(true)
  })

  it('checks the requirement and ADR links of a decision', () => {
    const reqs = base.replace(
      'id="DEC-1" data-kind="product" data-reqs=""',
      'id="DEC-1" data-kind="product" data-reqs="FR-1 FR-99"',
    )
    expect(has(check(reqs), 'DEC-1', 'FR-99')).toBe(true)
    const adr =
      '<p class="adr"><a href="../../adr/0003-queue-runtime/index.html">ADR-0003</a></p></article>'
    const ok = base.replace(
      /(<article class="decision" id="DEC-2".*?)<\/article>/s,
      (_, body: string) => body + adr,
    )
    expect(check(ok)).toEqual([])
    const bad = ok.replace('../../adr/0003-queue-runtime/index.html', 'https://example.com/adr')
    expect(has(check(bad), 'DEC-2', 'ADR')).toBe(true)
  })

  it('needs text in the customers section, in free form', () => {
    expect(
      check(
        base.replace('<ul class="customers">', '<ul class="customers" data-customers="any words">'),
      ),
    ).toEqual([])
    const empty = base.replace(
      /(<section id="customers">\s*<h2>.*?<\/h2>).*?(<\/section>)/s,
      '$1$2',
    )
    expect(has(check(empty), '#customers', 'empty')).toBe(true)
  })

  it('needs stakeholders, and permits None', () => {
    const none = base.replace(
      /(<section id="stakeholders">\s*<h2>.*?<\/h2>).*?(<\/section>)/s,
      '$1<p>None</p>$2',
    )
    expect(check(none)).toEqual([])
    const empty = base.replace(
      /(<section id="stakeholders">\s*<h2>.*?<\/h2>).*?(<\/section>)/s,
      '$1$2',
    )
    expect(has(check(empty), '#stakeholders', 'empty')).toBe(true)
  })

  it('needs a glossary with a definition for each term', () => {
    const noTerms = base.replace(/<dl class="glossary">.*?<\/dl>/s, '<p>None</p>')
    expect(has(check(noTerms), '#glossary', 'term')).toBe(true)
    const blank = base.replace(/(<dl class="glossary">.*?<dd>).*?(<\/dd>)/s, '$1$2')
    expect(has(check(blank), '#glossary', 'definition')).toBe(true)
  })

  it('needs a title, a summary and a body in each explanation', () => {
    expect(
      has(check(base.replace('"title": "filled"', '"title": null')), 'details', 'missing title'),
    ).toBe(true)
    expect(has(check(base.replace(/"A": \{[^}]*\}/, '"A": {}')), 'details["A"]', 'summary')).toBe(
      true,
    )
  })

  it('needs lists for the reqs and paths of an explanation', () => {
    expect(has(check(base.replace('"reqs": ["FR-1"]', '"reqs": {}')), 'reqs', 'list')).toBe(true)
    expect(
      has(
        check(base.replace('"paths": ["src/app.py:2"]', '"paths": "src/app.py:2"')),
        'paths',
        'list',
      ),
    ).toBe(true)
  })

  it('needs each id one time only', () => {
    const stray = base.replace(
      '<section id="requirements">',
      '<div id="FR-1">stray</div>\n<section id="requirements">',
    )
    expect(has(check(stray), 'duplicate id', 'FR-1')).toBe(true)
    expect(
      has(
        check(base.replace('id="fig-current-flow"', 'id="fig-flow"')),
        'duplicate id',
        'fig-flow',
      ),
    ).toBe(true)
    expect(has(check(base.replace('id="NFR-1"', 'id="FR-1"')), 'duplicate')).toBe(true)
  })

  it('verifies each cited path and line', () => {
    expect(
      has(check(base.replace('src/app.py:2</code>', 'src/nope.py</code>')), 'src/nope.py'),
    ).toBe(true)
    expect(
      has(check(base.replace('src/app.py:2</code>', 'src/app.py:99</code>')), 'src/app.py:99'),
    ).toBe(true)
    for (const ref of ['/etc/hosts', '../outside.py', 'src/app.py:9-1', 'src/app.py:0']) {
      expect(has(check(base.replace('src/app.py:2</code>', `${ref}</code>`)), ref), ref).toBe(true)
    }
  })

  it('needs a cited path in the current state', () => {
    const current = first(base, /<section id="current-state">.*?<\/section>/s)
    const vague = base.replace(
      current,
      '<section id="current-state"><h2>Current State</h2><p>Vague.</p></section>',
    )
    expect(has(check(vague), 'current-state', 'path')).toBe(true)
  })

  it('checks the details of a diagram', () => {
    expect(has(check(base.replaceAll('"reqs": ["FR-1"]', '"reqs": ["FR-9"]')), 'FR-9')).toBe(true)
    expect(has(check(base.replaceAll('"C": {', 'C: {')), 'JSON')).toBe(true)
    expect(has(check(base.replace('flowchart LR', 'flowchat LR')), 'flowchat')).toBe(true)
  })

  it('needs an explanation for each element', () => {
    const node = base.replaceAll(
      '--> C[filled]:::added',
      '--> C[filled]:::added --> D[filled]:::added',
    )
    expect(has(check(node), 'fig-flow', 'D')).toBe(true)
    const fig =
      '<figure class="uml" id="fig-seq" data-title="Seq"><script type="text/x-mermaid">\n' +
      'sequenceDiagram\n  participant B as Browser\n  B->>API: one\n  API-->>B: two\n</script>' +
      '<script type="application/json" class="uml-details">' +
      '{"B": {"title": "b"}, "API": {"title": "a"}, "1": {"title": "one"}}</script></figure>'
    const errors = check(base.replace(/(<section id="users">\s*<h2>.*?<\/h2>)/s, m => m + fig))
    expect(has(errors, 'fig-seq', 'step 2')).toBe(true)
    expect(has(errors, 'fig-seq', 'Browser')).toBe(false)
  })

  it('needs an explanation for an element with a name such as constructor', () => {
    const node = base.replaceAll(
      '--> C[filled]:::added',
      '--> C[filled]:::added --> constructor[filled]:::added',
    )
    expect(has(check(node), 'no explanation in uml-details for: constructor')).toBe(true)
  })

  it('does not read a hexagon node as a placeholder', () => {
    const text = base
      .replaceAll('--> C[filled]:::added', '--> C[filled]:::added --> H{{Decide}}')
      .replaceAll('"C": {', '"H": {"title": "h", "summary": "s", "body": "b"}, "C": {')
    expect(check(text)).toEqual([])
  })

  it('needs a current source when a diagram marks changes', () => {
    const figure =
      '<figure class="uml" id="fig-x" data-title="X"><script type="text/x-mermaid">\n' +
      'classDiagram\n  class A\n  class B\n  A --> B\n  cssClass "B" added\n</script>' +
      '<script type="application/json" class="uml-details">' +
      '{"A": {"title": "A", "summary": "a", "body": "a"}, "B": {"title": "B", "summary": "b", "body": "b"}}' +
      '</script></figure>'
    const text = base.replace(
      '<h2>Data Model and API Changes</h2>',
      '<h2>Data Model and API Changes</h2>' + figure,
    )
    expect(has(check(text), 'fig-x', 'current')).toBe(true)
    // A diagram of a part that is all new has no current source: data-new says so.
    expect(
      has(check(text.replace('id="fig-x"', 'id="fig-x" data-new')), 'fig-x', 'current source'),
    ).toBe(false)
  })

  it('checks the status and the header', () => {
    expect(has(check(base.replace('data-status="draft"', 'data-status="done"')), 'status')).toBe(
      true,
    )
    expect(
      has(
        check(base.replace(/<time>2026-10-23<\/time>/, '<time>soon</time>')),
        'created',
        'YYYY-MM-DD',
      ),
    ).toBe(true)
  })

  it('finds a runtime that is not current', () => {
    expect(has(check(base.replace('class Diagram', 'class Diagrm')), 'prd build')).toBe(true)
  })

  it('checks the work items', () => {
    expect(
      has(check(base.replace(/<section id="work-items">.*?<\/section>/s, '')), 'work-items'),
    ).toBe(true)
    expect(
      has(check(base.replace('data-reqs="FR-1 NFR-1"', 'data-reqs="FR-1"')), 'NFR-1', 'work item'),
    ).toBe(true)
    expect(
      has(
        check(base.replace('data-reqs="FR-1 NFR-1"', 'data-reqs="FR-1 NFR-1 FR-7"')),
        'WI-1',
        'FR-7',
      ),
    ).toBe(true)
    expect(
      has(check(base.replace('data-estimate="3"', 'data-estimate=""')), 'WI-1', 'estimate'),
    ).toBe(true)
    expect(
      has(check(base.replace('data-depends="WI-1"', 'data-depends="WI-9"')), 'WI-2', 'WI-9'),
    ).toBe(true)
    expect(
      has(
        check(base.replace('id="WI-1" data-depends=""', 'id="WI-1" data-depends="WI-2"')),
        'cycle',
      ),
    ).toBe(true)
  })

  it('takes a work item with no estimate, but refuses an estimate that is not a number of days', () => {
    const none = base
      .replace(' data-estimate="3"', '')
      .replace('<span class="pts">3 days</span>', '')
    expect(check(none)).toEqual([])
    expect(
      has(
        check(
          none.replace('data-reqs="FR-1 NFR-1"', 'data-estimate-min="1" data-reqs="FR-1 NFR-1"'),
        ),
        'WI-1',
        'data-estimate-min',
      ),
    ).toBe(true)
  })

  it('checks that the days of a work row match its data-estimate', () => {
    expect(base).toContain('<span class="pts">3 days</span>')
    expect(
      check(base.replace('<span class="pts">3 days</span>', '<span class="pts">5 days</span>')),
    ).toContain('WI-1 shows 5 days, but its data-estimate is 3')
    expect(check(base.replace('<span class="pts">3 days</span>', ''))).toEqual([])
  })

  it('checks the range and the state of a work item when it has them (Kiln Tracker FR-5)', () => {
    const range = (attrs: string) => check(base.replace('data-estimate="3"', attrs))
    expect(range('data-estimate="3" data-estimate-min="2" data-estimate-max="8"')).toEqual([])
    expect(range('data-estimate="3" data-estimate-min="3" data-estimate-max="3"')).toEqual([])
    expect(range('data-estimate="3" data-estimate-min="5" data-estimate-max="8"')).toContain(
      'WI-1 data-estimate-min (5) must not be over data-estimate (3)',
    )
    expect(range('data-estimate="3" data-estimate-min="2" data-estimate-max="2"')).toContain(
      'WI-1 data-estimate (3) must not be over data-estimate-max (2)',
    )
    expect(range('data-estimate="3" data-estimate-min="two" data-estimate-max="8"')).toContain(
      'WI-1 data-estimate-min must be a number of days',
    )
    expect(range('data-estimate="3" data-estimate-min="2"')).toContain(
      'WI-1 needs data-estimate-min and data-estimate-max together',
    )
    expect(range('data-estimate="3" data-state="started"')).toEqual([])
    expect(range('data-estimate="3" data-state="doing"')).toContain(
      'WI-1 data-state must be one of: triage, backlog, todo, started, review, done, in-release, live, canceled',
    )
  })

  it('permits an https issue URL of each tracker in a work item', () => {
    expect(
      has(
        check(base.replace('data-issue=""', 'data-issue="ftp://example.com/x"')),
        'WI-1',
        'https',
      ),
    ).toBe(true)
    expect(
      has(
        check(base.replace('data-issue=""', 'data-issue="javascript:alert(1)"')),
        'WI-1',
        'https',
      ),
    ).toBe(true)
    expect(
      check(base.replace('data-issue=""', 'data-issue="https://tracker.example.com/issue/ENG-12"')),
    ).toEqual([])
    expect(
      check(base.replace('data-issue=""', 'data-issue="https://github.com/acme/app/issues/12"')),
    ).toEqual([])
  })

  it('needs a compliance row for each regime, with a value and a reason', () => {
    expect(
      has(check(base.replace(/<section id="compliance">.*?<\/section>/s, '')), '#compliance'),
    ).toBe(true)
    expect(has(check(base.replace(/<tr data-regime="gdpr".*?<\/tr>/s, '')), 'GDPR')).toBe(true)
    const value = base.replace(
      'data-regime="ccpa-cpra" data-applies="tbd"',
      'data-regime="ccpa-cpra" data-applies="maybe"',
    )
    expect(has(check(value), 'CCPA', 'data-applies')).toBe(true)
    const reason = base.replace(/(<tr data-regime="gdpr".*?<td>)filled(<\/td><\/tr>)/s, '$1$2')
    expect(has(check(reason), 'GDPR', 'reason')).toBe(true)
  })

  it('needs a linked requirement for a regime that applies', () => {
    const yes = base.replace(
      'data-regime="hipaa" data-applies="tbd"',
      'data-regime="hipaa" data-applies="yes"',
    )
    expect(has(check(yes), 'HIPAA', 'requirement')).toBe(true)
    const row = first(yes, /<tr data-regime="hipaa".*?<\/tr>/s)
    const linked = yes.replace(
      row,
      row.replace('</td></tr>', ' <a href="#NFR-1">NFR-1</a></td></tr>'),
    )
    expect(check(linked)).toEqual([])
    const broken = yes.replace(
      row,
      row.replace('</td></tr>', ' <a href="#NFR-8">NFR-8</a></td></tr>'),
    )
    expect(has(check(broken), 'HIPAA', 'NFR-8')).toBe(true)
  })

  it('permits TBD in compliance only before approval', () => {
    const approved = base
      .replace('data-status="draft"', 'data-status="approved"')
      .replace(
        '<a class="walkthrough" href=""',
        '<a class="walkthrough" href="https://example.com/walk"',
      )
    expect(has(check(approved), 'TBD', 'approved')).toBe(true)
  })

  it('needs a UI section with a screen or a reason', () => {
    expect(has(check(base.replace(/<section id="ui">.*?<\/section>/s, '')), '#ui')).toBe(true)
    const noScreen = base.replace(/<figure class="screen".*?<\/figure>/gs, '')
    expect(has(check(noScreen), '#ui', 'screen')).toBe(true)
    const backend = noScreen.replace(
      '<h2>User Interface and Prior Art</h2>',
      '<h2>User Interface and Prior Art</h2><p class="no-ui">Backend only.</p>',
    )
    expect(check(backend)).toEqual([])
    // A page with p.no-ui does not need the walkthrough link, also when it is shipped.
    expect(
      check(
        backend
          .replace('data-status="draft"', 'data-status="shipped"')
          .replaceAll('data-applies="tbd"><td>', 'data-applies="no"><td>'),
      ),
    ).toEqual([])
  })

  it('needs the before state of a screen unless the screen is new', () => {
    const noBefore = base.replace(
      /<div class="screen-state" data-state="current".*?(?=<div class="screen-state")/s,
      '',
    )
    expect(has(check(noBefore), 'ui-main', 'before')).toBe(true)
    expect(check(noBefore.replace('id="ui-main"', 'id="ui-main" data-new'))).toEqual([])
  })

  it('needs a title, a location and known requirements on a screen', () => {
    expect(
      has(check(base.replace(/(id="ui-main") data-title="[^"]*"/, '$1')), 'ui-main', 'data-title'),
    ).toBe(true)
    expect(
      has(
        check(base.replace(/(id="ui-main"[^>]*) data-where="[^"]*"/, '$1')),
        'ui-main',
        'data-where',
      ),
    ).toBe(true)
    const reqs = base.replace(
      'id="ui-main" data-title="filled" data-reqs="FR-1"',
      'id="ui-main" data-title="filled" data-reqs="FR-9"',
    )
    expect(has(check(reqs), 'ui-main', 'FR-9')).toBe(true)
  })

  it('needs an image or a mock-up page in each screen state', () => {
    const empty = base.replace(
      /(<div class="screen-state" data-state="current">).*?(<\/div>)/s,
      '$1$2',
    )
    expect(has(check(empty), 'ui-main', 'current', 'image')).toBe(true)
  })

  it('needs alt text and a file for an image', () => {
    expect(
      has(
        check(base.replace('<img src="filled" alt="filled">', '<img src="filled" alt="">')),
        'ui-main',
        'alt',
      ),
    ).toBe(true)
    expect(
      has(
        check(base.replace('<img src="filled"', '<img src="shots/nope.png"')),
        'ui-main',
        'shots/nope.png',
      ),
    ).toBe(true)
    expect(check(base.replace('<img src="filled"', '<img src="data:image/png;base64,AA"'))).toEqual(
      [],
    )
  })

  it('needs a relative page, in the repo, and a title for a mock-up frame', () => {
    expect(
      has(
        check(base.replace('<iframe src="filled"', '<iframe src="https://example.com/"')),
        'ui-main',
        'relative',
      ),
    ).toBe(true)
    expect(
      has(
        check(base.replace('<iframe src="filled"', '<iframe src="ui/nope.html"')),
        'ui-main',
        'ui/nope.html',
      ),
    ).toBe(true)
    expect(
      has(
        check(base.replace('<iframe src="filled"', '<iframe src="../../../../etc/hosts"')),
        'ui-main',
        'etc/hosts',
      ),
    ).toBe(true)
    expect(
      has(check(base.replace(/(<iframe src="filled") title="filled"/, '$1')), 'ui-main', 'title'),
    ).toBe(true)
    mkdirSync(join(s.root, 'docs/one-pagers/2026-10-20-sample/ui'), { recursive: true })
    writeFileSync(join(s.root, 'docs/one-pagers/2026-10-20-sample/ui/main.html'), '<p>mock-up</p>')
    const mock = base.replace(
      '<iframe src="filled"',
      '<iframe src="../../one-pagers/2026-10-20-sample/ui/main.html#paused"',
    )
    expect(check(mock)).toEqual([])
  })

  it('needs prior art with a kind, a source and an example', () => {
    expect(
      has(check(base.replace(/<article class="prior"[^>]*>.*?<\/article>/gs, '')), 'prior art'),
    ).toBe(true)
    expect(
      has(check(base.replace(/<div class="prior-shot">.*?<\/div>/s, '')), 'prior', 'example'),
    ).toBe(true)
    expect(
      has(check(base.replace(/<a class="source"[^>]*>.*?<\/a>/s, '')), 'prior', 'source'),
    ).toBe(true)
    expect(
      has(
        check(
          base.replace(
            'class="prior" data-kind="competitor"',
            'class="prior" data-kind="internal"',
          ),
        ),
        'competitor',
        'standard',
      ),
    ).toBe(true)
  })

  it('needs the walkthrough link from the status shipped only, and permits it at any time', () => {
    expect(
      has(check(base.replace(/<a class="walkthrough"[^>]*>.*?<\/a>/s, '')), 'walkthrough'),
    ).toBe(true)
    const withStatus = (status: string) =>
      base
        .replace(
          'data-meta="status" data-status="draft"',
          `data-meta="status" data-status="${status}"`,
        )
        .replaceAll('data-applies="tbd"><td>', 'data-applies="no"><td>')
    // The feature is not built before the status shipped, so there is nothing to capture.
    for (const status of ['in-review', 'approved', 'building']) {
      expect(check(withStatus(status))).toEqual([])
    }
    expect(has(check(withStatus('shipped')), 'walkthrough', 'shipped')).toBe(true)
    const link = (href: string, status = 'shipped') =>
      withStatus(status).replace(
        '<a class="walkthrough" href=""',
        `<a class="walkthrough" href="${href}"`,
      )
    expect(check(link('https://example.com/walkthrough'))).toEqual([])
    expect(check(link('https://example.com/walkthrough', 'draft'))).toEqual([])
    expect(has(check(link('javascript:alert(1)')), 'walkthrough')).toBe(true)
    expect(has(check(link('http://example.com/x')), 'walkthrough', 'https')).toBe(true)
    expect(
      has(
        check(link('../../walkthroughs/2026-10-22-sample/index.html')),
        'walkthrough',
        'does not exist',
      ),
    ).toBe(true)
    mkdirSync(join(s.root, 'docs/walkthroughs/2026-10-22-sample'), { recursive: true })
    writeFileSync(join(s.root, 'docs/walkthroughs/2026-10-22-sample/index.html'), '<h1>W</h1>')
    expect(check(link('../../walkthroughs/2026-10-22-sample/index.html'))).toEqual([])
  })

  it('permits a walkthrough link for each feature, and checks each link', () => {
    const shipped = base
      .replace('data-meta="status" data-status="draft"', 'data-meta="status" data-status="shipped"')
      .replaceAll('data-applies="tbd"><td>', 'data-applies="no"><td>')
    const links = (second: string) =>
      shipped.replace(
        /<a class="walkthrough" href="">(.*?)<\/a>/s,
        `<a class="walkthrough" href="https://example.com/notes-create">$1</a>` +
          `<a class="walkthrough" href="${second}">$1</a>`,
      )
    expect(check(links('https://example.com/notes-search'))).toEqual([])
    expect(has(check(links('http://example.com/notes-search')), 'walkthrough', 'https')).toBe(true)
    expect(has(check(links('')), 'walkthrough', 'shipped')).toBe(true)
  })

  it('checks the future work items', () => {
    expect(
      has(
        check(base.replace('data-kind="spike"', 'data-kind="someday"')),
        'FW-1',
        'spike',
        'stretch',
      ),
    ).toBe(true)
    expect(has(check(base.replace('id="FW-1"', 'id="F1"')), 'F1', 'FW-1')).toBe(true)
    expect(has(check(base.replace(/ data-timebox="[^"]*"/, '')), 'FW-1', 'data-timebox')).toBe(true)
    expect(has(check(base.replace(/<p class="decides">.*?<\/p>/s, '')), 'FW-1', 'decides')).toBe(
      true,
    )
    const links = check(
      base.replace(
        '<article class="future" id="FW-1"',
        '<article class="future" id="FW-1" data-depends="WI-9" data-reqs="FR-9"',
      ),
    )
    expect(has(links, 'FW-1', 'WI-9')).toBe(true)
    expect(has(links, 'FW-1', 'FR-9')).toBe(true)
  })

  it('counts a requirement that future work covers', () => {
    const open = base.replace('data-reqs="FR-1 NFR-1"', 'data-reqs="FR-1"')
    expect(has(check(open), 'NFR-1', 'not covered')).toBe(true)
    const covered = open.replace(
      '<article class="future" id="FW-1"',
      '<article class="future" id="FW-1" data-reqs="NFR-1"',
    )
    expect(check(covered)).toEqual([])
  })

  it('needs the one-pager cell: a link that resolves, or None', () => {
    expect(has(check(base.replace(/<div><dt>One-pager<\/dt>.*?<\/div>/s, '')), 'one-pager')).toBe(
      true,
    )
    const cell = (html: string) =>
      base.replace('<dd data-meta="one-pager">None</dd>', `<dd data-meta="one-pager">${html}</dd>`)
    expect(has(check(cell('Later')), 'one-pager', 'None')).toBe(true)
    const href = '../../one-pagers/2026-10-21-feature/index.html'
    expect(has(check(cell(`<a href="${href}">Feature</a>`)), 'one-pager', href)).toBe(true)
    expect(
      has(check(cell('<a href="https://example.com/one-pager">Feature</a>')), 'one-pager'),
    ).toBe(true)
    mkdirSync(join(s.root, 'docs/one-pagers/2026-10-21-feature'), { recursive: true })
    const onePager = join(s.root, 'docs/one-pagers/2026-10-21-feature/index.html')
    writeFileSync(onePager, '<h1>Feature</h1><dd data-meta="prd">None</dd>')
    expect(has(check(cell(`<a href="${href}">Feature</a>`)), 'one-pager', 'two directions')).toBe(
      true,
    )
    const back = '<a href="../../prd/2026-10-23-sample/index.html">Sample PRD</a>'
    writeFileSync(onePager, `<h1>Feature</h1><dd data-meta="prd">${back}</dd>`)
    expect(check(cell(`<a href="${href}">Feature</a>`))).toEqual([])
    expect(has(check(base), 'one-pager', '2026-10-21-feature', 'two directions')).toBe(true)
    writeFileSync(onePager, '<h1>Feature</h1><dd data-meta="prd">None</dd>')
  })

  it('needs the interview record: one row of question, answer and source', () => {
    expect(
      has(check(base.replace(/<section id="interview">.*?<\/section>/s, '')), '#interview'),
    ).toBe(true)
    const rows = (body: string) =>
      base.replace(/(<table class="interview">.*?<tbody>).*?(<\/tbody>)/s, `$1${body}$2`)
    expect(has(check(rows('')), '#interview', 'source')).toBe(true)
    expect(has(check(rows('<tr><td>Q</td><td>A</td></tr>')), '#interview', 'source')).toBe(true)
    expect(check(rows('<tr><td>Q</td><td>A</td><td>Assumption</td></tr>'))).toEqual([])
  })

  it.each(['brownish', 'constructor'])('refuses the kind %s, which it does not know', kind => {
    const text = rebuild(
      base,
      t =>
        t.replace(
          '<meta name="prd:version" content="1">',
          `<meta name="prd:kind" content="${kind}">`,
        ),
      s.root,
    )
    expect(has(check(text), 'prd:kind')).toBe(true)
  })
})

describe('prd check, greenfield', () => {
  let s: ReturnType<typeof suite>
  let base: string
  let check: (text: string) => string[]
  beforeAll(() => {
    s = suite(true)
    ;({ base, check } = s)
  })

  it('passes the filled template', () => {
    expect(check(base)).toEqual([])
  })

  it('needs the landscape section, not the current state', () => {
    const errors = check(base.replace(/<section id="landscape">.*?<\/section>/s, ''))
    expect(has(errors, '#landscape')).toBe(true)
    expect(has(errors, 'current-state')).toBe(false)
  })

  it('does not need cited paths in the landscape, but verifies the ones that it has', () => {
    const none = rebuild(
      base,
      t =>
        t.replace(/<code class="path">[^<]*<\/code>/g, '').replace(/,?\s*"paths": \[[^\]]*\]/g, ''),
      s.root,
    )
    expect(check(none)).toEqual([])
    expect(
      has(check(base.replace('src/app.py:2</code>', 'src/nope.py</code>')), 'src/nope.py'),
    ).toBe(true)
  })

  it('has no before state on a screen', () => {
    const text = base.replace(
      '<div class="screen-state" data-state="proposed"',
      '<div class="screen-state" data-state="current"><img src="filled" alt="x"></div><div class="screen-state" data-state="proposed"',
    )
    expect(has(check(text), 'ui-main', 'greenfield')).toBe(true)
  })

  it('needs prior art with an example', () => {
    expect(
      has(check(base.replace(/<article class="prior".*?<\/article>/gs, '')), 'prior art'),
    ).toBe(true)
    expect(
      has(check(base.replace(/<div class="prior-shot">.*?<\/div>/s, '')), 'prior', 'example'),
    ).toBe(true)
  })
})

describe('prd check with config', () => {
  it('takes the audiences from prd.audiences', () => {
    const { base, check } = suite(false, { prd: { audiences: ['solo', 'team', 'guest'] } })
    expect(has(check(base), '#customers', 'data-customers')).toBe(true)
    const list = (value: string) =>
      base.replace('<ul class="customers">', `<ul class="customers" data-customers="${value}">`)
    expect(check(list('all'))).toEqual([])
    expect(check(list('solo guest'))).toEqual([])
    for (const bad of ['', 'solo partners', 'all solo']) {
      expect(has(check(list(bad)), '#customers', 'solo team guest'), bad).toBe(true)
    }
  })

  it('takes the regimes from prd.regimes', () => {
    const { base, check } = suite(false, { prd: { regimes: ['SOC 2'] } })
    expect(check(base)).toEqual([])
    expect(
      has(check(base.replace(/<tr data-regime="soc-2".*?<\/tr>/s, '')), 'SOC 2', 'soc-2'),
    ).toBe(true)
  })

  it('has no regime and no compliance section when the config names none', () => {
    const { base, check } = suite(false)
    expect(base).not.toContain('id="compliance"')
    expect(check(base)).toEqual([])
  })

  it('does not need the compliance section when prd.regimes is empty', () => {
    const { base, check, root, path } = suite(false, { prd: { regimes: [] } })
    expect(base).not.toContain('id="compliance"')
    expect(check(base)).toEqual([])
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ prd: { regimes: 'GDPR' } }))
    expect(() => checkFile(path, root)).toThrow(/prd\.regimes/)
    expect(dirname(path)).toContain('2026-10-23-sample')
  })
})
