import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { blank, templateFns } from '../../src/quality/embedded'
import { fnHealth } from '../../src/quality/health'
import { hints } from '../../src/quality/hints'
import { joinFindings } from '../../src/quality/report-findings'
import { lizard } from '../../src/quality/measure-stats'
import { measure } from '../../src/quality/measure'
import { loadSpec, thresholdsFor } from '../../src/quality/spec'
import type { Run } from '../../src/quality/run'
import { fakeRun, fixture, pyRepo, write } from './helpers'

const DEMO = fixture('src/demo.gts')

describe('blank', () => {
  it('removes the template text and keeps each line', () => {
    const out = blank(DEMO)
    expect(out.split('\n').length).toBe(DEMO.split('\n').length)
    expect(out).not.toMatch(/template>|\{\{/)
    expect(out).toContain('const Row = "";')
    expect(out.split('\n')[12]).toBe(DEMO.split('\n')[12])
  })
})

describe('templateFns', () => {
  it('gives one function for each template', () => {
    expect(templateFns(DEMO)).toEqual([
      { name: 'template Row', line: 3, end: 3, floc: 1, cc: 1, param: 0, nest: 0, template: true },
      // if, each, if, else if: 4 branches. The deepest stack is if > each > if.
      { name: 'template', line: 20, end: 30, floc: 11, cc: 5, param: 0, nest: 3, template: true },
    ])
  })

  it('counts inline helpers, and no comment', () => {
    const fns = templateFns(
      '<template>\n{{!-- {{#if a}} --}}\n<!-- {{#each b}} -->\n\n' +
        '<i class={{if @a "x"}}>{{~#unless (or @b (and @c @d))}}y{{/unless}}</i>\n</template>',
    )
    expect(fns[0]).toMatchObject({ floc: 3, cc: 5, nest: 1 })
  })
})

describe('the limits of a template', () => {
  it('uses tfloc for its code lines', () => {
    const t = thresholdsFor(loadSpec(), 'typescript', {})
    const fn = { name: 'template', line: 1, end: 90, floc: 90, cc: 1, param: 0, nest: 0 }
    expect(t.tfloc).toBe(150)
    expect(fnHealth(fn, t).health).toBe(10)
    expect(fnHealth({ ...fn, template: true }, t).health).toBeGreaterThan(50)
  })
})

const LIZARD_TS = `
  NLOC    CCN   token  PARAM  length   NS   location
       6      3     46      0       6     1 get shown@6-11@app/demo.gts.ts
       6      4     41      2       6     2 pick@13-18@app/demo.gts.ts
1 file analyzed.
==============================================================
NLOC    Avg.NLOC  AvgCCN  Avg.token  function_cnt    file
--------------------------------------------------------------
     17       4.3     3.0       32.3         3     app/demo.gts.ts
`

describe('lizard on a .gts file', () => {
  it('measures a blanked copy and adds the templates', () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-gts-'))
    write(root, 'app/demo.gts', DEMO)
    let copy = ''
    let cwd = ''
    const run: Run = (_cmd, args, opts) => {
      cwd = opts!.cwd!
      expect(args).toEqual(['-ENS', 'app/demo.gts.ts'])
      copy = readFileSync(join(cwd, 'app/demo.gts.ts'), 'utf8')
      return { code: 0, stdout: LIZARD_TS }
    }
    const out = lizard(run, 'lizard', root, ['app/demo.gts'])!
    expect(copy).toBe(blank(DEMO))
    expect(existsSync(cwd)).toBe(false)
    expect(out.fns['app/demo.gts']!.map(f => f.name)).toEqual([
      'get shown',
      'pick',
      'template Row',
      'template',
    ])
    expect(out.loc).toEqual({ 'app/demo.gts': 29 })
  })
})

describe('measure with a .gts file', () => {
  it('measures the file as TypeScript', () => {
    const root = pyRepo()
    write(root, 'app/demo.gts', DEMO)
    const m = measure(root, { base: 'main', run: fakeRun(root, []) })
    expect(m.noTool).toEqual([])
    expect(m.files.find(f => f.path === 'app/demo.gts')!.language).toBe('typescript')
  })
})

const BUSY =
  'export default class Busy {\n  <template>\n' +
  '{{#if @a}}a{{/if}}\n'.repeat(11) +
  '  </template>\n}\n'

describe('a template over a limit', () => {
  const root = pyRepo()
  write(root, 'app/busy.gts', BUSY)
  // lizard finds no function in the blanked copy.
  const run = fakeRun(root, [])
  const withLizard: Run = (cmd, args, opts) =>
    cmd === 'lizard' ? { code: 0, stdout: '1 file analyzed.\n' } : run(cmd, args, opts)

  it('gives a hint after an edit', async () => {
    expect(await hints(root, ['app/busy.gts'], withLizard)).toContain(
      'app/busy.gts:2 CQ-CC template: CC 12 > 10',
    )
  })

  it('gives a fix for a template in the report', () => {
    const m = measure(root, { base: 'main', run: withLizard })
    const finding = joinFindings(root, { spec: loadSpec(), m, review: [], accepted: [] }).find(
      f => f.file === 'app/busy.gts',
    )!
    expect(finding.id).toBe('CQ-CC')
    expect(finding.fix).toMatch(/component/)
  })
})
