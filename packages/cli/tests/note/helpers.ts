import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { updateIndex } from '../../src/core/index-page'
import { buildNote, newNote } from '../../src/note/note'

/** The text of the lead and of the summary of a filled note. Both pass the prose check. */
export const LEAD = 'The hold queue keeps the order of the holds on each book.'
export const SUMMARY = 'When a reader returns a book, the next reader in the queue gets it.'

export function makeRepo(): string {
  return mkdtempSync(join(tmpdir(), 'skillsaw-note-'))
}

/** Runs the CLI in the repo. Returns the exit code and the lines of stdout and stderr. */
export async function run(root: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd: root, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(argv, io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

/** The text of a new note with each placeholder filled, before the build. */
export function filled(text: string): string {
  return text
    .replace(/\{\{One or two sentences[^}]*\}\}/, LEAD)
    .replace(/\{\{The facts[^}]*\}\}/, SUMMARY)
}

/** Fills the placeholders of the note at `path`, then builds it. */
export function fillNote(path: string, root: string): string {
  const text = buildNote(filled(readFileSync(path, 'utf8')), root)
  writeFileSync(path, text)
  return text
}

/** A built note with no problem, in the note index and the knowledge base. Returns its path. */
export function notePage(root: string, opts: Partial<Parameters<typeof newNote>[1]> = {}): string {
  const path = newNote(root, {
    title: 'Hold queue notes',
    owner: 'Ann',
    date: '2026-12-01',
    ...opts,
  })
  fillNote(path, root)
  updateIndex(root, 'note')
  return path
}
