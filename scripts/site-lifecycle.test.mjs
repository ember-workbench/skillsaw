// The lifecycle map of the marketing page: the phases, the skills of each phase, the steps that
// are not skills, and the phase that is on the bench.
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import {
  bankSteps,
  kanbanView,
  ladderView,
  lifecycle,
  PHASES,
  tabsView,
  workflows,
  workflowsView,
} from './site-lifecycle.mjs'
import { readFileSync } from 'node:fs'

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

  it('has the six steps of the rollout: one-pager, land, deploy checklist, deploy code, release checklist, feature flags', () => {
    assert.deepEqual(
      phase('rollout').skills.map(s => s.name),
      ['one-pager', 'land', 'deploy:check', 'deploy:run', 'release-checklist', 'feature-flags'],
    )
    assert.deepEqual(
      phase('rollout').skills.map(s => s.title),
      [
        'one-pager',
        'land',
        'deploy checklist',
        'deploy code',
        'release-checklist',
        'feature flags',
      ],
    )
    assert.ok(!phase('plan').skills.some(s => s.name === 'one-pager'))
  })

  it('splits the bank of deploy into the deploy checklist and the deploy of the code', () => {
    const check = entry('rollout', 'deploy:check')
    const run = entry('rollout', 'deploy:run')
    assert.equal(check.page, 'deploy')
    assert.equal(run.page, 'deploy')
    assert.ok(check.steps.length >= 3)
    assert.ok(check.steps.every(s => s.group === 'The deploy checklist'))
    assert.ok(run.steps.length >= 1)
    assert.ok(run.steps.every(s => s.group === 'The deploy of the code'))
    assert.ok(
      run.steps.some(s => s.kind === 'approve'),
      'the person approves the steps',
    )
  })

  it('puts bug-report in Track, and quick and repro in Build', () => {
    assert.equal(phase('track').skills[0].name, 'bug-report')
    assert.deepEqual(
      phase('build')
        .skills.map(s => s.name)
        .slice(0, 2),
      ['quick', 'repro'],
    )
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

describe('the bug report', () => {
  const steps = bankSteps(
    'bug-report',
    readFileSync(join(root, 'skills/bug-report/reference/interview.md'), 'utf8'),
  )

  it('asks each section in free text, then the ticket and the next step', () => {
    const free = steps.filter(s => s.kind === 'free')
    assert.ok(free.length >= 12)
    assert.ok(free.every(s => s.rule === 'always'))
    assert.ok(steps.some(s => s.kind === 'choice' && /next step/.test(s.q)))
  })

  it('shows the files of the reporter: screenshots, a recording and the logs', () => {
    const files = steps.flatMap(s => s.files)
    assert.ok(files.some(f => /\.png$/.test(f)))
    assert.ok(files.some(f => /\.(webm|mp4|mov)$/.test(f)))
    assert.ok(files.some(f => /\.(log|har)$/.test(f)))
  })
})

describe('workflows', () => {
  const flows = workflows(root)
  const flow = id => flows.find(f => f.id === id)
  const stops = id => flow(id).phases.flatMap(p => p.skills)
  const names = id => stops(id).map(s => s.name)
  const phases = id => flow(id).phases.map(p => p.id)

  it('has a new feature, a quick win and a bug report, in that order, each with its rung', () => {
    assert.deepEqual(
      flows.map(f => [f.id, f.rung]),
      [
        ['feature', 'Feature'],
        ['quick-win', 'Win'],
        ['bug', 'Fix'],
      ],
    )
  })

  it('builds each ticket of a feature with implement and the skill of its layer, small parts first', () => {
    const n = names('feature')
    assert.deepEqual(n.slice(n.indexOf('tickets'), n.indexOf('tickets') + 6), [
      'tickets',
      'implement',
      'build-component',
      'build-backend',
      'build-integration',
      'pr',
    ])
    const build = flow('feature').phases.find(p => p.id === 'build')
    assert.deepEqual(
      build.skills.map(s => s.name),
      ['implement', 'build-component', 'build-backend', 'build-integration'],
    )
    assert.match(build.skills[0].lead, /full gate/)
  })

  it('polishes after pr: the full stack of a feature, and one round for a win or a fix', () => {
    const review = id =>
      flow(id)
        .phases.find(p => p.id === 'review')
        .skills.map(s => s.name)
    assert.deepEqual(review('feature'), ['pr', 'polish-stack', 'remediate-comments'])
    assert.deepEqual(review('quick-win'), ['pr', 'polish-once'])
    assert.deepEqual(review('bug'), ['pr', 'polish-once'])
  })

  it('puts quick, repro and implement in the Build phase of the skills map', () => {
    const build = PHASES.find(([id]) => id === 'build')
    assert.deepEqual(build[3].slice(0, 3), ['quick', 'repro', 'implement'])
  })

  it('puts test-audit in the Prove phase of the skills map, after e2e-tests', () => {
    const prove = PHASES.find(([id]) => id === 'prove')
    assert.deepEqual(prove[3].slice(-2), ['e2e-tests', 'test-audit'])
    assert.equal(entry('prove', 'test-audit').page, 'test-audit')
  })

  it('puts remediate-comments in the Review phase of the skills map, after pr', () => {
    const review = PHASES.find(([id]) => id === 'review')
    assert.deepEqual(review[3].slice(-3), ['pr', 'remediate-comments', 'lessons'])
    assert.equal(entry('review', 'lessons').page, 'lessons')
    const skill = entry('review', 'remediate-comments')
    assert.equal(skill.page, 'remediate-comments')
    assert.match(skill.lead, /review comment/)
    assert.ok(skill.steps.some(s => /resolve/.test(s.q)))
  })

  it('answers the review comments of a feature after pr and the polish, in the Review phase', () => {
    const n = names('feature')
    assert.ok(n.indexOf('remediate-comments') > n.indexOf('pr'))
    assert.deepEqual(n.slice(n.indexOf('polish-stack'), n.indexOf('polish-stack') + 3), [
      'polish-stack',
      'remediate-comments',
      'qa-steps',
    ])
    const review = flow('feature').phases.find(p => p.id === 'review')
    assert.deepEqual(
      review.skills.map(s => s.name),
      ['pr', 'polish-stack', 'remediate-comments'],
    )
    assert.match(review.skills.at(-1).lead, /commit/)
  })

  it('starts the bug with its start skill, then the report, the failing test and the ladder', () => {
    assert.deepEqual(names('bug').slice(0, 4), ['bug', 'bug-report', 'repro', 'quick'])
    assert.equal(names('feature')[0], 'feature')
    assert.equal(names('quick-win')[0], 'quick-win')
  })

  it('ends each workflow with the deploy checklist, the deploy and the release checklist', () => {
    for (const f of flows) {
      const rollout = names(f.id).filter(n => /^(deploy:|release-checklist)/.test(n))
      assert.deepEqual(rollout, ['deploy:check', 'deploy:run', 'release-checklist'], f.id)
    }
    assert.equal(names('feature').at(-1), 'feature-flags')
    assert.ok(!names('quick-win').includes('feature-flags'))
  })

  it('puts each stop in its phase of the map, and keeps the order and the number of the map', () => {
    assert.deepEqual(phases('feature'), [
      'start',
      'plan',
      'track',
      'build',
      'review',
      'prove',
      'rollout',
    ])
    assert.deepEqual(phases('quick-win'), ['start', 'build', 'review', 'rollout'])
    assert.deepEqual(phases('bug'), ['start', 'track', 'build', 'review', 'rollout'])
    assert.deepEqual(
      flow('bug').phases.map(p => p.n),
      [1, 3, 4, 5, 7],
    )
    for (const f of flows)
      for (const p of f.phases) {
        const map = PHASES.find(([id]) => id === p.id)
        assert.ok(
          p.skills.every(s => map[3].includes(s.name)),
          `${f.id}: each stop of ${p.id} is a skill of ${p.id}`,
        )
      }
  })

  it('gives each stop the note of its workflow, and a key that is unique on the page', () => {
    const keys = flows.flatMap(f => stops(f.id).map(s => s.key))
    assert.equal(new Set(keys).size, keys.length)
    assert.ok(flows.every(f => stops(f.id).every(s => s.lead)))
  })

  it('renders three maps, each in the form of the skills map, with one legend', () => {
    const html = workflowsView(root)
    assert.equal(
      (html.match(/<div class="lc-ladder lc-flows" data-lifecycle="ladder">/g) ?? []).length,
      3,
    )
    for (const f of flows) {
      assert.match(html, new RegExp(`<div class="lc-flow" id="workflow-${f.id}"`))
      assert.match(html, new RegExp(`aria-label="Phases of ${f.title}"`))
    }
    assert.equal(
      (html.match(/<button type="button" class="lc-pick[^"]*" data-phase=/g) ?? []).length,
      7 + 4 + 5,
    )
    // The first phase of each map is open, with its number on the skills map.
    assert.match(
      html,
      /data-phase="start" aria-pressed="true"><span class="lc-n">1<\/span><b>Start/,
    )
    assert.match(html, /<h3 id="workflow-bug-title">A bug report<\/h3>/)
    assert.match(html, /<header><h4>bug-report<a class="section-link" href="#lc-bug-bug-report"/)
    assert.match(html, /data-skill="bug\/bug-report"/)
    assert.match(html, /<span class="lc-files">[\s\S]*?\.png/)
    assert.equal((html.match(/class="lc-legend"/g) ?? []).length, 1)
  })
})

describe('the links of the ladder', () => {
  const html = ladderView(data)
  const ids = [...html.matchAll(/ id="([^"]+)"/g)].map(m => m[1])

  it('gives each skill and each step where a person is in the loop one id, used one time', () => {
    assert.equal(new Set(ids).size, ids.length)
    for (const s of data.flatMap(p => p.skills)) {
      assert.ok(ids.includes(`lc-${s.name}`), s.name)
      s.steps.forEach((_, i) =>
        assert.ok(ids.includes(`lc-${s.name}-${i + 1}`), `${s.name} ${i + 1}`),
      )
    }
  })

  it('has a "#" link to each id, with a label', () => {
    for (const id of ids)
      assert.match(
        html,
        new RegExp(`<a class="section-link" href="#${id}" aria-label="Link to [^"]+">#</a>`),
        id,
      )
  })

  it('adds no id to the kanban board, which copies its steps into a panel', () => {
    assert.doesNotMatch(kanbanView(data), / id="lc-[a-z-]+-\d+"/)
    assert.doesNotMatch(kanbanView(data), /section-link/)
  })
})

describe('the bug-report skill on the ladder', () => {
  const track = data.find(p => p.id === 'track')
  const skill = track.skills.find(s => s.name === 'bug-report')

  it('is in the Track phase, with the steps of its question bank', () => {
    assert.ok(skill, 'bug-report is not in Track')
    assert.ok(skill.steps.length >= 3)
    assert.ok(skill.steps.some(s => s.rule === 'required'))
  })
})

describe('tabsView: the type of work, above the skills map', () => {
  const html = tabsView(root)
  const tabs = [
    ...html.matchAll(
      /<button type="button" role="tab" id="work-([a-z-]+)"[^>]*aria-selected="(true|false)"[^>]*>([^<]+)</g,
    ),
  ]

  it('has one tab list with All skills first and selected, then the three workflows', () => {
    assert.match(html, /<div class="lc-work" data-tabs>/)
    assert.match(html, /<div role="tablist" aria-label="The type of work">/)
    assert.deepEqual(
      tabs.map(m => [m[1], m[2], m[3]]),
      [
        ['all', 'true', 'All skills'],
        ['feature', 'false', 'A new feature'],
        ['quick-win', 'false', 'A quick win'],
        ['bug', 'false', 'A bug report'],
      ],
    )
  })

  it('gives each tab one panel, and only the first panel shows at first', () => {
    for (const [, id] of tabs) {
      assert.match(html, new RegExp(`role="tab" id="work-${id}" aria-controls="work-${id}-panel"`))
      assert.match(
        html,
        new RegExp(`<div role="tabpanel" id="work-${id}-panel" aria-labelledby="work-${id}"`),
      )
    }
    assert.equal((html.match(/role="tabpanel"[^>]* hidden/g) ?? []).length, 3)
  })

  it('shows the full skills map in the first panel, and one map for each workflow after it', () => {
    assert.equal((html.match(/data-lifecycle="ladder"/g) ?? []).length, 4)
    const first = html.slice(
      html.indexOf('id="work-all-panel"'),
      html.indexOf('id="work-feature-panel"'),
    )
    assert.equal((first.match(/data-lifecycle="ladder"/g) ?? []).length, 1)
    assert.doesNotMatch(first, /lc-flows/)
    assert.match(html, /<em class="lc-tag">Rung: Win<\/em>/)
  })

  it('has one legend for the four maps', () => {
    assert.equal((html.match(/class="lc-legend"/g) ?? []).length, 1)
  })
})
