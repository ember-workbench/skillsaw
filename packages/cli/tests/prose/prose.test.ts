import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import {
  formatProblem,
  htmlBlocks,
  lintText,
  markdownBlocks,
  proseErrors,
} from '../../src/prose/prose'

const ids = (text: string, file = 'a.md') => lintText(text, file).map(p => p.id)

describe('contrast framing', () => {
  it.each([
    'Use a table, not prose.',
    'The cache is the problem, not the key.',
    'Show the id (not the label) in the cell.',
    'This is not just a dashboard.',
    'The change is not only for admins.',
    "It isn't about speed.",
    'The plan does not merely move the files.',
    "It's not a bug, it's a missing feature.",
    'This is not a library — it is a set of rules.',
    'The fix is not the cache but the key.',
    'We keep the flag not because it is fast, but because it is safe.',
    'Use the config rather than an environment variable.',
    'The page is more than just a report.',
    'The work is less about code and more about trust.',
    'Not a rewrite. Just a new table.',
  ])('finds "%s"', text => {
    expect(ids(text)).toContain('STE-CONTRAST')
  })

  it.each([
    'Do not merge the pull request before the check passes.',
    'If the file is not there, the command stops.',
    'The command does not write a file.',
    'Not all users have a role.',
    'The cache is the problem.',
    'Use the id of the row instead of its label.',
  ])('accepts "%s"', text => {
    expect(ids(text)).not.toContain('STE-CONTRAST')
  })

  it('finds the pattern next to inline code', () => {
    expect(ids('The call returns `null`, not `undefined`.')).toContain('STE-CONTRAST')
    expect(
      ids(
        '<html><body><p>It returns <code>null</code>, not <code>undefined</code>.</p></body></html>',
        'a.html',
      ),
    ).toContain('STE-CONTRAST')
  })
})

describe('the other rules', () => {
  it('finds a dash that joins two clauses, and accepts a range and an empty cell', () => {
    expect(ids('The check fails — fix the page.')).toEqual(['STE-DASH'])
    expect(ids('The check fails – fix the page.')).toEqual(['STE-DASH'])
    expect(ids('Use 1–3 workers.')).toEqual([])
    expect(ids('| Key | — |')).toEqual([])
  })

  it('finds a word that is not in the STE dictionary, and gives the STE word', () => {
    const [p] = lintText('Leverage the cache to make the page fast.', 'a.md')
    expect(p).toMatchObject({ id: 'STE-WORD', fix: 'use "use"' })
    expect(ids('Make sure that the test passes.')).toEqual([])
    expect(ids('We ensure that the test passes.')).toEqual(['STE-WORD'])
  })

  it('finds filler, phrasal verbs and a question that the next sentence answers', () => {
    expect(ids("It's worth noting that the job retries.")).toEqual(['STE-FILLER'])
    expect(ids("Let's add a column.")).toEqual(['STE-FILLER'])
    expect(ids('Set up the database before the tests.')).toEqual(['STE-PHRASAL'])
    expect(ids('The result? A page that loads in one second.')).toEqual(['STE-QUESTION'])
    expect(ids('Why? Because the cache is old.')).toEqual(['STE-QUESTION'])
    expect(ids('Who owns the table after the release?')).toEqual([])
  })

  it('finds a sentence of more than 25 words, one problem for each sentence', () => {
    const long = `The ${'word '.repeat(25).trim()}.`
    expect(ids(`${long} ${long} A short one.`)).toEqual(['STE-LENGTH', 'STE-LENGTH'])
    expect(ids(`${'word '.repeat(25).trim()}.`)).toEqual([])
    // "e.g." does not end the sentence, so this is one sentence of 27 words.
    expect(ids(`Use a tool, e.g. Ruff, and ${'word '.repeat(21).trim()}.`)).toEqual(['STE-LENGTH'])
  })

  it('ends a sentence before a word in bold and before inline code', () => {
    const half = `The ${'word '.repeat(14).trim()}.`
    expect(ids(`${half} **Yes** ${'word '.repeat(14).trim()}.`)).toEqual([])
    expect(ids(`${half} \`low\`: ${'word '.repeat(14).trim()}.`)).toEqual([])
    expect(ids(`${half} ▲ UP ${'word '.repeat(14).trim()}.`)).toEqual([])
  })

  it('gives one problem for each rule in a block', () => {
    expect(ids('Use a table, not prose, and a list, not a paragraph.')).toEqual(['STE-CONTRAST'])
  })
})

describe('markdownBlocks', () => {
  it('skips front matter, code, link targets, comments and quotes, and keeps the line numbers', () => {
    const md = [
      '---',
      'description: Use a table, not prose.',
      '---',
      'Run `a, not b` now.',
      '```',
      'x = "a, not b"',
      '```',
      '<!-- a, not b -->',
      '> The user said: a, not b.',
      'See [the page](https://example.com/a,-not-b).',
      'Use a table, not prose.',
    ].join('\n')
    expect(markdownBlocks(md).map(b => b.where)).toEqual(['line 4', 'line 10', 'line 11'])
    expect(lintText(md, 'a.md').map(formatProblem)).toEqual([
      'line 11: STE-CONTRAST "Use a table, not prose.": say what it is or what to do; write a "Do not" sentence only to stop an error',
    ])
  })

  it('ends a fence at its own closing line, also after a blank line', () => {
    const md = ['```', 'code', '```', '', 'Use a table, not prose.', '', '```', 'more', '```'].join(
      '\n',
    )
    expect(markdownBlocks(md)).toEqual([{ where: 'line 5', text: 'Use a table, not prose.' }])
  })

  it('reads the text between two horizontal rules: front matter is only at the start', () => {
    const text = '---\nname: x\n---\nOne\n\n---\n\nTwo\n\n---\n\nThree\n'
    expect(markdownBlocks(text).filter(b => b.text !== '---')).toEqual([
      { where: 'line 4', text: 'One' },
      { where: 'line 8', text: 'Two' },
      { where: 'line 12', text: 'Three' },
    ])
    expect(markdownBlocks('One\n\n---\nTwo\n---\n').map(b => b.text)).toContain('Two')
  })

  it('skips a fence that has a shorter fence in it', () => {
    const text = 'One\n\n````md\n```js\ncode\n```\nstill code\n````\n\nTwo\n'
    expect(markdownBlocks(text).map(b => b.text)).toEqual(['One', 'Two'])
  })

  it('makes one block of each table cell, and skips the separator row', () => {
    expect(markdownBlocks('| A | B |\n|---|:--|\n| one | two |').map(b => b.text)).toEqual([
      'A',
      'B',
      'one',
      'two',
    ])
  })
})

describe('htmlBlocks', () => {
  const page = (body: string) =>
    parse(`<html><head><title>a, not b</title></head><body>${body}</body></html>`)

  it('gives the nearest id as the place, and keeps cells and items apart', () => {
    const doc = page(
      '<section id="goals"><h2>Goals</h2><ul><li>One</li><li>Two</li></ul></section>',
    )
    expect(htmlBlocks(doc)).toEqual([
      { where: '#goals', text: 'Goals' },
      { where: '#goals', text: 'One' },
      { where: '#goals', text: 'Two' },
    ])
  })

  it('skips the head, code, quotes, Mermaid, the interview and a block with data-ste="off"', () => {
    const doc = page(
      [
        '<pre>a, not b</pre>',
        '<blockquote>a, not b</blockquote>',
        '<figure class="uml"><pre class="mermaid">a, not b</pre></figure>',
        '<section id="interview"><table><tr><td>a, not b</td></tr></table></section>',
        '<div data-ste="off">a, not b</div>',
        '<p id="ok">Fine.</p>',
      ].join(''),
    )
    expect(proseErrors(doc)).toEqual([])
    expect(htmlBlocks(doc)).toEqual([{ where: '#ok', text: 'Fine.' }])
  })

  it('joins inline tags, breaks at a block, and gives the place of the first text', () => {
    expect(
      htmlBlocks(
        parse('<p>a <b>b</b> <code>c</code><img>d</p>e<div id="x"> <p id="y">f</p>g</div><i>h</i>'),
      ),
    ).toEqual([
      { where: 'p', text: 'a b `…`d' },
      { where: '#root', text: 'e' },
      { where: '#y', text: 'f' },
      { where: '#x', text: 'g' },
      { where: 'i', text: 'h' },
    ])
  })

  it('gives the place of a block that starts with a space or with inline code', () => {
    const page = '<p id="a">One</p><p id="b"> <b>Two</b></p><p id="c"><code>x</code> three</p>'
    expect(htmlBlocks(parse(page)).map(b => b.where)).toEqual(['#a', '#b', '#c'])
  })

  it('reports a problem with its place', () => {
    const doc = page('<section id="problem"><p>The cache is slow, not broken.</p></section>')
    expect(proseErrors(doc)).toEqual([
      '#problem: STE-CONTRAST "The cache is slow, not broken.": say what it is or what to do; write a "Do not" sentence only to stop an error',
    ])
  })
})
