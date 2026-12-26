import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import { dedent, toMarkdown, type MdNode } from '../../src/markdown/core'

/** The Markdown of an HTML fragment, with no newline at its end. */
const md = (html: string): string =>
  toMarkdown(parse(`<main>${html}</main>`).findAll('main')[0]!).slice(0, -1)
const el = (
  tag: string,
  attrs: Record<string, string>,
  ...children: (MdNode | string)[]
): MdNode => ({ tag, attrs, children })

describe('each inline element', () => {
  it.each([
    ['<code></code>x', 'x'],
    ['<code>`a</code>', '`` `a ``'],
    ['<kbd>K</kbd> <samp>S</samp>', '`K` `S`'],
    ['<b> </b>x', 'x'],
    ['a<b> b </b>c', 'a **b** c'],
    ['<i>i</i> <cite>c</cite> <del>d</del> <s>s</s>', '*i* *c* ~~d~~ ~~s~~'],
    ['a<wbr>b', 'ab'],
    ['<img>x', 'x'],
    ['<img alt="A [b]">', '[Image: A \\[b\\]]'],
    ['<img src="data:x">', '[Image: no description]'],
    ['<img src="a.png">', '![](a.png)'],
    ['<img src="a(1).png" alt="A">', '![A](<a(1).png>)'],
    ['<audio src="a.mp3" aria-label="Talk"></audio>', '[Audio: Talk](a.mp3)'],
    ['<video src="data:x"></video>', '[Video]'],
    ['<video></video>', '[Video]'],
    ['<iframe></iframe>', '[Embedded page]'],
    ['<svg><title>Chart *1*</title></svg>', '[Graphic: Chart \\*1\\*]'],
    ['<a>none</a>', 'none'],
    ['<a href="JavaScript:x()">run</a>', 'run'],
    ['<a href="x.html"></a>', '<x.html>'],
    ['<a href="https://a.dev">https://a.dev</a>', '<https://a.dev>'],
    ['<a href="a <b>">x</a>', '[x](<a %3Cb%3E>)'],
    ['<label>L <input></label><label>M</label>', 'M'],
    ['<button>B</button>x', 'x'],
    ['<u>u</u>', 'u'],
  ])('%s', (html, want) => {
    expect(md(`<p>${html}</p>`)).toBe(want)
    expect(md(html)).toBe(want)
  })

  it('puts a space on each side of a badge that has the margins', () => {
    const badge = (space: string) =>
      toMarkdown(el('p', {}, 'a', el('span', { '#space': space }, 'b'), 'c'))
    expect(['before', 'after', 'both', 'x'].map(badge)).toEqual([
      'a bc\n',
      'ab c\n',
      'a b c\n',
      'abc\n',
    ])
  })

  it('reads a link in a flex box, and a sign or a colon of the CSS', () => {
    const flex = el('a', { href: 'x', '#display': 'inline-flex' }, el('b', {}, 'A'), 'B')
    expect(toMarkdown(el('p', {}, flex))).toBe('[**A** B](x)\n')
    const before = (text: string) => toMarkdown(el('p', {}, el('#before', {}, text), 'x'))
    expect(['', 'A:', '▸', '+', 'No'].map(before)).toEqual([
      'x\n',
      'x\n',
      'x\n',
      '\\+ x\n',
      '[No] x\n',
    ])
  })
})

describe('each block element', () => {
  it.each([
    ['<h2></h2><p></p><hr><h6>Six</h6>', '---\n\n###### Six'],
    ['<blockquote><p>a</p><p>b</p></blockquote><blockquote></blockquote>', '> a\n>\n> b'],
    ['<summary></summary><p>x</p>', 'x'],
    ['<header><p>o</p></header>', 'o'],
    ['<header><h1>T</h1><p>o</p></header>', '# T\n\no'],
    ['<ul><li></li><li>a</li></ul>', '-\n- a'],
    ['<ul><li hidden>no</li><p>direct</p></ul>', '- direct'],
    ['<ol start="x"><li>a</li><li>b</li></ol>', '1. a\n2. b'],
    ['<pre></pre><pre> </pre>', ''],
    ['<pre class="language-py">x<br>y<span aria-hidden="true">no</span></pre>', '```py\nx\ny\n```'],
    ['<pre><ins>a\n\nb</ins></pre>', '```diff\n+a\n \n+b\n```'],
    ['<script>x()</script><style>p{}</style>', ''],
    ['<script type="text/x-mermaid">\n  flowchart LR\n</script>', '```mermaid\nflowchart LR\n```'],
    ['<nav class="toc">t</nav><nav>n</nav>', 'n'],
    ['<div class="tab-panel"><p>x</p></div>', 'x'],
    [
      '<div class="tabs"><b data-tab="a">A</b></div><div class="tab-panel" data-tab="a">x</div>',
      '## A\n\nx',
    ],
    [
      '<h6>S</h6><div class="tabs"><b data-tab="a">A</b></div><div class="tab-panel" data-tab="a">x</div>',
      '###### S\n\n###### A\n\nx',
    ],
    ['<blockquote class="tabs"><b data-tab="a">A</b></blockquote>', '> **A**'],
    ['<figure><img src="a.png" alt="A"><figcaption>F</figcaption></figure>', '![A](a.png)\n\nF'],
    [
      '<dl><div><dt>A:</dt><dd>1</dd><dd>2</dd></div><dt>B</dt><dt>C</dt><dd></dd><dt></dt><dd>x</dd><p>no</p><dt hidden>h</dt></dl>',
      '- **A:** 1\n- **A:** 2\n- **B**\n- **C:**\n- x',
    ],
    ['<dl><dt></dt><dd></dd></dl>', ''],
    ['<table></table>', ''],
    [
      '<table><caption>Cap</caption><tfoot><tr><td>f</td></tr></tfoot><tr><th>h</th><td>d</td></tr></table>',
      '**Cap**\n\n|  |  |\n| --- | --- |\n| f |  |\n| h | d |',
    ],
    [
      '<table><tr><th colspan="x">a</th><th colspan="999">b</th></tr></table>',
      `| a | b |${'  |'.repeat(49)}\n|${' --- |'.repeat(51)}`,
    ],
  ])('%s', (html, want) => {
    expect(md(html)).toBe(want)
  })

  it('takes the label of a tab from its own group', () => {
    const tabs = (group: string, label: string) =>
      `<div class="tabs" data-group="${group}"><b data-tab="a">${label}</b></div>`
    const panel = '<div class="tab-panel" data-group="one" data-tab="a">x</div>'
    expect(md(tabs('one', 'One') + tabs('two', 'Two') + panel)).toBe('## One\n\nx')
  })

  it('writes an element on its own as the text of a block or of a line', () => {
    expect(toMarkdown(el('span', {}, 'a'))).toBe('a\n')
    expect(toMarkdown(el('a', { href: 'x', '#display': 'block' }, 'a'))).toBe('[a](x)\n')
    expect(toMarkdown(el('i', { '#display': 'block' }, el('p', {}, 'a')))).toBe('a\n')
    expect(toMarkdown(el('i', { '#display': 'block' }, 'a'))).toBe('*a*\n')
  })
})

describe('the explanation of a diagram', () => {
  const uml = (details: string, attrs = '') =>
    md(
      `<figure class="uml"${attrs}><script type="text/x-mermaid">a</script><script class="uml-details" type="application/json">${details}</script></figure>`,
    )
  const NONE = '```mermaid\na\n```'

  it.each(['[', '[]', 'null', '3', '{}'])('writes no list for the data %s', data => {
    expect(uml(data)).toBe(NONE)
  })

  it('writes the title, the texts and the lists of each element, and the parts that are there', () => {
    const data = {
      A: {
        title: 'A',
        summary: 'Sum',
        body: 'One\ntwo\n\nThree',
        why: 'W',
        paths: ['a.ts', 3, 'b'],
      },
      B: { title: 'Bee', reqs: ['FR-1'], paths: 7 },
      C: 5,
      D: null,
    }
    expect(uml(JSON.stringify(data), ' data-title="T"')).toBe(
      `**Diagram: T**\n\n${NONE}\n\nElements of the diagram:\n\n` +
        '- **A**: Sum\n\n  One  \n  two\n\n  Three\n\n  Why: W\n\n  Paths: `a.ts`, `b`\n' +
        '- **Bee** (`B`)\n\n  Requirements: FR-1\n- **C**\n- **D**',
    )
  })
})

describe('dedent', () => {
  it('gives no text for blank lines, and reads a line end of Windows', () => {
    expect(dedent(' \n\t\n')).toBe('')
    expect(dedent('\r\n  a  \r\n\r\n  b\r\n')).toBe('a\n\nb')
  })
})
