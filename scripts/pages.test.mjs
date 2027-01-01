// Checks that pages.yml publishes the knowledge base of the repo as one bundle, at site/docs/: the
// address under tracker.pagesUrl.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

const read = file => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8')
const pages = read('.github/workflows/pages.yml')

test('pages.yml writes the knowledge base as one bundle with the CLI of the commit', () => {
  const build = pages.indexOf("pnpm --filter '@skillsaw/cli...' build")
  const bundle = pages.indexOf(
    'node packages/cli/dist/cli.js publish tree --assets files --out site/docs',
  )
  assert.ok(build !== -1, 'the workflow builds the CLI')
  assert.ok(bundle > build, 'the bundle step runs after the build of the CLI')
  assert.ok(bundle < pages.indexOf('upload-pages-artifact'), 'the upload has the bundle')
  assert.doesNotMatch(pages, /cp -R docs\//, 'the bundle has the pages, so nothing copies them')
})

test('a change to the pages, the config or the viewer publishes the site again', () => {
  for (const path of ['docs/**', '.skillsaw/config.json', 'packages/cli/assets/tree/**'])
    assert.ok(pages.includes(`- '${path}'`), path)
})

test('git and Prettier ignore the bundle of a local preview', () => {
  assert.match(read('.gitignore'), /^site\/docs\/$/m)
  assert.match(read('.prettierignore'), /^site\/docs\/$/m)
})
