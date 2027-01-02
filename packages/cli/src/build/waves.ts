// The waves of a build (ADR-0002): a wave is each ticket whose blockers are built, up to the
// limit, and all tickets of a wave build at the same time. No file access, as in tree/steps.ts.

/** One work item of a PRD, as the build reads it. */
export interface BuildItem {
  /** The PRD key and the id, such as `prd/2026-12-04-export#WI-2`. */
  key: string
  id: string
  title: string
  /** The `data-issue` of the card, or ''. */
  issue: string
  /** The keys of the items that it waits for. */
  depends: string[]
  /** True: the item has a pull request, open or merged. */
  built: boolean
}

export type Ticket = Pick<BuildItem, 'key' | 'id' | 'title' | 'issue'>
/** A ticket that no wave can take, with the blockers that never get built. */
export type Stuck = Ticket & { waitsFor: string[] }

export interface WavePlan {
  /** The waves, in order. The first one can start now. */
  waves: Ticket[][]
  stuck: Stuck[]
}

const ticket = ({ key, id, title, issue }: BuildItem): Ticket => ({ key, id, title, issue })

/**
 * The waves of the items that are not built, in the order of the PRD. A wave takes the first ready
 * items, up to `limit`. An item that waits for an item that is not there, or for itself through
 * other items, is stuck.
 */
export function planWaves(items: BuildItem[], limit: number): WavePlan {
  const built = new Set(items.filter(i => i.built).map(i => i.key))
  let open = items.filter(i => !i.built)
  const waves: Ticket[][] = []
  const missing = (i: BuildItem) => i.depends.filter(d => !built.has(d))
  for (;;) {
    const wave = open.filter(i => !missing(i).length).slice(0, limit)
    if (!wave.length) break
    waves.push(wave.map(ticket))
    for (const i of wave) built.add(i.key)
    open = open.filter(i => !built.has(i.key))
  }
  return { waves, stuck: open.map(i => ({ ...ticket(i), waitsFor: missing(i) })) }
}
