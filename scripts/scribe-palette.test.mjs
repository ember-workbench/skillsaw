// The Scribe palette of the site: the search index, and the palette on each page.
import assert from 'node:assert/strict'
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { SITE, indexOf, pagesOf } from './scribe-palette/index.mjs'

test('the search index has the pages and the headings of the guide', () => {
  const index = indexOf()
  const guide = index.filter(entry => entry.url.startsWith('guide/'))
  const pages = new Set(guide.map(entry => entry.url.split('#')[0]))
  // One page for each guide source page, so a new guide page needs no change here.
  const sources = readdirSync(join(SITE, '_src/pages/guide')).filter(file => file.endsWith('.html'))
  assert.equal(pages.size, sources.length)
  assert.ok(
    guide.some(entry => entry.url.startsWith('guide/tree.html#')),
    'no tree headings',
  )
  assert.ok(!index.some(entry => /^(examples|docs|_src|vendor)\//.test(entry.url)))
})

test('each page loads the palette and has one target in its header', () => {
  for (const file of ['palette.js', 'palette.css'])
    assert.ok(existsSync(join(SITE, 'vendor/scribe-palette', file)), `no vendor/${file}`)
  for (const { url, html } of pagesOf()) {
    assert.equal(html.match(/data-scribe-palette\b/g)?.length, 1, url)
    assert.match(html, /data-label="Search the guide"/, url)
    assert.match(html, /href="(\.\.\/)?vendor\/scribe-palette\/palette\.css"/, url)
    assert.match(
      html,
      /<script type="module" src="(\.\.\/)?vendor\/scribe-palette\/palette\.js"><\/script>/,
      url,
    )
  }
})
