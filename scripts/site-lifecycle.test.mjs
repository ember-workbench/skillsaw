// The lifecycle map of the marketing page: the phases, the skills of each phase, the steps that
// are not skills, and the phase that is on the bench.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { kanbanView, ladderView, lifecycle } from './site-lifecycle.mjs'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const data = lifecycle(root)
const phase = id => data.find(p => p.id === id)
const entry = (id, name) => phase(id).skills.find(s => s.name === name)

describe('lifecycle', () => {
  it('has Rollout after Prove, and Measure last', () => {
    assert.deepEqual(
      data.map(p => p.title),
      ['Start', 'Plan', 'Track', 'Build', 'Review', 'Prove', 'Rollout', 'Measure'],
    )
  })

  it('puts the release one-pager in Rollout, then the release checklist, then the feature flags', () => {
    assert.deepEqual(
      phase('rollout').skills.map(s => s.name),
      ['one-pager', 'release-checklist', 'feature-flags'],
    )
    assert.ok(!phase('plan').skills.some(s => s.name === 'one-pager'))
  })

  it('reads the steps of release-checklist from its question bank', () => {
    const skill = entry('rollout', 'release-checklist')
    assert.equal(skill.manual, false)
    assert.equal(skill.page, 'release-checklist')
    assert.ok(skill.steps.length >= 5, 'the bank has the questions of the two modes')
    assert.ok(skill.steps.some(s => s.group === 'Write the checklist of an application'))
    assert.ok(skill.steps.some(s => s.group === 'Check a release'))
  })

  it('gives feature-flags no skill and no guide page, and the steps that the team does', () => {
    const step = entry('rollout', 'feature-flags')
    assert.equal(step.manual, true)
    assert.equal(step.page, null)
    assert.ok(step.steps.length > 0)
    assert.ok(step.steps.every(s => s.kind === 'manual'))
    assert.ok(!existsSync(join(root, 'skills', 'feature-flags')), 'no skill folder')
  })

  it('puts Measure on the bench, with no skill yet', () => {
    assert.equal(phase('measure').bench, true)
    assert.deepEqual(phase('measure').skills, [])
    assert.deepEqual(
      data.filter(p => p.bench).map(p => p.id),
      ['measure'],
    )
  })

  it('has a guide page for each skill of the map', () => {
    for (const p of data)
      for (const s of p.skills.filter(s => !s.manual))
        assert.ok(existsSync(join(root, 'site/_src/pages/guide', `${s.page}.html`)), s.name)
  })
})

describe('ladderView', () => {
  const html = ladderView(data)

  it('shows Measure as a phase on the bench', () => {
    assert.match(
      html,
      /<button type="button" class="lc-pick lc-bench" data-phase="measure"[^>]*><span class="lc-n">8<\/span><b>Measure<\/b><span>[^<]+<\/span><em class="lc-tag">On the bench<\/em><\/button>/,
    )
  })

  it('gives the bench one entry and one panel, so a click on Measure shows text', () => {
    const skills = /<ol data-phase="measure"[^>]*>([\s\S]*?)<\/ol>/.exec(html)[1]
    assert.match(skills, /data-skill="bench-measure"/)
    assert.match(skills, /On the bench/)
    assert.match(html, /<section data-skill="bench-measure"[^>]*>[\s\S]*?On the bench/)
  })

  it('shows feature-flags with the tag No skill, its steps, and no guide link', () => {
    const panel = /<section data-skill="feature-flags"[^>]*>([\s\S]*?)<\/section>/.exec(html)[1]
    assert.match(panel, /<em class="lc-tag">No skill<\/em>/)
    assert.match(panel, /class="lc-step lc-manual/)
    assert.doesNotMatch(panel, /href="guide\//)
    assert.match(html, /data-skill="feature-flags"><b>feature flags<\/b>/)
  })

  it('links the guide page of release-checklist', () => {
    const panel = /<section data-skill="release-checklist"[^>]*>([\s\S]*?)<\/section>/.exec(html)[1]
    assert.match(panel, /href="guide\/release-checklist\.html"/)
  })
})

describe('kanbanView', () => {
  const html = kanbanView(data)

  it('has a column for each phase, and the bench column says so', () => {
    assert.equal(html.match(/<section class="lc-col/g).length, 8)
    assert.match(html, /<section class="lc-col lc-bench"[^>]*>[\s\S]*?On the bench/)
  })

  it('gives feature-flags a card with no guide link', () => {
    const card =
      /<details class="lc-card lc-manual" data-skill="feature-flags">([\s\S]*?)<\/details>/.exec(
        html,
      )[1]
    assert.doesNotMatch(card, /class="lc-more"/)
  })
})
