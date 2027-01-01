import { existsSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

/**
 * The folder of `metrics.json` and `review-guides/`. It is `assets` in this package, and
 * `assets/analysis` in the CLI, which has a build copy of this package.
 */
export function assetDir(): string {
  let dir = dirname(fileURLToPath(import.meta.url))
  for (let i = 0; i < 5; i++) {
    for (const found of [join(dir, 'assets'), join(dir, 'assets', 'analysis')])
      if (existsSync(join(found, 'metrics.json'))) return found
    dir = dirname(dir)
  }
  throw new Error('skillsaw: the assets folder is missing from the package')
}
