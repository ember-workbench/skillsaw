import { describe, expect, it } from 'vitest'
import { itemMarkdown, pageMarkdown } from '../../src/markdown/page'

const page = (html: string): string => pageMarkdown(html).trimEnd()

describe('the facts that the script of a PRD adds', () => {
  it('writes the facts of a work item with no data, and with a range and an issue', () => {
    expect(page('<article class="work"><h3>A</h3></article>')).toBe(
      '### A\n\n- **Covers:**\n- **Depends on:** None\n- **Estimate:** No estimate\n- **Team:**\n- **Issue:** No issue yet',
    )
    const issue = 'https://kiln.dev/i/KLN-7?x=1#c'
    expect(
      page(
        `<article class="work" data-estimate="5" data-estimate-min="3" data-estimate-max="8" data-state="in-release" data-reqs="FR-1 FR-2" data-issue="${issue}" data-team="A&amp;B"></article>`,
      ),
    ).toBe(
      '- **Covers:** [`FR-1`](#FR-1) [`FR-2`](#FR-2)\n- **Depends on:** None\n- **Estimate:** 5 days (range 3 to 8)\n- **State:** In release\n- **Team:** A&B\n- **Issue:** [KLN-7](https://kiln.dev/i/KLN-7?x=1#c)',
    )
  })

  it('leaves out the state when the card has a pill, and the link of an issue that is not https', () => {
    const text = page(
      '<article class="work" data-state="done" data-estimate="x" data-estimate-min="3" data-issue="http://a/b"><b data-status="done">Done</b></article>',
    )
    expect(text).not.toContain('State')
    expect(text).toContain('**Estimate:** x days\n')
    expect(text).toContain('**Issue:** No issue yet')
    expect(page('<article class="work" data-issue="https:///"></article>')).toContain('[https:]')
  })

  it('draws the chart of the work items, also for an item with no data', () => {
    expect(
      page('<figure class="work-graph"></figure><article class="work" id="WI-1"></article>'),
    ).toContain(
      '**Diagram: Work items · 1 items · 0 days · bar length is days**\n\n```mermaid\n---',
    )
    const named = page(
      '<figure class="work-graph" data-title="Order"></figure><article class="work" id="WI-1" data-estimate="2"></article>',
    )
    expect(named).toContain('**Diagram: Order · 1 items · 2 days')
    expect(page('<figure class="work-graph">x</figure>')).toBe('x')
  })

  it('writes the kind, the time box and the links of a future item', () => {
    expect(page('<article class="future"></article>')).toBe(
      '- **Kind:** Stretch goal\n- **Covers:** None\n- **After:** None',
    )
    expect(
      page(
        '<article class="future" data-kind="spike" data-timebox="2d" data-reqs="FR-1" data-depends="WI-1"></article>',
      ),
    ).toBe(
      '- **Kind:** Spike\n- **Time box:** 2d\n- **Covers:** [`FR-1`](#FR-1)\n- **After:** [`WI-1`](#WI-1)',
    )
  })
})

describe('the rows of an index page', () => {
  const index = (records: unknown, rest = '') =>
    page(
      `<p id="count"></p><ul id="rows"></ul>${rest}<script type="application/json" id="records">${JSON.stringify(records)}</script>`,
    )

  it('writes a row with the facts that are there', () => {
    expect(
      index([
        { href: 'a/', title: 'A & B', author: 'Sam', updated: '', change: null, status: 'Draft' },
        { id: 'x', summary: 'S', state: 'to-be"', author: 1, updated: 2 },
      ]),
    ).toBe('2 pages\n\n- [A & B](a/)Draft\n\n  Sam\n- xUnknown\n\n  S\n\n  1 · 2')
    expect(index([{ id: 'x' }])).toBe('1 page\n\n- xUnknown')
  })

  it('tells that there are no pages, with the name of the skill when the page has it', () => {
    const empty = '<p id="empty" hidden></p>'
    expect(index([], empty)).toBe(
      '0 pages\n\nNo pages yet. The  skill adds a row each time it writes a page.'.replace(
        '  ',
        ' ',
      ),
    )
    expect(index([], `${empty}<p class="foot"><code>adr</code></p>`)).toContain('The adr skill')
    expect(index([{ id: 'x' }], empty)).not.toContain('No pages yet')
  })

  it('reads no rows from an element that is not a script', () => {
    expect(page('<ul id="rows"></ul><p id="records">[]</p>')).toBe('[]')
    expect(page('<p>x</p><script id="records">[{}]</script>')).toBe('x')
  })
})

describe('the sheet of a page', () => {
  it('takes the sheet, then the first main, then the body, then all of the text', () => {
    expect(page('<main>a</main><main class="sheet">b</main>')).toBe('b')
    expect(page('<main>a</main><main>b</main>')).toBe('a')
    expect(page('<html><body>c</body></html>')).toBe('c')
    expect(page('<p>d</p>')).toBe('d')
  })
})

describe('the context of an item', () => {
  const uml = (id: string, data: string) =>
    `<figure class="uml" id="${id}" data-title="${id}"><script type="application/json" class="uml-details">${data}</script></figure>`
  const prd = (body: string, attrs = 'data-reqs="FR-1 FR-9"') =>
    `<main class="sheet">${body}<article class="work" id="WI-1" ${attrs}><h3>One</h3></article></main>`

  it('gives a small PRD with no header, no sections and no other part', () => {
    const text = itemMarkdown(prd('', ''), 'WI-1')
    expect(text).toMatch(/^> The context of WI-1: /)
    expect(text).toContain('\n\n## Work item\n\n### One\n\n- **Covers:**')
    expect(text).not.toContain('Depends on\n')
    expect(text).not.toContain('Not in this text')
    expect(itemMarkdown(prd('', ''), 'WI-1', 'here')).toMatch(
      /## Not in this text\n\nThe full PRD: here\.\n$/,
    )
  })

  it('takes a part that cites a requirement one time, with the heading of its section', () => {
    const text = itemMarkdown(
      prd(
        `<section id="requirements"><h2>Requirements</h2><article class="req" id="FR-1"><h3>First</h3><p data-reqs="FR-1">inner</p></article><article class="req" id="FR-2"></article></section>
         <section data-reqs="FR-1"><h2>Whole</h2></section><section><p data-reqs="FR-1">bare</p></section><section><h2>Other</h2></section>`,
      ),
      'WI-1',
    )
    expect(text).toContain('## Requirements\n\n### First\n\ninner\n\n## Whole\n\nbare\n\n')
    expect(text).toContain('## Not in this text\n\n- **Requirements:** FR-2\n- **Sections:** Other')
  })

  it('takes the diagrams that explain a requirement, and passes over data that it cannot read', () => {
    const text = itemMarkdown(
      prd(
        [
          uml('yes', '{"a":{"reqs":["FR-1"]}}'),
          uml('no', '{"a":{"reqs":["FR-2",1]},"b":null,"c":{"reqs":"FR-1"}}'),
          uml('bad', '['),
          uml('null', 'null'),
          '<figure class="uml" data-title="none"></figure>',
        ].join(''),
      ),
      'WI-1',
    )
    expect(text).toContain('**Diagram: yes**')
    for (const not of ['no', 'bad', 'null', 'none']) expect(text).not.toContain(`Diagram: ${not}`)
  })

  it('takes the interfaces of the items that it waits for, and no other part of them', () => {
    const text = itemMarkdown(
      prd(
        `<section id="data-api"><h2>API</h2><p data-reqs="FR-2">endpoint</p><p data-reqs="FR-3">other</p></section>
         <section id="x"><h2>X</h2><p data-reqs="FR-2">screen</p><figure class="uml" data-reqs="FR-2" data-title="cited"></figure>
         ${uml('told', '{"a":{"reqs":["FR-2"]}}')}<figure class="uml work-graph" data-reqs="FR-2" data-title="chart"></figure></section>
         <article class="work" id="WI-2" data-reqs="FR-2"><h3>Two</h3></article>`,
        'data-depends="WI-2 WI-7"',
      ),
      'WI-1',
    )
    expect(text).toContain('## Depends on\n\n### Two')
    expect(text).toContain('## API\n\nendpoint\n\n## X\n\n**Diagram: cited**\n\n**Diagram: told**')
    for (const not of ['other', 'screen', 'chart', 'WI-7\n']) expect(text).not.toContain(not)
  })

  it('names a future item, and the items with no article', () => {
    const html = prd('<article class="future" id="FW-1"></article>')
    expect(itemMarkdown(html, 'FW-1')).toContain('## Future item\n\n- **Kind:** Stretch goal')
    expect(itemMarkdown(html, 'FW-1')).toContain('- **Items:** WI-1')
  })
})
