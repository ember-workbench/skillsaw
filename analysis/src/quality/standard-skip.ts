// The `quality.standard.skip` section of `.skillsaw/config.json`: the standard linters and the
// guide rules that the team does not use, each with the reason.
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from '../core/command'
import type { Spec, Standard } from './spec'

/** The name of a linter, of a linter in one package (`ruff@spikes/a`) or of a rule, and the reason. */
export type Skips = Map<string, string>

const WHERE = '.skillsaw/config.json: quality.standard.skip'

/** The name of a linter in the package of one folder. */
export const inPackage = (tool: string, home: string): string => `${tool}@${home}`

/** The names of a rule of a guide: in the linter, and in the other linter that has it. */
export const namesOf = (rule: string, { or }: Standard): string[] =>
  or ? [rule, `${or.prefix}${rule}`] : [rule]

function checkName(name: string, known: Set<string>, root: string): void {
  const [, tool, home] = /^(.+?)@(.+)$/.exec(name) ?? []
  // The name of a rule can also have an `@`, so the full name goes first.
  if (known.has(name)) return
  if (!known.has(tool ?? name))
    throw new UsageError(`${WHERE}: ${name} is not a standard linter or a rule of a guide`)
  // A package that moved needs its linter again.
  if (!existsSync(join(root, home!)))
    throw new UsageError(`${WHERE}: ${name}: ${home} is not a folder of this repo`)
}

/**
 * Reads `quality.standard.skip`. `quality` is the `quality` section of the config.
 *
 * @throws UsageError for a name or a folder that is not known, or for no reason.
 */
export function skipsOf(spec: Spec, root: string, quality: unknown): Skips {
  const { standard } = (quality ?? {}) as { standard?: { skip?: unknown } }
  const raw = standard?.skip ?? {}
  if (typeof raw !== 'object' || Array.isArray(raw))
    throw new UsageError(`${WHERE} must be an object: a linter or a rule, and the reason`)
  const known = new Set(
    spec.standard.flatMap(s => [s.tool, ...s.rules.flatMap(rule => namesOf(rule, s))]),
  )
  return new Map(
    Object.entries(raw).map(([name, reason]) => {
      checkName(name, known, root)
      if (typeof reason !== 'string' || !reason.trim())
        throw new UsageError(`${WHERE}.${name} must be a reason`)
      return [name, reason.trim()]
    }),
  )
}
