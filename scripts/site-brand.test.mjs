// Checks the rules of https://ember-workbench.dev/BRAND.md that a style sheet can break: sections 3
// (the hero) and 12 (type, labels and motion).
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const css = read('site/site.css')
const card = read('site/_src/social-card.html')
const home = read('site/_src/pages/index.html')

test('no text is heavier than 600', () => {
  for (const text of [css, card])
    assert.doesNotMatch(text, /font(?:-weight)?:\s*(?:[789]00|bold)\b/)
  assert.match(css, /strong,\nb,\nth \{\n  font-weight: 600;/, 'the browser shows these at 700')
})

test('no label is in capitals', () => {
  assert.doesNotMatch(css, /text-transform:\s*uppercase/)
})

test('the headline has the flat colour of the tool, and the hero has no grid and no glow', () => {
  assert.match(home, /<h1>[^<]+<\/h1>/)
  assert.match(card, /<h1>[^<]+<\/h1>/)
  const colour = css.match(/--band-headline: (#[0-9a-f]{6});/)[1]
  assert.match(css, /\.hero h1 \{[^}]*color: var\(--band-headline\);/)
  assert.match(card, new RegExp(`h1 \\{\\s+color: ${colour};`))
  assert.doesNotMatch(css, /\.hero-band::(?:before|after)/)
  for (const text of [css, card]) {
    assert.doesNotMatch(text, /background-clip:\s*text/)
    assert.doesNotMatch(text, /(?:linear|radial)-gradient\(/)
  }
})
