import { describe, expect, it } from 'vitest'
import { cardTitle, decodeEntities, escapeHtml, parse } from '../../src/core/html'

describe('parse', () => {
  it('builds a tree with attributes, classes and text', () => {
    const doc = parse('<section id="a"><h2 class="x y">T &amp; U</h2><p>one<br>two</p></section>')
    const h2 = doc.findAll('h2', 'y')[0]!
    expect(h2.text()).toBe('T & U')
    expect(h2.classes()).toEqual(new Set(['x', 'y']))
    expect(doc.findAll('section')[0]!.attrs.id).toBe('a')
    expect(doc.findAll('p')[0]!.text()).toBe('onetwo')
  })

  it('does not parse the content of script and style, and skips comments', () => {
    const doc = parse(
      '<!doctype html><!-- <p>no</p> --><script>if (a < b) { "<p>" }</script><p>yes</p>',
    )
    expect(doc.findAll('p').map(p => p.text())).toEqual(['yes'])
    expect(doc.findAll('script')[0]!.text()).toContain('a < b')
  })

  it('ends a script at its closing tag in upper case or lower case, and at the end of the text', () => {
    const doc = parse('<SCRIPT>a</SCRIPT><p>one</p><script>b</Script ><p>two</p><style>c')
    expect(doc.findAll('script').map(s => s.text())).toEqual(['a', 'b'])
    expect(doc.findAll('p').map(p => p.text())).toEqual(['one', 'two'])
    expect(doc.findAll('style')[0]!.text()).toBe('c')
  })

  it('keeps longer closing tag names inside script and style text', () => {
    const script = 'const sample = "</script-example><p>hidden</p>"'
    const style = 'p::after { content: "</stylesheet><p>hidden</p>" }'
    const doc = parse(`<script>${script}</SCRIPT><style>${style}</STYLE><p>shown</p>`)
    expect(doc.findAll('script').map(node => node.text())).toEqual([script])
    expect(doc.findAll('style').map(node => node.text())).toEqual([style])
    expect(doc.findAll('p').map(node => node.text())).toEqual(['shown'])
  })

  it('reads attributes with single quotes, no quotes and no value', () => {
    const doc = parse(`<input type='text' data-n=3 hidden><a href="x?a=1&amp;b=2">l</a>`)
    expect(doc.findAll('input')[0]!.attrs).toEqual({ type: 'text', 'data-n': '3', hidden: '' })
    expect(doc.findAll('a')[0]!.attrs.href).toBe('x?a=1&b=2')
  })

  it('recovers at the next tag after an incomplete open tag', () => {
    const doc = parse('<draft <p title="a > b">Kept</p>')
    expect(doc.findAll('p')[0]?.attrs.title).toBe('a > b')
    expect(doc.findAll('p')[0]?.text()).toBe('Kept')
  })

  it('closes an open element when an ancestor closes', () => {
    const doc = parse('<ul><li>a<li>b</ul><p>c</p>')
    expect(doc.findAll('p')[0]!.parent!.tag).toBe('#root')
  })

  it('finds an element by id', () => {
    expect(parse('<div><b id="k">v</b></div>').byId('k')!.text()).toBe('v')
  })
})

describe('escapeHtml', () => {
  it('escapes the five special characters', () => {
    expect(escapeHtml(`<a href="x">'&'</a>`)).toBe(
      '&lt;a href=&quot;x&quot;&gt;&#39;&amp;&#39;&lt;/a&gt;',
    )
  })
})

describe('the edges of the parser', () => {
  it('changes each form of a character reference, and keeps one that it does not know', () => {
    expect(decodeEntities('&#x41;&#66;&LT;&rarr;')).toBe('AB<→')
    for (const text of ['&none;', '&#0;', '&#x110000;', '&constructor;', '&amp'])
      expect(decodeEntities(text), text).toBe(text)
  })

  it('reads a comment, a doctype and a tag with no end to the end of the text', () => {
    for (const text of ['a<!-- b', 'a<!doctype', 'a<?xml'])
      expect(parse(text).text(), text).toBe('a')
    expect(parse('a < b <1> <p').text()).toBe('a < b <1> <p')
    expect(parse('</p>a</div>').text()).toBe('a')
  })

  it('gives the title of a card with no chip, no pill and no points', () => {
    const h3 = parse(
      '<h3><span class="work-id">WI-1</span> Add <b>the</b>  job <span data-status="x">New</span><i class="a pts">3</i></h3>',
    ).findAll('h3')[0]
    expect(cardTitle(h3)).toBe('Add the job')
    expect(cardTitle(undefined)).toBe('')
  })
})
