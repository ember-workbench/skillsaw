import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'

async function run(root: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd: root, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(argv, io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

const IDEA = 'docs/ideas/2026-11-02-export'
const PRD = 'docs/prd/2026-11-03-export'
const BUG = 'docs/bugs/2026-11-05-crash'
const date = (d: string) => ['--date', d]

/** An idea with a PRD, a second idea with no PRD, and a bug report, made with the real commands. */
async function repo(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-next-'))
  const made = [
    await run(
      root,
      'idea',
      'new',
      'export',
      '--title',
      'Export',
      '--owner',
      'Ann',
      ...date('2026-11-02'),
    ),
    await run(
      root,
      'prd',
      'new',
      'export',
      '--title',
      'Export',
      '--owner',
      'Ann',
      '--idea',
      IDEA,
      ...date('2026-11-03'),
    ),
    await run(
      root,
      'idea',
      'new',
      'import',
      '--title',
      'Import',
      '--owner',
      'Bo',
      ...date('2026-11-04'),
    ),
    await run(
      root,
      'bug',
      'new',
      'crash',
      '--title',
      'The page stops',
      '--owner',
      'Bo',
      ...date('2026-11-05'),
    ),
  ]
  for (const m of made) expect(m.code, m.err).toBe(0)
  return root
}

describe('next', () => {
  it('prints the steps of a feature and the next step, from its idea page', async () => {
    const root = await repo()
    const r = await run(root, 'next', IDEA)
    expect(r.code).toBe(0)
    expect(r.out).toContain('Export (feature)')
    expect(r.out).toMatch(/done\s+Idea/)
    expect(r.out).toMatch(/current\s+PRD/)
    expect(r.out).toContain(`Next: PRD, with the prd skill, on ${PRD}`)
  })

  it('accepts each page of the feature, and gives the steps as JSON', async () => {
    const root = await repo()
    const r = await run(root, 'next', PRD, '--json')
    const json = JSON.parse(r.out)
    expect(json).toMatchObject({
      key: 'idea/2026-11-02-export',
      path: `${IDEA}/index.html`,
      process: 'feature',
      owner: 'Ann',
      next: { id: 'prd', skill: 'prd', path: `${PRD}/index.html` },
    })
    expect(json.steps.map((s: { id: string }) => s.id)).toContain('rollout')
  })

  it('gives the steps of a bug from its bug page', async () => {
    const root = await repo()
    const r = await run(root, 'next', BUG)
    expect(r.out).toContain('The page stops (bug)')
    expect(r.out).toContain('Next: Repro, with the repro skill')
  })

  it('with no page, lists each open feature and bug with its next step', async () => {
    const root = await repo()
    const r = await run(root, 'next', '--json')
    expect(r.code).toBe(0)
    expect(
      JSON.parse(r.out).map((w: { title: string; next: { id: string } }) => [w.title, w.next.id]),
    ).toEqual([
      ['Export', 'prd'],
      ['Import', 'idea'],
      ['The page stops', 'repro'],
    ])
    const text = await run(root, 'next')
    expect(text.out).toContain(`${IDEA}  Export  Ann  next: PRD (prd)`)
  })

  it('refuses a page that is in no feature and no bug', async () => {
    const root = await repo()
    await run(root, 'note', 'new', 'Loose note', '--owner', 'Ann')
    const r = await run(root, 'next', 'docs/notes')
    expect(r.code).toBe(2)
  })
})

describe('the step row of a page', () => {
  it('is in the page data of an idea and a bug report, and of no other page', async () => {
    const root = await repo()
    const steps = (path: string) =>
      /"steps":\[\{"id":"(\w+)"/.exec(readFileSync(join(root, path, 'index.html'), 'utf8'))?.[1]
    expect(steps(IDEA)).toBe('idea')
    expect(steps(BUG)).toBe('report')
    expect(steps(PRD)).toBeUndefined()
    expect(readFileSync(join(root, IDEA, 'index.html'), 'utf8')).toContain('"next":"prd"')
  })
})
