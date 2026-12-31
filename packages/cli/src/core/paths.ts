import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/** The package folder: the first folder above this file that has `assets/runtime`. */
function packageDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 5; i++) {
    if (existsSync(join(dir, 'assets', 'runtime'))) return dir
    dir = dirname(dir)
  }
  throw new Error('skillsaw: the assets folder is missing from the package')
}

/** The folder of the static assets that ship in the package (`runtime/`, and one folder for each kind). */
export function assetDir(...parts: string[]): string {
  return join(packageDir(), 'assets', ...parts)
}

/**
 * The folder that holds `skills/`, `rules/`, `procedures/`, `agents/`, `hooks/` and
 * `review-guides/`.
 * In the published package it is `assets/payload`. In the repo it is the repo root.
 */
export function payloadDir(): string {
  const shipped = assetDir('payload')
  return existsSync(shipped) ? shipped : join(packageDir(), '..', '..')
}
