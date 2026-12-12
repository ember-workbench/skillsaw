// The polish review examples of the site: the short review body links the quality report of its
// round, and says that the report has the table of the findings, the gates and the notes. So the
// example report of each round must have the section of the round.
import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const SITE_URL = 'https://ember-workbench.dev/skillsaw/'

describe('the polish review examples', () => {
  for (const n of [1, 2]) {
    it(`round ${n}: the report that the review links has the section of the round`, () => {
      const review = JSON.parse(
        readFileSync(join(root, `site/examples/pr/round-${n}.review.json`), 'utf8'),
      )
      const record = JSON.parse(
        readFileSync(join(root, `site/examples/pr/round-${n}.record.json`), 'utf8'),
      )
      assert.ok(review.review.body.includes(record.report), 'the review body links the report')
      assert.ok(record.report.startsWith(SITE_URL), 'the report is a page of the site')
      const page = join(root, 'site', record.report.slice(SITE_URL.length))
      assert.ok(existsSync(page), `${page} exists`)
      const html = readFileSync(page, 'utf8')
      const sections = html.match(/<section id="round">/g) ?? []
      assert.equal(sections.length, 1, 'one section of the round')
      assert.match(html, new RegExp(`Polish round ${n} of ${record.rounds}`))
      for (const f of record.findings)
        assert.ok(html.includes(f.file), `the table of the round has ${f.file}`)
      assert.ok(
        html.indexOf('<section id="round">') < html.indexOf('<section id="trend">'),
        'the section of the round comes before the history of the branch',
      )
    })
  }
})
