import { describe, expect, it } from 'vitest'
import { parse, type Node } from '../../src/core/html'
import type { MdNode } from '../../src/markdown/core'
import { matches, parseSelector, styledTree } from '../../src/markdown/css'

const page = (html: string): Node => parse(`<main>${html}</main>`).findAll('main')[0]!

describe('each selector form', () => {
  const root =
    page(`<p id="p1" lang="en-GB" data-x="One">1</p><b id="b1"></b><p id="p2" lang="en">2</p>
    <b id="b2">x</b><p id="p3" lang="english">3</p>
    <form><input id="i1" checked disabled><select id="s1"><option id="o1" selected>a</option></select></form>
    <div><a id="a1" href="#x">a</a><a id="a2">b</a></div><details id="d1" open></details><dialog id="d2"></dialog>
    <i id="a:b" class="1x">y</i>`)
  const all = (n: Node): Node[] => n.elements().flatMap(c => [c, ...all(c)])
  /** The ids of the elements that match, or "none" when the selector cannot be read. */
  const ids = (text: string): string => {
    const s = parseSelector(text)
    if (!s) return 'none'
    return all(root)
      .filter(n => matches(n, s))
      .map(n => n.attrs.id ?? n.tag)
      .join(' ')
  }

  it.each([
    ['main > p:first-of-type', 'p1'],
    ['p:last-of-type', 'p3'],
    ['form:only-of-type', 'form'],
    ['p:only-of-type', ''],
    ['main > :nth-child(3)', 'p2'],
    ['main > :nth-child( even )', 'b1 b2 form d1 a:b'],
    ['main > p:nth-child(odd)', 'p1 p2 p3'],
    ['main > :nth-child(-n+2)', 'p1 b1'],
    ['main > :nth-child(+n+9)', 'd2 a:b'],
    ['p:nth-child(4n)', ''],
    ['p:nth-child(4n+1)', 'p1 p3'],
    ['main > :nth-last-child(2)', 'd2'],
    ['p:nth-of-type(2)', 'p2'],
    ['p:nth-last-of-type(1)', 'p3'],
    ['p:nth-child(x)', 'none'],
    [':root', ''],
    [':link', 'a1'],
    ['a:any-link', 'a1'],
    [':checked', 'i1 o1'],
    [':disabled', 'i1'],
    [':enabled', 's1 o1'],
    [':open', 'd1'],
    ['b:defined', 'b1 b2'],
    ['b:empty', 'b1'],
    ['b:empty(1)', 'none'],
    ['[lang|=en]', 'p1 p2'],
    ['[lang^=en]', 'p1 p2 p3'],
    ['[lang^=""]', ''],
    ['[data-x="one"]', ''],
    ['[data-x="ONE" i]', 'p1'],
    ["[data-x='One']", 'p1'],
    ['[data-x="a\\]"]', ''],
    ['[data-x=a\\]b]', ''],
    ['[ns|lang]', 'none'],
    ['[lang', 'none'],
    ['[=x]', 'none'],
    ['#a\\:b', 'a:b'],
    ['.\\31 x', 'a:b'],
    ['p, b', 'none'],
    ['p!', 'none'],
    ['. x', 'none'],
    ['', 'none'],
    ['*', 'p1 b1 p2 b2 p3 form i1 s1 o1 div a1 a2 d1 d2 a:b'],
    ['p >', 'none'],
    ['form>input', 'i1'],
    ['p + b', 'b1 b2'],
    ['p+p', ''],
    ['p ~ p', 'p2 p3'],
    ['p::before b', 'none'],
    ['p::before::after', 'none'],
    ['p::before(x)', 'none'],
    ['p::marker', 'none'],
    ['p:not(#p1', 'none'],
    ['p:not(#p1, #p2)', 'p3'],
    ['p:not(:unknown)', 'none'],
    ['p:is(:unknown, #p2)', 'p2'],
    ['p:is(#p2::before)', ''],
    ['p:unknown', 'none'],
    ['main b:not(p + b:empty)', 'b2'],
  ])('%s matches "%s"', (text, want) => {
    expect(ids(text)).toBe(want)
  })

  it('takes a node with no parent as an only child', () => {
    const alone = root
    alone.parent = undefined
    expect(matches(alone, parseSelector('main:only-child:first-child')!)).toBe(true)
    expect(matches(alone, parseSelector('div main')!)).toBe(false)
    expect(matches(alone, parseSelector('div > main')!)).toBe(false)
    expect(matches(alone, parseSelector('div + main')!)).toBe(false)
  })
})

describe('each CSS form', () => {
  const at = (n: MdNode, id: string): MdNode | undefined => {
    if (n.attrs.id === id) return n
    for (const c of n.children) {
      const hit = typeof c === 'string' ? undefined : at(c, id)
      if (hit) return hit
    }
    return undefined
  }
  /** The styled `<p id="p">` as text: its display, its space, and its children. */
  const shown = (css: string, html = '<p id="p">P</p>'): string => {
    const p = at(styledTree(page(html), css), 'p')!
    const text = p.children.map(c => (typeof c === 'string' ? c : `<${c.children.join('')}>`))
    return [p.attrs['#display'], p.attrs['#space'], text.join('')].filter(Boolean).join(' ')
  }
  const B = (query: string) => `@media ${query} { #p::before { content: "B" } }`

  it.each([
    ['all', true],
    ['not all', false],
    ['not print', true],
    ['only screen', true],
    ['print, screen', true],
    ['speech', false],
    ['(width >= 80em)', true],
    ['(width > 1280px)', false],
    ['(width < 1281px)', true],
    ['(width <= 1279px)', false],
    ['(width = 1280px)', true],
    ['(min-height: 900px)', true],
    ['(max-height: 899px)', false],
    ['(min-width: 81rem)', false],
    ['(prefers-reduced-motion: reduce)', false],
    ['(prefers-reduced-motion: no-preference)', true],
    ['(prefers-contrast: more)', false],
    ['(forced-colors: none)', true],
    ['(hover: hover) and (any-hover: hover)', true],
    ['(pointer: fine) and (any-pointer: fine)', true],
    ['(orientation: landscape)', true],
    ['(orientation: portrait)', false],
    ['(unknown: 1)', false],
    ['(%)', false],
  ])('@media %s applies: %s', (query, applies) => {
    expect(shown(B(query))).toBe(applies ? 'block <B>P' : 'block P')
  })

  it.each([
    ['@import url("a;{.css"); #p::before { content: "a}\\"b" }', 'block <a}"b>P'],
    ['@supports (display: grid) { @layer x { #p { display: grid } } }', 'grid P'],
    ['@font-face { font-family: x } #p { display: flex }', 'flex P'],
    ['@layer a, b; #p { display: inline; margin: 0 1px 0 2px }', 'inline both P'],
    ['#p { display: inline; margin: 1px }', 'inline both P'],
    ['#p { display: inline; margin: 0 auto 0 3px }', 'inline before P'],
    ['#p { display: inline; margin-inline: 0 3px }', 'inline after P'],
    ['#p { display: inline; margin-inline: 3px }', 'inline both P'],
    ['#p { display: inline; margin-inline-start: 3px }', 'inline before P'],
    ['#p { display: inline; margin-left: 3px }', 'inline before P'],
    ['#p { display: inline; margin-inline-end: calc( 3px + 1em) }', 'inline after P'],
    ['#p { display: inline; margin-right: var(--no, 4px) }', 'inline after P'],
    ['#p { display: inline; margin-right: var(--no) }', 'inline P'],
    [
      ':root { --a: var(--b); --b: 2px } #p { display: inline; margin-right: var(--a) }',
      'inline after P',
    ],
    ['#p { display: none }', 'P'],
    ['#p { display: initial }', 'inline P'],
    ['#p { display: unset }', 'inline P'],
    ['#p { display: revert }', 'block P'],
    ['main { display: grid } #p { display: inherit }', 'grid P'],
    ['#p { display: inline; float: none }', 'inline P'],
    ['#p { display: inline; float: }', 'inline P'],
    ['#p { display: inline; float: left }', 'block P'],
    ['#p { display: inline-flex; position: absolute }', 'flex P'],
    ['#p { display: inline-block; position: fixed }', 'block P'],
    ['#p { display: table-cell; float: right }', 'block P'],
    ['#p { display: contents; float: right }', 'contents P'],
    ['main { display: flex } #p { display: none }', 'P'],
    [
      '#p { display } #p { color: red } #p { display: grid !IMPORTANT } #p { display: flex }',
      'grid P',
    ],
    ['#p { display: inline; margin: ; }', 'inline P'],
    ["#p::after { content: 'a\\\nb' attr(ID) attr(none) counter(x) }", 'block P<abp>'],
    ['#p::after { content: "\\110000 \\26 " }', 'block P<\ufffd&>'],
    ['#p::before { content: "never', 'block P'],
    ['#p { display: grid', 'grid P'],
    ['/* #p { display: grid } */', 'block P'],
    ['#p', 'block P'],
  ])('%s', (css, want) => {
    expect(shown(css)).toBe(want)
  })

  it('reads the display of the browser for a hidden, a closed and an unknown element', () => {
    const display = (html: string) => shown('', html)
    expect(display('<p id="p" hidden="until-found">P</p>')).toBe('block P')
    expect(display('<dialog id="p">P</dialog>')).toBe('P')
    expect(display('<dialog id="p" hidden="until-found">P</dialog>')).toBe('P')
    expect(display('<dialog id="p" open>P</dialog>')).toBe('block P')
    expect(display('<input id="p" type="HIDDEN">')).toBe('')
    expect(display('<input id="p" type="text">')).toBe('inline-block')
    expect(display('<x-y id="p">P</x-y>')).toBe('inline P')
    expect(shown('', '<p id="p" style="display: flex">P</p>')).toBe('flex P')
  })

  it('keeps the label of an SVG, and leaves out an override with a selector it cannot read', () => {
    const root = page('<svg id="s" aria-label="L"><title>T</title></svg><p id="p">P</p>')
    const own = [
      { selector: 'p:unknown', markdown: () => 'no' },
      { selector: '#p', markdown: (n: Node) => `yes ${n.attrs.id}` },
    ]
    const tree = styledTree(root, '', own)
    expect(at(tree, 's')!.attrs['aria-label']).toBe('L')
    expect(tree.children.at(-1)).toEqual({ tag: '#md', attrs: {}, children: ['yes p'] })
  })
})
