// The `quality.gate` section of `.skillsaw/config.json`: the minimum health of each package.
import { UsageError } from '../core/command'

export interface GateConfig {
  /** The minimum health of a package that `packages` does not name. */
  min: number
  /** The gate passes a score that is below the minimum by this number of points or less. */
  margin: number
  /** The minimum of one package, by its folder. */
  packages: Map<string, number>
  /** The folders and the files that are not in the score, for example generated code. */
  ignore: string[]
}

const WHERE = '.skillsaw/config.json: quality.gate.'
const KEYS = ['min', 'margin', 'packages', 'ignore']

function points(value: unknown, name: string): number {
  if (typeof value !== 'number' || !(value >= 0 && value <= 100))
    throw new UsageError(`${WHERE}${name} must be a number from 0 to 100`)
  return value
}

/** A path of the config with no `./` at the start and no `/` at the end. */
const clean = (path: string) => path.replace(/^\.\//, '').replace(/\/+$/, '')

function minimums(raw: unknown): Map<string, number> {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw))
    throw new UsageError(`${WHERE}packages must be an object: a folder and its minimum health`)
  return new Map(
    Object.entries(raw).map(([path, value]) => [clean(path), points(value, `packages.${path}`)]),
  )
}

function paths(raw: unknown): string[] {
  if (!Array.isArray(raw) || raw.some(p => typeof p !== 'string'))
    throw new UsageError(`${WHERE}ignore must be a list of paths`)
  return raw.map(clean)
}

/**
 * Reads `quality.gate`. `quality` is the `quality` section of the config.
 *
 * @throws UsageError for a key or a value that is not correct: a gate must not guess.
 */
export function gateConfig(quality: unknown): GateConfig {
  const raw = ((quality ?? {}) as { gate?: Record<string, unknown> }).gate ?? {}
  for (const key of Object.keys(raw))
    if (!KEYS.includes(key))
      throw new UsageError(`${WHERE}${key} is not a key. Use: ${KEYS.join(', ')}`)
  return {
    min: points(raw.min ?? 95, 'min'),
    margin: points(raw.margin ?? 0, 'margin'),
    packages: minimums(raw.packages ?? {}),
    ignore: paths(raw.ignore ?? []),
  }
}
