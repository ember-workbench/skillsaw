// Tests for the interview map of the landing page: its counts and its examples come from the
// interview records of the example runs.
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { inline } from './build-site.mjs'
import { interviewMap, MAP_RUNS, mapTotal } from './site-interview-map.mjs'
import { PHASES } from './site-lifecycle.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const record = name =>
  JSON.parse(readFileSync(join(root, `site/examples/interviews/${name}.json`), 'utf8'))
const html = interviewMap(record, inline)

/** The panel of one run. */
const panel = skill => {
  const start = html.indexOf(`<article class="imap-run" id="imap-${skill}"`)
  assert.notEqual(start, -1, `no panel for ${skill}`)
  return html.slice(start, html.indexOf('</article>', start))
}

describe('interviewMap', () => {
  it('has one button and one panel for each run', () => {
    for (const { skill } of MAP_RUNS) {
      assert.match(html, new RegExp(`<button[^>]* data-run="${skill}"[^>]*>${skill}</button>`))
      assert.ok(panel(skill))
    }
    assert.equal(html.match(/<button/g).length, MAP_RUNS.length)
  })

  it('gives the counts of the record, in the order found, skipped, asked', () => {
    for (const run of MAP_RUNS) {
      const { found, skipped, asked } = record(run.record)
      const counts = [...panel(run.skill).matchAll(/<b class="imap-n">(\d+)<\/b>/g)].map(m => +m[1])
      assert.deepEqual(counts, [found.length, skipped.length, asked.length], run.skill)
    }
  })

  it('adds the counts of the runs', () => {
    assert.deepEqual(
      ['found', 'skipped', 'asked'].map(part => mapTotal(record, part)),
      [62, 29, 23],
    )
  })

  it('takes each example from the record, and gives the source of an answer that it found', () => {
    const adr = record('adr')
    assert.ok(panel('adr').includes(inline(adr.found[0].question)))
    assert.ok(panel('adr').includes(inline(adr.found[0].source)))
    assert.ok(panel('adr').includes(inline(adr.skipped[0].why)))
    assert.ok(panel('adr').includes(inline(adr.asked[0].answer)))
  })

  it('puts each skill in its phase of the skills map', () => {
    for (const group of html.matchAll(/<li><span>([^<]+)<\/span><div>([\s\S]*?)<\/div><\/li>/g)) {
      const phase = PHASES.find(([, title]) => title === group[1])
      for (const [, skill] of group[2].matchAll(/data-run="([^"]+)"/g))
        assert.ok(phase[3].includes(skill), `${skill} is not in ${group[1]}`)
    }
  })

  it('says why the run with no person asked nothing', () => {
    assert.equal(record('review-guide-starter').asked.length, 0)
    assert.match(panel('review-guide'), /No person was at the console/)
  })

  it('links the full record of each run, and the guide page has it', () => {
    for (const { skill, record: name, anchor = 'interview' } of MAP_RUNS) {
      assert.ok(panel(skill).includes(`href="guide/${skill}.html#${anchor}"`), skill)
      const page = readFileSync(join(root, `site/guide/${skill}.html`), 'utf8')
      assert.ok(page.includes(`id="${anchor}"`), `${skill}: no #${anchor}`)
      const source = readFileSync(join(root, `site/_src/pages/guide/${skill}.html`), 'utf8')
      assert.ok(source.includes(`<!--@interview ${name} `), `${skill}: a different record`)
    }
  })
})
