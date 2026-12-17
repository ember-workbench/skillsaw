import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { buildBug, newBug } from '../../src/bug/bug'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'

/** The folder and the file of the bug page that `bugPage` makes. */
export const DIR = 'docs/bugs/2026-12-01-holds-vanish'
export const PAGE = `${DIR}/index.html`

/** The text of the four sections that a report must fill. Each one passes the prose check. */
export const FILL = {
  summary: 'The holds of a reader go away when another reader returns the book.',
  happened: 'The hold list of the reader was empty after the return.',
  expected: 'The hold list keeps each hold until the reader gets the book.',
  step: 'Put a hold on a book.',
}

export function makeRepo(): string {
  return mkdtempSync(join(tmpdir(), 'skillsaw-bug-'))
}

/** Runs the CLI in the repo. Returns the exit code and the lines of stdout and stderr. */
export async function run(root: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd: root, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(argv, io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

/** The text of a new bug page with each placeholder filled, before the build. */
export function filled(text: string): string {
  return text
    .replace(/\{\{One paragraph[^}]*\}\}/, FILL.summary)
    .replace(/\{\{What happened[^}]*\}\}/, FILL.happened)
    .replace(/\{\{What the reporter expected[^}]*\}\}/, FILL.expected)
    .replace(/\{\{The first step[^}]*\}\}/, FILL.step)
}

/** A built bug page with each placeholder filled. Returns the root. */
export function bugPage(root = makeRepo()): string {
  const path = newBug(root, {
    slug: 'holds-vanish',
    title: 'Holds vanish after a return',
    owner: 'Ann',
    date: '2026-12-01',
  })
  writeFileSync(path, buildBug(filled(readFileSync(path, 'utf8')), root))
  return root
}

export const read = (root: string, path = PAGE) => readFileSync(join(root, path), 'utf8')
