import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from './command'

export const CONFIG_PATH = '.skillsaw/config.json'

/** The config of the repo as it is, or undefined with no file. The analysis reads only its `quality` key. */
export function readConfig(root: string): Record<string, unknown> | undefined {
  const file = join(root, CONFIG_PATH)
  if (!existsSync(file)) return undefined
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      throw new Error('not an object')
    return value as Record<string, unknown>
  } catch (e) {
    throw new UsageError(`${CONFIG_PATH} is not valid JSON: ${(e as Error).message}`)
  }
}

/** The `quality` key of the config. */
export const qualityConfig = (root: string): unknown => readConfig(root)?.quality
