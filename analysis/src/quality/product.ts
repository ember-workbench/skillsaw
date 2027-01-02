// The `quality.product` section of `.skillsaw/config.json`: the folders with product code whose
// path has the name of a test folder, such as `src/tests`.
import { existsSync } from 'node:fs'
import { join, posix } from 'node:path'
import { UsageError } from '../core/command'
import { isTest } from './spec'

/** True for a test file of the repo. */
export type TestCheck = (path: string) => boolean

const WHERE = '.skillsaw/config.json: quality.product'

function folderOf(root: string, raw: unknown): string {
  const folder = typeof raw === 'string' ? posix.normalize(raw).replace(/\/+$/, '') : ''
  if (!folder || folder === '.' || folder.startsWith('..') || posix.isAbsolute(folder))
    throw new UsageError(`${WHERE} must be a list of folders in this repo`)
  // A folder that moved must not make its code a test again with no message.
  if (!existsSync(join(root, folder)))
    throw new UsageError(`${WHERE}: ${folder} is not a folder of this repo`)
  return folder
}

/**
 * The check of a path against the usual names of tests. In a folder of `quality.product`, only the
 * path below that folder counts: `src/tests/run.ts` is product code, and `src/tests/run.test.ts` is
 * a test. `quality` is the `quality` section of the config.
 *
 * @throws UsageError for a value that is not a list of folders in the repo.
 */
export function testCheck(root: string, quality: unknown): TestCheck {
  const { product = [] } = (quality ?? {}) as { product?: unknown }
  if (!Array.isArray(product))
    throw new UsageError(`${WHERE} must be a list of folders in this repo`)
  const folders = product.map(raw => folderOf(root, raw))
  return path => {
    const folder = folders.find(f => path.startsWith(`${f}/`))
    return isTest(folder === undefined ? path : posix.relative(folder, path))
  }
}
