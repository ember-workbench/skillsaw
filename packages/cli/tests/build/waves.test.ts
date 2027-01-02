import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { planWaves, type BuildItem } from '../../src/build/waves'
import { readRepo } from '../../src/tree/tree'

const item = (id: string, depends: string[] = [], built = false): BuildItem => ({
  key: `prd/x#${id}`,
  id,
  title: `Title of ${id}`,
  issue: '',
  depends: depends.map(d => `prd/x#${d}`),
  built,
})
const ids = (items: BuildItem[], limit: number) =>
  planWaves(items, limit).waves.map(w => w.map(t => t.id).join(' '))

describe('planWaves', () => {
  it('puts each ticket whose blockers are built in one wave, up to the limit', () => {
    const items = [
      item('WI-1'),
      item('WI-2', ['WI-1']),
      item('WI-3', ['WI-1']),
      item('WI-4', ['WI-1']),
      item('WI-5', ['WI-2', 'WI-4']),
    ]
    expect(ids(items, 8)).toEqual(['WI-1', 'WI-2 WI-3 WI-4', 'WI-5'])
    expect(ids(items, 2)).toEqual(['WI-1', 'WI-2 WI-3', 'WI-4', 'WI-5'])
    expect(ids(items, 1)).toHaveLength(5)
  })

  it('leaves out a ticket that has a pull request, and counts it as built', () => {
    expect(ids([item('WI-1', [], true), item('WI-2', ['WI-1'])], 3)).toEqual(['WI-2'])
    expect(planWaves([item('WI-1', [], true)], 3)).toEqual({ waves: [], stuck: [] })
  })

  it('names a ticket that waits for itself or for an item that is not there', () => {
    const plan = planWaves(
      [item('WI-1', ['WI-2']), item('WI-2', ['WI-1']), item('WI-3', ['WI-9'])],
      3,
    )
    expect(plan.waves).toEqual([])
    expect(plan.stuck.map(s => [s.id, s.waitsFor])).toEqual([
      ['WI-1', ['prd/x#WI-2']],
      ['WI-2', ['prd/x#WI-1']],
      ['WI-3', ['prd/x#WI-9']],
    ])
  })

  it('gives the counts of ADR-0002 for the five PRDs of this repo', () => {
    const prds = readRepo(join(import.meta.dirname, '../../../..')).pages.filter(p =>
      [
        'prd/2026-12-03-artifact-files',
        'prd/2026-12-03-live-story-mockups',
        'prd/2026-12-04-kb-bundle',
        'prd/2026-12-04-kiln-links-and-polish',
        'prd/2026-12-04-polish-ladder',
      ].includes(p.key),
    )
    const steps = (limit: number) =>
      prds.map(
        p =>
          planWaves(
            p.workItems!.map(w => item(w.id, w.depends)),
            limit,
          ).waves.length,
      )
    expect(steps(1)).toEqual([5, 14, 8, 5, 8])
    expect(steps(Infinity)).toEqual([3, 4, 4, 2, 4])
    // The table of the ADR has 5 for the last PRD. Its waves are WI-1 | 2 3 4 | 5 6 7 | 8, so 4.
    expect(steps(3)).toEqual([3, 6, 4, 2, 4])
  })
})
