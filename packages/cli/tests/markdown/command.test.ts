import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { buildReview } from '../../src/design-review/build'
import { pageMarkdown } from '../../src/markdown/page'
import { measure } from '../../src/quality/measure'
import { writeReport } from '../../src/quality/report'
import { makeRepo as reviewRepo, sample, writeSample } from '../design-review/helpers'
import { fakeRun, pyRepo } from '../quality/helpers'
import { example } from './helpers'

async function run(cwd: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(['markdown', ...argv], io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

const FOLDER = 'docs/prd/2026-12-01-example'

describe('skillsaw markdown', () => {
  let root: string
  beforeAll(() => {
    root = example('prd', `${FOLDER}/index.html`).root
  })

  it('prints a PRD as Markdown, with what its script adds and the labels of its CSS', async () => {
    const r = await run(root, FOLDER)
    expect(r.code).toBe(0)
    expect(r.out.startsWith('# Notebook Export Jobs (Example)\n\nProduct requirements')).toBe(true)
    expect(r.out).toBe(
      pageMarkdown(readFileSync(join(root, FOLDER, 'index.html'), 'utf8')).trimEnd(),
    )
    // CSS: the state of a section, the chosen option, the kind of a decision, a badge with a margin.
    expect(r.out).toContain('## [As-is] Current State')
    expect(r.out).toMatch(/\| A job on the existing queue \[Chosen\] \|/)
    expect(r.out).toContain('[technical]')
    expect(r.out).toContain('### FR-1 An export runs as a job')
    // prd.js: the facts of each work item and the gantt, with no list that repeats the cards.
    expect(r.out).toContain(
      '### WI-6 Start an export and download the file\n\nIntegration. The dialog behind the flag `export_jobs`, with a scenario for each state through the harness.\n\n- **Covers:** [`FR-2`](#FR-2)\n- **Depends on:** [`WI-1`](#WI-1) [`WI-3`](#WI-3) [`WI-4`](#WI-4)\n- **Estimate:** 3 days (range 2 to 5)\n- **Team:** Frontend\n- **Issue:** No issue yet',
    )
    // The state of a work item shows only when the card has one (Kiln Tracker FR-7).
    expect(r.out).toMatch(
      /### WI-1 [^]*?- \*\*Estimate:\*\* 2 days\n- \*\*State:\*\* Done\n- \*\*Team:\*\* Frontend/,
    )
    expect(r.out.match(/- \*\*State:\*\*/g)).toHaveLength(1)
    expect(r.out).toContain(
      '**Diagram: Work item dependencies · 6 items · 15 days · bar length is days**',
    )
    expect(r.out).toContain('  WI-6 :wi6, after wi1 wi3 wi4, 3d\n')
    expect(r.out).not.toContain('- **Backend**: 4 items')
    expect(r.out).toContain('- **Kind:** Spike\n- **Time box:** 3d')
    // Much less than the HTML, which has the styles and the scripts.
    const html = readFileSync(join(root, FOLDER, 'index.html'), 'utf8')
    expect(r.out.length).toBeLessThan(html.length / 4)
  })

  it('accepts the path of the HTML file', async () => {
    const r = await run(root, `${FOLDER}/index.html`)
    expect(r.out).toBe((await run(root, FOLDER)).out)
  })

  it('gives the context of one work item: the item, what it needs, and no other part', async () => {
    const r = await run(root, FOLDER, '--item', 'WI-6')
    expect(r.code).toBe(0)
    const at = (text: string) => {
      const i = r.out.indexOf(text)
      expect(i, text).toBeGreaterThan(-1)
      return i
    }
    const order = [
      '# Notebook Export Jobs (Example)',
      '> The context of WI-6: the item, the items that it waits for, the requirements that it covers and each part of the PRD that cites them, the endpoints, the data and the diagrams of the items that it waits for, and the rollout. The last section tells what is not in this text.',
      '## Summary',
      '## Glossary',
      '## Work item\n\n### WI-6 Start an export and download the file',
      '## Depends on\n\n### WI-1 Export dialog with four states',
      '### WI-3 Endpoints to start and read an export job',
      // WI-3 covers FR-1: the diagram of where the export runs explains the worker with FR-1.
      '**Diagram: Where the export runs**',
      'writes the progress after each 10 pages',
      // The diagram of the job states explains Rendering and Ready with FR-2.
      '**Diagram: States of an export job**',
      '## User Interface and Prior Art',
      '## Requirements\n\n### FR-2 The member sees the progress and gets the file',
      // The endpoints of WI-3, which the dialog calls, and the endpoint that they replace.
      '**POST `/api/notebooks/{id}/exports/` Start an export job [Added]**',
      '**GET `/api/exports/{id}/` Read the state of a job [Added]**',
      '**GET `/api/notebooks/{id}/export/` Render in the request [Removed]**',
      'returns 410',
      '## Rollout and Migration',
      '### DEC-1 How does the member get the file?',
      '## Risks',
      '## Open Questions',
      '## Not in this text',
    ].map(at)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    const tail = r.out.slice(r.out.indexOf('## Not in this text'))
    expect(tail).toContain(
      '- **Requirements:** FR-1 An export runs as a job; NFR-1 A 200-page notebook exports in 60 seconds; NFR-2 Export files are deleted after 7 days',
    )
    expect(tail).toContain('- **Items:** WI-2, WI-5, FW-1, FW-2')
    expect(tail).toMatch(
      /- \*\*Sections:\*\* Problem and Context; Goals and Non-goals; .*Changelog/,
    )
    expect(tail).toContain('- **Decisions:** DEC-2 Where does the render run?')
    expect(tail.trimEnd().endsWith(`The full PRD: \`skillsaw markdown ${FOLDER}\`.`)).toBe(true)
    // The parts of other requirements that are not endpoints, data or diagrams, the other items.
    const body = r.out.slice(0, r.out.indexOf('## Not in this text'))
    for (const not of [
      '### FR-1 ',
      'DEC-2',
      '### WI-2 ',
      '### WI-5 ',
      '### FW-1 ',
      '## Interview record',
      '## Changelog',
      'gantt',
    ])
      expect(body, not).not.toContain(not)
    expect(r.out.length).toBeLessThan((await run(root, FOLDER)).out.length / 2)
  })

  it('names the items of the PRD when the item is not there, and needs a PRD for --item', async () => {
    const r = await run(root, FOLDER, '--item', 'WI-9')
    expect(r.code).toBe(2)
    expect(r.err).toBe(
      'error: the PRD has no item WI-9. Its items: WI-1, WI-2, WI-3, WI-4, WI-5, WI-6, FW-1, FW-2',
    )
    const adr = example('adr', 'docs/adr/0001-x/index.html').root
    const a = await run(adr, 'docs/adr/0001-x', '--item', 'WI-1')
    expect(a.err).toBe('error: the page has no work items: --item is for a PRD')
  })

  it('prints each step of a design review from the data of the page', async () => {
    const rroot = reviewRepo()
    const dir = writeSample(rroot, sample({ context: 'Readers pick up held books.' }))
    buildReview(rroot, dir)
    const r = await run(rroot, relative(rroot, dir))
    expect(r.code).toBe(0)
    expect(r.out).toContain('## Context\n\nReaders pick up held books.')
    expect(r.out).toContain('**Choices:**\n\n- Use proposed\n- Keep current\n- Needs change')
  })

  it('refuses a quality report, which gets its text from its script, and says what to use', async () => {
    const q = pyRepo()
    const path = writeReport(q, measure(q, { base: 'main', run: fakeRun(q) }), undefined, {
      owner: 'Dev',
    }).path
    const r = await run(q, relative(q, path))
    expect(r.code).toBe(2)
    expect(r.err).toContain('skillsaw quality measure --json')
  })

  it('writes an index page with no rows when its data is not a list', () => {
    const index = (data: string) =>
      `<main class="sheet"><h1>PRDs</h1><ul id="rows"></ul><script type="application/json" id="records">${data}</script></main>`
    for (const data of ['{}', 'null', '3', '[']) expect(pageMarkdown(index(data))).toBe('# PRDs\n')
    expect(pageMarkdown(index('[{"href":"a/","title":"A","status":"Draft"}]'))).toContain('[A](a/)')
  })

  it('needs one page that exists', async () => {
    expect((await run(root)).err).toBe('error: use `markdown <page> [--item <id>]`')
    expect((await run(root, 'docs/nothing')).err).toMatch(/^error: no page at docs\/nothing/)
  })
})
