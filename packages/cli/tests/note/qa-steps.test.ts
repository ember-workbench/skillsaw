import { cpSync, existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { assetDir } from '../../src/core/paths'
import { makeRepo, notePage, run } from './helpers'

const NOTE = 'docs/notes/2026-12-01-hold-queue-notes'
const QA = 'docs/qa-steps/2026-12-01-hold-queue-notes'
const qaAsset = (name: string) => readFileSync(assetDir('qa-steps', name), 'utf8')

/** A built note, copied into the Q/A steps folder. Returns the root. */
function qaRepo(): string {
  const root = makeRepo()
  notePage(root)
  cpSync(join(root, NOTE), join(root, QA), { recursive: true })
  return root
}

describe('note build of a Q/A steps page', () => {
  it('adds the Q/A steps CSS and JS to a page in the qa-steps folder only', async () => {
    const root = qaRepo()
    expect(await run(root, 'note', 'build', QA)).toMatchObject({ code: 0, out: `built ${QA}` })
    const qa = readFileSync(join(root, QA, 'index.html'), 'utf8')
    // The first line of each asset is a comment that names it.
    const css = qaAsset('qa-steps.css').split('\n')[0]!
    const js = qaAsset('qa-steps.js').split('\n')[0]!
    expect(qa).toContain(css)
    expect(qa).toContain(js)
    // The assets go in the runtime blocks, not in main.
    const main = qa.slice(qa.indexOf('<main'), qa.indexOf('</main>'))
    expect(main).not.toMatch(/<style|<script/)

    expect((await run(root, 'note', 'build', NOTE)).code).toBe(0)
    const note = readFileSync(join(root, NOTE, 'index.html'), 'utf8')
    expect(note).not.toContain(css)
    expect(note).not.toContain(js)
  })

  it('writes the index of the Q/A steps folder, and the check passes the built page', async () => {
    const root = qaRepo()
    expect((await run(root, 'note', 'build', QA)).code).toBe(0)
    expect(readFileSync(join(root, 'docs/qa-steps/index.html'), 'utf8')).toContain(
      '"href":"2026-12-01-hold-queue-notes/index.html"',
    )
    expect(await run(root, 'note', 'check', QA)).toEqual({ code: 0, out: `${QA}: ok`, err: '' })
    // A note build of a note page does not need the Q/A steps folder.
    const other = makeRepo()
    notePage(other)
    expect((await run(other, 'note', 'build', NOTE)).code).toBe(0)
    expect(existsSync(join(other, 'docs/qa-steps'))).toBe(false)
  })
})
