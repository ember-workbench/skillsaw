import { describe, expect, it } from 'vitest'
import { parse, type Node } from '../../src/core/html'
import { textOf, toMarkdown, type MdNode } from '../../src/markdown/core'
import { matches, parseSelector, styledTree } from '../../src/markdown/css'

/** The `main` of an HTML fragment, as the parser of the CLI gives it. */
const page = (html: string): Node => parse(`<main>${html}</main>`).findAll('main')[0]!
const byId = (root: Node, id: string): Node => root.byId(id)!
const sel = (text: string) => parseSelector(text)!

/** The element with the id in the tree that `styledTree` gives. */
function find(n: MdNode, id: string): MdNode | undefined {
  if (n.attrs.id === id) return n
  for (const c of n.children) {
    const hit = typeof c === 'string' ? undefined : find(c, id)
    if (hit) return hit
  }
  return undefined
}

describe('selectors', () => {
  const root = page(`<section id="s" class="a b"><h2 id="h" data-state="current">X</h2>
    <ul class="pros"><li id="l1">1</li><li id="l2" data-kind="good bad">2</li><li id="l3">3</li></ul>
    <a id="w" class="walkthrough" href="">W</a></section>`)

  it('matches classes, ids, attributes and combinators', () => {
    expect(matches(byId(root, 'h'), sel('section.a.b > h2[data-state="current"]'))).toBe(true)
    expect(matches(byId(root, 'h'), sel('section.c h2'))).toBe(false)
    expect(matches(byId(root, 'l2'), sel('.pros li[data-kind~=bad]'))).toBe(true)
    expect(matches(byId(root, 'l2'), sel('#l1 + li'))).toBe(true)
    expect(matches(byId(root, 'l3'), sel('#l1 ~ li'))).toBe(true)
    expect(matches(byId(root, 'l1'), sel('#l3 ~ li'))).toBe(false)
    expect(matches(byId(root, 'w'), sel('a.walkthrough[href=""]'))).toBe(true)
    expect(
      matches(byId(root, 'h'), sel('[data-state^=cur][data-state$=ent][data-state*=rr]')),
    ).toBe(true)
  })

  it('matches the structural pseudo-classes, :not() and :is()', () => {
    expect(matches(byId(root, 'l1'), sel('li:first-child'))).toBe(true)
    expect(matches(byId(root, 'l3'), sel('li:last-child:nth-child(2n+1)'))).toBe(true)
    expect(matches(byId(root, 'l2'), sel('li:nth-child(odd)'))).toBe(false)
    expect(matches(byId(root, 'l2'), sel('li:not(:first-child):not(:last-child)'))).toBe(true)
    expect(matches(byId(root, 'h'), sel(':is(h1, h2)'))).toBe(true)
  })

  it('never matches a state that a page at rest does not have', () => {
    expect(matches(byId(root, 'w'), sel('a:hover'))).toBe(false)
    expect(matches(byId(root, 'w'), sel('a:not(:focus-visible)'))).toBe(true)
  })

  it('reads ::before and ::after, and gives up on a selector that it cannot match', () => {
    expect(sel('h2[data-state="current"]::before').element).toBe('before')
    expect(sel('a:after').element).toBe('after')
    for (const text of ['li::marker', 'a:has(b)', 'a::before span', 'a:lang(en)', '&.x'])
      expect(parseSelector(text), text).toBeUndefined()
  })

  it('gives the specificity: ids, then classes, then tags', () => {
    expect(sel('#a').spec).toBeGreaterThan(sel('.a.b.c').spec)
    expect(sel('.a').spec).toBeGreaterThan(sel('main section h2').spec)
    expect(sel(':where(#a) li').spec).toBe(sel('li').spec)
    expect(sel(':is(#a, li)').spec).toBe(sel('#a').spec)
  })
})

describe('styledTree', () => {
  const tree = (html: string, css: string) => styledTree(page(html), css)

  it('gives the text of ::before and ::after, with CSS escapes and attr()', () => {
    const t = tree(
      `<h2 id="h" data-state="proposed">State</h2><a id="a" class="walkthrough" href="w.html">Go</a>
       <article id="d" class="decision" data-kind="product"><h3>D</h3></article>`,
      `h2[data-state="proposed"]::before{content:"To-be"}
       a.walkthrough::after{content:"Open \\2197"}
       .decision[data-kind]::before{content:attr(data-kind) counter(x)}`,
    )
    expect(find(t, 'h')!.children[0]).toEqual({ tag: '#before', attrs: {}, children: ['To-be'] })
    expect(find(t, 'a')!.children.at(-1)).toEqual({
      tag: '#after',
      attrs: {},
      children: ['Open ↗'],
    })
    expect(find(t, 'd')!.children[0]).toEqual({ tag: '#before', attrs: {}, children: ['product'] })
  })

  it('reads an escape that is no character as U+FFFD, as a browser does', () => {
    const tree = styledTree(
      page('<p id="a">x</p>'),
      '#a::before { content: "\\d800 q" } #a::after { content: "\\0 z" }',
    )
    expect(textOf(find(tree, 'a')!)).toBe('\ufffdqx\ufffdz')
  })

  it('takes an element that HTML does not know as inline, also when its name is constructor', () => {
    const root = page('<constructor id="a">x</constructor>')
    expect(find(styledTree(root, ''), 'a')!.attrs['#display']).toBe('inline')
    expect(find(styledTree(root, 'main { display: flex }'), 'a')!.attrs['#display']).toBe('block')
  })

  it('takes the rule that wins the cascade: importance, then specificity, then order', () => {
    const t = tree(
      `<div><span id="one" class="s" data-state="proposed">A</span></div>
       <div><span id="two" class="s" data-state="proposed">B</span><span>C</span></div>`,
      `.s[data-state="proposed"]:only-child::before{content:"Proposed"}
       .s[data-state="proposed"]::before{content:"After"}
       .s::after{content:"x" !important}
       span.s[data-state]::after{content:"y"}`,
    )
    expect(toMarkdown(t)).toBe('[Proposed] A [x]\n\n[After] B [x]C\n')
  })

  it('applies the media rules of a wide screen in light mode, and not the print rules', () => {
    const t = tree(
      '<p id="p">P</p>',
      `@media (max-width:640px){#p::before{content:"Narrow"}}
       @media print{#p::after{content:"Print"}}
       @media screen and (min-width: 600px){#p::after{content:"Wide"}}
       @media (prefers-color-scheme: dark){#p::before{content:"Dark"}}`,
    )
    expect(toMarkdown(t)).toBe('P [Wide]\n')
  })

  it('gives the display: the rules of the page, the browser default, and none when hidden', () => {
    const t = tree(
      `<div id="box" class="row"><span id="in">A</span><b id="b">B</b></div>
       <ul><li id="li">x</li></ul><p id="h" hidden>H</p><span id="blk" class="block">S</span>`,
      '.row{display:flex}.block{display:block}',
    )
    expect(find(t, 'box')!.attrs['#display']).toBe('flex')
    // The browser gives each child of a flex box the display block.
    expect(find(t, 'in')!.attrs['#display']).toBe('block')
    expect(find(t, 'li')!.attrs['#display']).toBe('list-item')
    expect(find(t, 'h')!.attrs['#display']).toBeUndefined()
    expect(find(t, 'blk')!.attrs['#display']).toBe('block')
  })

  it('marks an inline badge with a side margin, with the value of a custom property', () => {
    const t = tree(
      '<h3><span id="r" class="req-id">FR-1</span>Hold</h3><span id="z" class="zero">x</span>',
      ':root{--space-2:8px;--none:0}.req-id{display:inline-block;margin-right:var(--space-2)}.zero{margin:0 var(--none)}',
    )
    expect(find(t, 'r')!.attrs['#space']).toBe('after')
    expect(find(t, 'z')!.attrs['#space']).toBeUndefined()
    expect(toMarkdown(t)).toBe('### FR-1 Hold\n\nx\n')
  })

  it('reads no ::before in a pre, no child of a skipped element and no child of an SVG', () => {
    const t = tree(
      `<pre id="pre"><span class="n">1</span>code</pre><div id="skip" data-md="skip"><p>No</p></div>
       <svg id="svg"><title>Health 72</title><rect/></svg>`,
      '.n::before{content:"Line"}',
    )
    expect((find(t, 'pre')!.children[0] as MdNode).children).toEqual(['1'])
    expect(find(t, 'skip')!.children).toEqual([])
    expect(find(t, 'svg')).toEqual({
      tag: 'svg',
      attrs: { id: 'svg', 'aria-label': 'Health 72' },
      children: [],
    })
  })

  it('puts the Markdown of an override in place of its element', () => {
    const t = styledTree(page('<div id="app"><p>Step 1 of 9</p></div><p>After</p>'), '', [
      { selector: '#app', markdown: () => '## Steps\n\n1. All' },
    ])
    expect(toMarkdown(t)).toBe('## Steps\n\n1. All\n\nAfter\n')
  })
})
