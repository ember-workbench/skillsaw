// The texts of a measurement: the meaning of each metric ID and the fix of each broken limit. The
// report page and the agents read them from the measurement, so they need no copy of the spec.
import type { Broken, Legend } from './measure-types'
import { metricText, type Spec } from './spec'

const TEMPLATE_FIX =
  'Move a part of the template into a new component, or move a condition into a getter of the class.'

/** How to fix a broken limit. */
export const fixOf = (spec: Spec, v: Broken): string =>
  v.template
    ? TEMPLATE_FIX
    : (spec.metrics.find(x => x.id === v.id)?.fix ?? 'Make the code simpler.')

/** The meaning of each metric, and the names and the notes of the languages of a measurement. */
export function legendOf(spec: Spec, langs: string[]): Legend {
  const values = { ...spec.defaults, healthy: spec.healthy }
  return {
    healthy: spec.healthy,
    metrics: spec.metrics.map(({ id, name, threshold, measuredBy, description, fix }) => ({
      id,
      name,
      threshold: metricText(threshold, values),
      measuredBy,
      description,
      ...(fix ? { fix } : {}),
    })),
    languages: Object.fromEntries(
      langs.map(id => {
        const { name, linterNote, couplingNote } = spec.languages[id]!
        return [
          id,
          {
            name,
            ...(linterNote ? { linterNote } : {}),
            ...(couplingNote ? { couplingNote } : {}),
          },
        ]
      }),
    ),
  }
}
