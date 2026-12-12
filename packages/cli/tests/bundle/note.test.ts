import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { listFiles } from '../../src/bundle/bundle'
import type { ViewerData } from '../../src/bundle/data'
import { newNote } from '../../src/note/note'
import { newPrd } from '../../src/prd/new'
import { makeRepo, notePage, SUMMARY } from '../note/helpers'
import { fill } from '../prd/helpers'
import { run } from './helpers'

const NOTE = 'notes/2026-12-01-hold-queue-notes'
const OUT = '.skillsaw/publish/tree'

/** A repo with a built PRD and a built note under it. */
function noteRepo(): string {
  const root = makeRepo()
  const prd = newPrd(root, {
    slug: 'hold-queue',
    title: 'Hold queue',
    owner: 'Ann',
    date: '2026-11-30',
  })
  writeFileSync(prd, fill(prd, root))
  notePage(root, { related: 'docs/prd/2026-11-30-hold-queue' })
  return root
}

describe('publish tree: a note', () => {
  it('puts each note in the bundle with its Markdown, and the note index', async () => {
    const root = noteRepo()
    expect(await run(root, 'publish', 'tree', '--assets', 'files')).toMatchObject({ code: 0 })
    const dir = join(root, OUT)
    const files = listFiles(dir)
    for (const f of [
      `${NOTE}/index.html`,
      `${NOTE}/index.md`,
      'notes/index.html',
      'notes/index.md',
    ])
      expect(files, f).toContain(f)
    const html = readFileSync(join(dir, NOTE, 'index.html'), 'utf8')
    expect(html).not.toContain('skillsaw:crumbs')
    // A note opened alone goes to the viewer, at its page link.
    expect(html).toContain('"../../index.html"+"#note-2026-12-01-hold-queue-notes"')
    expect(html).toContain('<link rel="alternate" type="text/markdown" href="index.md"')
    const md = readFileSync(join(dir, NOTE, 'index.md'), 'utf8')
    expect(md).toContain('# Hold queue notes')
    expect(md).toContain(SUMMARY)
    // The related link opens the Markdown of the PRD.
    expect(md).toContain('(../../prd/2026-11-30-hold-queue/index.md)')

    const data = JSON.parse(readFileSync(join(dir, 'tree.json'), 'utf8')) as ViewerData
    const docs = data.groups.flatMap(g => g.projects.flatMap(p => p.docs))
    expect(docs.find(d => d.kind === 'note')).toMatchObject({
      key: 'note/2026-12-01-hold-queue-notes',
      label: 'Note',
      title: 'Hold queue notes',
      status: 'Draft',
      path: `${NOTE}/index.html`,
      md: `${NOTE}/index.md`,
      link: 'note-2026-12-01-hold-queue-notes',
      depth: 1,
      sections: [
        { id: 'summary', text: 'Summary' },
        { id: 'changelog', text: 'Changelog' },
      ],
    })
    expect(data.indexes.find(i => i.kind === 'note')).toMatchObject({
      key: 'note/index',
      title: 'Notes',
      link: 'note',
    })
    expect(readFileSync(join(dir, 'index.md'), 'utf8')).toContain(
      `  - [Hold queue notes](${NOTE}/index.md): Note · Draft · changed 2026-12-01`,
    )
  })

  it('refuses a note that is not built, and names the command that builds it', async () => {
    const root = noteRepo()
    newNote(root, { title: 'Shelf rules', owner: 'Ann', date: '2026-12-02' })
    const r = await run(root, 'publish', 'tree')
    expect(r.code).toBe(2)
    expect(r.err).toContain(
      'docs/notes/2026-12-02-shelf-rules/index.html is not built: run `skillsaw note build docs/notes/2026-12-02-shelf-rules`',
    )
  })
})
