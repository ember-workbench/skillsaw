import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import { dedent, escapeText, toMarkdown, type MdNode } from '../../src/markdown/core'

/** The Markdown of an HTML fragment, as the CLI parser reads it. */
const md = (html: string): string => toMarkdown(parse(`<main>${html}</main>`).findAll('main')[0]!)

/** An element of a tree, as base.js gives it from a live page. */
const el = (
  tag: string,
  attrs: Record<string, string>,
  ...children: (MdNode | string)[]
): MdNode => ({
  tag,
  attrs,
  children,
})

describe('toMarkdown', () => {
  it('writes headings, paragraphs and inline marks', () => {
    expect(
      md(`<h2>Goals</h2>
        <p>A <strong>bold</strong> word, an <em>easy</em> word,
           <code>a.ts:12</code> and <a href="https://example.com/x">a link</a>.</p>`),
    ).toBe(
      '## Goals\n\nA **bold** word, an *easy* word, `a.ts:12` and [a link](https://example.com/x).\n',
    )
  })

  it('puts the title before the overline and writes the facts of the header as a list', () => {
    const text = md(`<header>
      <div class="overline">Product requirements</div>
      <h1>Hold shelf</h1>
      <p class="lead">Staff find a hold fast.</p>
      <dl class="meta">
        <div><dt>Status</dt><dd data-meta="status" data-status="draft"><span class="tag">Draft</span></dd></div>
        <div><dt>Owner</dt><dd data-meta="owner">Sam Rivera</dd></div>
      </dl>
    </header>`)
    expect(text).toBe(
      '# Hold shelf\n\nProduct requirements\n\nStaff find a hold fast.\n\n- **Status:** Draft\n- **Owner:** Sam Rivera\n',
    )
  })

  it('writes nested and ordered lists, and line breaks', () => {
    expect(
      md(
        `<ol start="3"><li>First<ul><li>Inner</li></ul></li><li><b>Given</b> a<br><b>When</b> b</li></ol>`,
      ),
    ).toBe('3. First\n\n   - Inner\n4. **Given** a  \n   **When** b\n')
  })

  it('writes a table, with a pipe and a line break in a cell', () => {
    expect(
      md(`<div class="table-wrap"><table>
        <thead><tr><th>Risk</th><th>Mitigation</th></tr></thead>
        <tbody><tr><td>a | b</td><td>one<br>two</td></tr><tr><td colspan="2">wide</td></tr></tbody>
      </table></div>`),
    ).toBe('| Risk | Mitigation |\n| --- | --- |\n| a \\| b | one<br>two |\n| wide |  |\n')
  })

  it('makes a header row for a table that has none', () => {
    expect(md('<table><tr><td>a</td><td>b</td></tr></table>')).toBe(
      '|  |  |\n| --- | --- |\n| a | b |\n',
    )
  })

  it('preserves backslashes and brackets in image descriptions', () => {
    expect(md(String.raw`<img alt="Shelf \[north]" src="shelf.png">`)).toBe(
      String.raw`![Shelf \\\[north\]](shelf.png)` + '\n',
    )
  })

  it('writes each Mermaid source of a diagram, its title and the explanation of its elements', () => {
    const text =
      md(`<figure class="uml" id="fig-flow" data-title="Hold flow" data-default="proposed">
      <script type="text/x-mermaid" data-state="current">
        flowchart LR
          A[Patron] --> B[Desk]
      </script>
      <script type="text/x-mermaid" data-state="proposed">
        flowchart LR
          A[Patron] --> B[Desk]:::changed
      </script>
      <script type="application/json" class="uml-details">
        {"A": {"title": "Patron", "summary": "Asks for a hold.", "body": "A member.\\n\\nWith a card.", "reqs": ["FR-1"], "paths": ["src/a.ts:1"]},
         "B": {"title": "B", "summary": "Finds it."}}
      </script>
    </figure>`)
    expect(text).toBe(
      [
        '**Diagram: Hold flow**',
        '*Current:*',
        '```mermaid\nflowchart LR\n  A[Patron] --> B[Desk]\n```',
        '*Proposed:*',
        '```mermaid\nflowchart LR\n  A[Patron] --> B[Desk]:::changed\n```',
        'Elements of the diagram:',
        '- **Patron** (`A`): Asks for a hold.\n\n  A member.\n\n  With a card.\n\n  Requirements: FR-1\n\n  Paths: `src/a.ts:1`\n- **B**: Finds it.',
      ].join('\n\n') + '\n',
    )
  })

  it('writes no element list for the work items chart: the cards of the items follow it', () => {
    const text = md(`<figure class="work-graph uml" data-title="Work items">
      <script type="text/x-mermaid">gantt\n  WI-1 :wi1, 2026-01-05, 3d</script>
      <script type="application/json" class="uml-details">{"WI-1": {"title": "WI-1 · Model"}}</script>
    </figure>`)
    expect(text).toBe(
      '**Diagram: Work items**\n\n```mermaid\ngantt\n  WI-1 :wi1, 2026-01-05, 3d\n```\n',
    )
  })

  it('writes a Mermaid source with one state and no title', () => {
    expect(
      md(
        '<figure class="uml"><script type="text/x-mermaid">\n  graph TD\n    A-->B\n</script></figure>',
      ),
    ).toBe('```mermaid\ngraph TD\n  A-->B\n```\n')
  })

  it('leaves out scripts, styles, form controls and the contents rail', () => {
    const text = md(`<nav class="toc"><a href="#x">X</a></nav>
      <script>alert(1)</script><style>p{}</style>
      <script type="application/json" id="quality-data">{"a":1}</script>
      <p>Kept<button type="button">Copy</button></p>
      <label>Tester <input type="text"></label>
      <div aria-hidden="true">Hidden mark</div><div data-md="skip">Skipped</div>
      <p class="q-empty" hidden>No finding matches the filters.</p>`)
    expect(text).toBe('Kept\n')
  })

  it('keeps a button that holds a picture, such as a screenshot to zoom', () => {
    expect(
      md('<figure><button type="button"><img src="shots/01.png" alt="Step 1"></button></figure>'),
    ).toBe('![Step 1](shots/01.png)\n')
  })

  it('writes a code block with a fence longer than its backticks, and marks ins and del lines', () => {
    expect(md('<pre><code class="language-ts">const a = ```x```\n</code></pre>')).toBe(
      '````ts\nconst a = ```x```\n````\n',
    )
    expect(
      md(
        '<pre class="response"><code>{\n  "a": 1,\n<del>  "b": 2</del>\n<ins>  "c": 3</ins>\n}</code></pre>',
      ),
    ).toBe('```diff\n {\n   "a": 1,\n-  "b": 2\n+  "c": 3\n }\n```\n')
  })

  it('keeps each blank line of a code block', () => {
    expect(md('<pre><code>a\n\n\n\nb</code></pre>')).toBe('```\na\n\n\n\nb\n```\n')
  })

  it('names a state of a diagram with its own text, also when it is a word such as constructor', () => {
    const mermaid = (state: string) =>
      `<script type="text/x-mermaid" data-state="${state}">a</script>`
    expect(md(`<figure class="uml">${mermaid('constructor')}${mermaid('proposed')}</figure>`)).toBe(
      '*Constructor:*\n\n```mermaid\na\n```\n\n*Proposed:*\n\n```mermaid\na\n```\n',
    )
  })

  it('writes images, frames and videos as links, and leaves out the data of a data URL', () => {
    expect(
      md(`<p><img src="screens/a b.png" alt="Before"> <img src="data:image/png;base64,AAAA" alt="Inline">
        <iframe src="ui/main.html" title="The mock-up"></iframe>
        <video><source src="video/walk.mp4"></video></p>`),
    ).toBe(
      '![Before](<screens/a b.png>) [Image: Inline] [Embedded page: The mock-up](ui/main.html) [Video](video/walk.mp4)\n',
    )
  })

  it('writes the label of a chart in SVG, and nothing for an SVG with no label', () => {
    expect(
      md('<div><svg role="img" aria-label="Health 72 of 100"><rect/></svg><svg><g/></svg></div>'),
    ).toBe('[Graphic: Health 72 of 100]\n')
  })

  it('writes a callout as a quote and a details element with its summary in bold', () => {
    expect(
      md(
        '<div class="callout warn"><p><strong>Warning:</strong> Back up.</p><p>Then go.</p></div><details><summary>POST /x</summary><p>Body</p></details>',
      ),
    ).toBe('> **Warning:** Back up.\n>\n> Then go.\n\n**POST /x**\n\nBody\n')
  })

  it('gives each tab panel a heading from its tab, under the heading of its section', () => {
    expect(
      md(`<section><h2>Examples</h2>
        <div class="tabs" data-group="ui"><button data-tab="one"><span class="id">1</span>First slice</button></div>
        <div class="tab-panel" data-group="ui" data-tab="one" hidden><h3>Inside</h3><h4>Deeper</h4></div>
        <div class="tab-panel" data-group="ui" data-tab="two"><p>Panel</p></div></section>`),
    ).toBe('## Examples\n\n### 1First slice\n\n### Inside\n\n#### Deeper\n\nPanel\n')
  })

  it('escapes text that Markdown reads as marks, and a line that it reads as a list item', () => {
    expect(escapeText('a * b `c` snake_case _x_ <div> a < b')).toBe(
      'a \\* b \\`c\\` snake_case \\_x\\_ \\<div> a < b',
    )
    expect(md('<p>- not a list</p><p>2. not a number</p><p># not a heading</p>')).toBe(
      '\\- not a list\n\n2\\. not a number\n\n\\# not a heading\n',
    )
  })

  it('writes the text of ::before and ::after that base.js reads from the page', () => {
    const tree = el(
      'main',
      {},
      el('h2', { 'data-state': 'current' }, el('#before', {}, 'As-is'), 'Current state'),
      el('ul', { class: 'pros' }, el('li', {}, el('#before', {}, '+ '), 'Fast')),
      el(
        'table',
        {},
        el('tr', {}, el('th', {}, 'Option')),
        el('tr', { class: 'chosen' }, el('td', {}, 'Queue', el('#after', {}, 'Chosen'))),
      ),
      el('p', {}, el('a', { href: 'w/index.html' }, 'Walkthrough', el('#after', {}, 'Open ↗'))),
      el('p', {}, el('a', { href: '' }, 'Walkthrough', el('#after', {}, 'Not made yet'))),
      el('p', {}, el('span', {}, el('#before', {}, '▸'), 'Decoration')),
      el('p', {}, el('td', {}, el('#before', {}, 'Source: '), 'User')),
    )
    expect(toMarkdown(tree)).toBe(
      [
        '## [As-is] Current state',
        '- \\+ Fast',
        '| Option |\n| --- |\n| Queue [Chosen] |',
        '[Walkthrough](w/index.html)',
        'Walkthrough [Not made yet]',
        'Decoration',
        'User',
      ].join('\n\n') + '\n',
    )
  })

  it('follows the CSS that base.js gives: a block span is a paragraph, a badge and a flex item get a space', () => {
    const tree = el(
      'main',
      {},
      el(
        'h3',
        {},
        el('span', { class: 'req-id', '#display': 'inline', '#space': 'after' }, 'FR-1'),
        'Hold a book',
      ),
      el(
        'p',
        { '#display': 'flex' },
        el('span', { class: 'method' }, 'POST'),
        el('code', {}, '/api/holds'),
        el('span', {}, 'Places a hold'),
      ),
      // The browser gives each child of a flex box the display block.
      el(
        'header',
        { '#display': 'flex' },
        el('span', { '#display': 'block' }, 'Important'),
        el('a', { href: '#g-1', '#display': 'block', '#space': 'after' }, 'CQ-CC'),
        el('div', { '#display': 'block' }, 'A block'),
      ),
      el(
        'div',
        { '#display': 'block' },
        el('b', { '#display': 'block' }, 'The step'),
        'What occurs.',
      ),
      el(
        'pre',
        {},
        el(
          'code',
          {},
          el('span', { '#display': 'block' }, 'line one'),
          el('span', { '#display': 'block' }, 'line two'),
        ),
      ),
    )
    expect(toMarkdown(tree)).toBe(
      '### FR-1 Hold a book\n\nPOST `/api/holds` Places a hold\n\nImportant [CQ-CC](#g-1)\n\nA block\n\n**The step**\n\nWhat occurs.\n\n```\nline one\nline two\n```\n',
    )
  })

  it('puts the Markdown that a kind script gives in place of its element', () => {
    const tree = el('main', {}, el('#md', {}, '## Steps\n\n1. Pick a sort'), el('p', {}, 'After'))
    expect(toMarkdown(tree)).toBe('## Steps\n\n1. Pick a sort\n\nAfter\n')
  })

  it('writes a description list whose description starts with a list', () => {
    expect(md('<dl><dt>Parts</dt><dd><ul><li>a</li></ul></dd><dt>Alone</dt></dl>')).toBe(
      '- **Parts:**\n\n  - a\n- **Alone**\n',
    )
  })
})

describe('dedent', () => {
  it('removes the common indent and the blank lines at the ends', () => {
    expect(dedent('\n    a\n      b\n\n    c\n  ')).toBe('a\n  b\n\nc')
  })
})
