import { type Graph } from './parse'
import type { Measurement, Pair } from './measure-types'
import { stats, type Stats } from './measure-stats'

/** The changed modules, the modules that they import and the modules that import them, on both sides. */
export function couplingOf(
  head: Graph,
  base: Graph | undefined,
  changed: Set<string>,
): NonNullable<Measurement['coupling']> {
  const key = (from: string, to: string) => `${from}\0${to}`
  const edgesOf = (graph: Graph | undefined) =>
    new Set(
      Object.entries(graph?.deps ?? {}).flatMap(([from, deps]) =>
        deps
          .filter(to => to !== from && (changed.has(from) || changed.has(to)))
          .map(to => key(from, to)),
      ),
    )
  const now = edgesOf(head)
  const was = edgesOf(base)
  const edges = [...new Set([...now, ...was])].sort().map(k => {
    const [from, to] = k.split('\0') as [string, string]
    return {
      from,
      to,
      state: now.has(k)
        ? was.has(k) || !base
          ? ('kept' as const)
          : ('added' as const)
        : ('removed' as const),
    }
  })
  const ids = new Set([
    ...[...changed].filter(id => head.deps[id] || base?.deps[id]),
    ...edges.flatMap(e => [e.from, e.to]),
  ])
  const pair = (id: string, k: keyof Stats): Pair => ({
    before: stats(base, id)?.[k] ?? null,
    after: stats(head, id)?.[k] ?? null,
  })
  return {
    nodes: [...ids].sort().map(id => ({
      id,
      changed: changed.has(id),
      ce: pair(id, 'ce'),
      ca: pair(id, 'ca'),
      instability: pair(id, 'instability'),
    })),
    edges,
  }
}
