import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  highlight,
  renderFold,
  renderPill,
  renderShot,
  readRun,
  renderSummary,
  resolveTest,
  type RunFile,
} from '../../src/tests/render'

const FILE = `import { FormHarness } from '@ember-formwright/test-support'
import { HoldFormHarness } from '../harnesses/hold-form'

test('QA-1: place a hold', async function () {
  const form = new HoldFormHarness()
  await form.read('errors').should.eql([])
})
`

let root: string
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sk-render-'))
  mkdirSync(join(root, 'tests/acceptance'), { recursive: true })
  mkdirSync(join(root, 'tests/harnesses'), { recursive: true })
  writeFileSync(join(root, 'tests/acceptance/holds-test.gts'), FILE)
  writeFileSync(
    join(root, 'tests/harnesses/hold-form.ts'),
    "export class HoldFormHarness extends FormHarness {\n  static formName = 'place-hold'\n}\n",
  )
  writeFileSync(
    join(root, 'package.json'),
    '{"devDependencies":{"@ember-formwright/test-support":"1"}}',
  )
})

const RUN: RunFile = {
  ranAt: '2026-12-08T10:00:00.000Z',
  commit: 'a1b2c3d',
  tests: {
    'tests/acceptance/holds-test.gts#QA-1: place a hold': {
      status: 'fail',
      ms: 900,
      message: 'expected [ <b>x</b> ] to deeply equal []',
      gif: 'shots/QA-1.gif',
    },
  },
}

describe('highlight', () => {
  it('gives a Shiki block with CSS variables and marks each should line', () => {
    const html = highlight("await a.read('x').should.equal(1)\nawait a.click()", 'a-test.gts')
    expect(html).toContain('class="shiki skillsaw"')
    expect(html).toContain('var(--shiki-token-keyword)')
    expect(html.match(/class="line sk-should"/g)).toHaveLength(1)
  })
})

describe('resolveTest', () => {
  it('reads a written test, its line, its harnesses and its run', () => {
    const v = resolveTest(
      root,
      'QA-1',
      'tests/acceptance/holds-test.gts#QA-1: place a hold',
      undefined,
      RUN,
    )
    expect(v).toMatchObject({
      status: 'fail',
      path: 'tests/acceptance/holds-test.gts',
      line: 4,
      ms: 900,
      gif: 'shots/QA-1.gif',
    })
    expect(v.harnesses).toEqual([
      { name: 'HoldFormHarness', kind: 'custom', from: 'tests/harnesses/hold-form.ts' },
    ])
  })

  it('gives not run with no run, suggested with suggested code, manual, and missing', () => {
    const ref = 'tests/acceptance/holds-test.gts#QA-1: place a hold'
    expect(resolveTest(root, 'QA-1', ref, undefined, undefined).status).toBe('notrun')
    const s = resolveTest(
      root,
      'QA-2',
      'tests/acceptance/notice-test.gts#QA-2: notice',
      "test('QA-2: notice', () => new NoticeHarness())",
      RUN,
    )
    expect(s).toMatchObject({ status: 'suggested', path: 'tests/acceptance/notice-test.gts' })
    expect(s.harnesses).toEqual([{ name: 'NoticeHarness', kind: 'suggested', from: '' }])
    expect(resolveTest(root, 'QA-3', 'manual', undefined, RUN).status).toBe('manual')
    expect(
      resolveTest(root, 'QA-4', 'tests/acceptance/holds-test.gts#QA-4: none', undefined, RUN)
        .status,
    ).toBe('missing')
  })
})

describe('the blocks', () => {
  const view = () =>
    resolveTest(root, 'QA-1', 'tests/acceptance/holds-test.gts#QA-1: place a hold', undefined, RUN)

  it('renders a pill with the status', () => {
    expect(renderPill(view())).toBe(
      '<span class="sk-run" data-status="fail"><span class="tag">Failed</span></span>',
    )
  })

  it('renders a fold with the file, the chips, the code and the escaped failure', () => {
    const html = renderFold(view())
    expect(html).toMatch(/^<details class="more sk-tested"><summary>Show the test<\/summary>/)
    expect(html).toContain('<code>tests/acceptance/holds-test.gts:4</code>')
    expect(html).toContain(
      '<span class="hchip custom" title="tests/harnesses/hold-form.ts">HoldFormHarness <small>custom</small></span>',
    )
    expect(html).toContain(
      '<p class="sk-fail">expected [ &lt;b&gt;x&lt;/b&gt; ] to deeply equal []</p>',
    )
    expect(html).toContain('0.9 s')
  })

  it('renders the GIF of the run, or nothing', () => {
    expect(renderShot(view())).toBe(
      '<figure class="qa-shot"><img class="shot" src="shots/QA-1.gif" alt="Recording of QA-1 from the test run" loading="lazy"><figcaption>From the run</figcaption></figure>',
    )
    const notrun = resolveTest(
      root,
      'QA-1',
      'tests/acceptance/holds-test.gts#QA-1: place a hold',
      undefined,
      undefined,
    )
    expect(renderShot(notrun)).toBe('')
  })

  it('renders a summary with the counts, the run and the harness table', () => {
    const views = [
      view(),
      resolveTest(root, 'QA-2', 'tests/acceptance/n-test.gts#QA-2: n', 'new NoticeHarness()', RUN),
      resolveTest(root, 'QA-3', 'manual', undefined, RUN),
    ]
    const html = renderSummary(views, RUN, 'checks', 4, root)
    expect(html).toContain(
      '<p>1 of the 4 checks has a test, 1 has a suggested test, and 1 stays manual. The last run had 0 passed and 1 failed.</p>',
    )
    expect(html).toContain('Run on 2026-12-08 at <code>a1b2c3d</code>')
    expect(html).toContain('<td><code>HoldFormHarness</code></td>')
    expect(html).toContain('<summary>Show the harnesses and the run</summary>')
    expect(html).toContain('<h3>The custom harnesses</h3>')
    expect(html).toContain('<code>tests/harnesses/hold-form.ts:1</code>')
  })

  it('tells the target of the run in the summary', () => {
    const html = renderSummary([view()], { ...RUN, target: 'staging' }, 'checks', 1, root)
    expect(html).toContain('Run on 2026-12-08 on the target staging at <code>a1b2c3d</code>')
  })

  it('reads the target of run.json only when it is one of the four names', () => {
    const run = (target: unknown) => {
      writeFileSync(join(root, 'run.json'), JSON.stringify({ ...RUN, target }))
      return readRun(root)!.target
    }
    expect(run('production')).toBe('production')
    expect(run('<b>x</b>')).toBeUndefined()
    expect(run(undefined)).toBeUndefined()
  })
})
