// The stack report example of the site: the page that scripts/site-stack-example.mjs writes from
// an invented ledger. The guide page `polish-stack` shows it, and says that the data is invented.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const read = path => readFileSync(join(root, path), 'utf8')

describe('the stack report example', () => {
  const page = read('site/examples/polish-stack/stack-report/index.html')
  const ledger = JSON.parse(read('site/examples/polish-stack/ledger.json'))

  it('has each pull request, each contract entry, each message and each decision of the ledger', () => {
    for (const b of ledger.branches) {
      assert.ok(page.includes(`id="pr-${b.pr}"`), `the stack has #${b.pr}`)
      assert.ok(page.includes(`<h3>${b.title}</h3>`), `the stack has the title of #${b.pr}`)
    }
    for (const list of [ledger.contracts, ledger.messages, ledger.decisions])
      for (const entry of list)
        assert.ok(page.includes(`<span class="id">${entry.id}</span>`), `the page has ${entry.id}`)
  })

  it('has the sections of the current template, and no token of it', () => {
    for (const id of ['end', 'stack', 'contracts', 'messages', 'rounds', 'reviews', 'changelog'])
      assert.ok(page.includes(`<section id="${id}">`), `section#${id}`)
    assert.doesNotMatch(page, /__[A-Z_]+__/)
    assert.ok(page.includes('git push --atomic origin'), 'the push command')
  })

  it('has no path of the computer that built it, and no private link', () => {
    assert.doesNotMatch(page, /\/(?:Users|home|tmp|root)\//)
    assert.doesNotMatch(page, /claude\.ai\/(?:code\/)?artifact/)
  })

  it('is on the guide page, with the note that the data is invented', () => {
    const guide = read('site/_src/pages/guide/polish-stack.html')
    assert.ok(guide.includes('../examples/polish-stack/stack-report/index.html'))
    assert.ok(guide.includes('The data of this example page is invented.'))
  })
})
