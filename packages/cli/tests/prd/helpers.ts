import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { SCRIPT_BLOCK } from '../../src/core/comment-block'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import type { IO } from '../../src/core/command'
import { buildPage, EMPTY_SCRIPT, syncVendor, type PageKind } from '../../src/prd/build'

/** A temp repo with one source file of three lines, for the cited paths. */
export function makeRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-'))
  mkdirSync(join(root, 'src'))
  writeFileSync(join(root, 'src/app.py'), 'one\ntwo\nthree\n')
  return root
}

export function io(cwd: string): IO & { lines: string[]; errors: string[] } {
  const lines: string[] = []
  const errors: string[] = []
  return { cwd, lines, errors, out: l => lines.push(l), err: l => errors.push(l) }
}

/**
 * The page with an answer in each placeholder and its paths in the temp repo.
 * A file `filled` next to the page is the target of each image and mock-up link, and the
 * Mermaid asset is in `_assets` next to the page folder.
 */
export function fill(path: string, root: string, kind: PageKind = 'prd'): string {
  const text = SCRIPT_BLOCK.replace(readFileSync(path, 'utf8'), EMPTY_SCRIPT)
    .replaceAll('src/example.ts:1', 'src/app.py:2')
    .replace(/\{\{[^}]*\}\}/g, 'filled')
  writeFileSync(join(dirname(path), 'filled'), 'x')
  syncVendor(path)
  return buildPage(text, root, kind)
}

/** `buildPage` after a change to the page text that the runtime blocks must not see. */
export function rebuild(
  text: string,
  change: (authored: string) => string,
  root: string,
  kind: PageKind = 'prd',
): string {
  return buildPage(change(SCRIPT_BLOCK.replace(text, EMPTY_SCRIPT)), root, kind)
}

export const has = (errors: string[], ...parts: string[]): boolean =>
  errors.some(e => parts.every(p => e.includes(p)))
