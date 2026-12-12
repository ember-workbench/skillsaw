import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { parse } from '../../src/core/html'
import { factsOf } from '../../src/tree/facts'
import { newPrd } from '../../src/prd/new'
import { LEAD, makeRepo, notePage, run } from './helpers'

const PRD = 'docs/prd/2026-11-30-hold-queue'
const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8')
const crumbText = (text: string) =>
  parse(/<!-- skillsaw:crumbs -->([\s\S]*?)<!-- \/skillsaw:crumbs -->/.exec(text)?.[1] ?? '')
    .findAll('li')
    .map(li => li.text().trim())
const pane = (root: string, key: string) =>
  parse(read(root, 'docs/index.html')).byId(`p-${key.replace(/[^A-Za-z0-9-]+/g, '-')}`)!

describe('a note in the knowledge base', () => {
  it('is a root in the group of tree.json when it cites no page', async () => {
    const root = makeRepo()
    notePage(root, { title: 'Shelf rules' })
    const key = 'note/2026-12-01-shelf-rules'
    const tree = JSON.parse(read(root, 'docs/tree.json'))
    tree.groups = [{ id: 'ops', title: 'Operations' }]
    tree.place = { [key]: { group: 'ops' } }
    writeFileSync(join(root, 'docs/tree.json'), JSON.stringify(tree, null, 2))
    expect(await run(root, 'tree', 'build')).toMatchObject({
      code: 0,
      out: 'docs/index.html: 1 page in 1 group',
    })
    expect(await run(root, 'tree', 'show')).toMatchObject({
      out: `Operations\n  ${key}  draft  Shelf rules`,
    })
    expect(await run(root, 'tree', 'check', '--strict')).toMatchObject({ code: 0 })
    expect(crumbText(read(root, 'docs/notes/2026-12-01-shelf-rules/index.html'))).toEqual([
      'Knowledge base',
      'Operations',
      'Shelf rules',
    ])
    const rows = pane(root, key).findAll('div', 'kb-row')
    const notes = rows.find(r => r.attrs['data-kind'] === 'note')!
    expect(notes.findAll('h3')[0]!.text()).toBe('Notes')
    expect(notes.findAll('li')[0]!.text()).toContain('Shelf rules')
  })

  it('goes under the PRD that its related cell links, and a pane with no note has no row of notes', async () => {
    const root = makeRepo()
    newPrd(root, { slug: 'hold-queue', title: 'Hold queue', owner: 'Ann', date: '2026-11-30' })
    const kinds = (key: string) =>
      pane(root, key)
        .findAll('div', 'kb-row')
        .map(r => r.attrs['data-kind'])
    expect(kinds('prd/2026-11-30-hold-queue')).toEqual(['one-pager', 'prd', 'adr', 'walkthrough'])
    notePage(root, { related: PRD })
    expect(kinds('prd/2026-11-30-hold-queue')).toEqual([
      'one-pager',
      'prd',
      'adr',
      'walkthrough',
      'note',
    ])
    const key = 'note/2026-12-01-hold-queue-notes'
    expect(await run(root, 'tree', 'show')).toMatchObject({
      out: [
        'Not placed',
        '  prd/2026-11-30-hold-queue  draft  Hold queue',
        `    ${key}  draft  Hold queue notes`,
      ].join('\n'),
    })
    expect(crumbText(read(root, 'docs/notes/2026-12-01-hold-queue-notes/index.html'))).toEqual([
      'Knowledge base',
      'Not placed',
      'Hold queue',
      'Hold queue notes',
    ])
    const row = pane(root, 'prd/2026-11-30-hold-queue')
      .findAll('div', 'kb-row')
      .find(r => r.attrs['data-kind'] === 'note')!
    expect(row.text()).toContain('Hold queue notes')
    expect(row.text()).toContain('1 section · changed 2026-12-01.')
    // The side tree lists the note under its project, with its label.
    const nav = JSON.parse(
      /<script type="application\/json" class="sk-nav">([\s\S]*?)<\/script>/.exec(
        read(root, 'docs/index.html'),
      )![1]!,
    )
    expect(nav.groups[0].projects[0].docs.map((d: { key: string; label: string }) => d)).toEqual(
      expect.arrayContaining([expect.objectContaining({ key, label: 'Note' })]),
    )
  })

  it('shows a superseded note as old, with the page that replaced it', async () => {
    const root = makeRepo()
    newPrd(root, { slug: 'hold-queue', title: 'Hold queue', owner: 'Ann', date: '2026-11-30' })
    const old = notePage(root, { related: PRD })
    notePage(root, { title: 'Hold queue notes two', related: PRD })
    writeFileSync(
      old,
      read(root, 'docs/notes/2026-12-01-hold-queue-notes/index.html').replace(
        'data-status="draft"><span class="tag">Draft</span>',
        'data-status="superseded"><span class="tag">Superseded</span> by <a href="../2026-12-01-hold-queue-notes-two/index.html">the second notes</a>',
      ),
    )
    expect((await run(root, 'note', 'build', 'docs/notes/2026-12-01-hold-queue-notes')).code).toBe(
      0,
    )
    expect((await run(root, 'note', 'check', 'docs/notes/2026-12-01-hold-queue-notes')).code).toBe(
      0,
    )
    const items = pane(root, 'prd/2026-11-30-hold-queue')
      .findAll('div', 'kb-row')
      .find(r => r.attrs['data-kind'] === 'note')!
      .findAll('li')
    const replaced = items.find(li => 'data-old' in li.attrs)!
    expect(replaced.text()).toContain('Hold queue notes')
    expect(replaced.text()).toContain('Replaced by Hold queue notes two.')
    expect(items.filter(li => 'data-old' in li.attrs)).toHaveLength(1)
  })

  it('counts the content sections of a note as its facts', () => {
    const doc = parse(
      '<main class="sheet"><section id="a"><h2>A</h2></section><section id="b"><h2>B</h2></section>' +
        '<section id="changelog"><h2>Changelog</h2></section></main>',
    )
    expect(factsOf('note', doc)).toBe('2 sections')
    expect(factsOf('note', parse('<main class="sheet"></main>'))).toBe('')
  })
})

describe('the note index', () => {
  it('lists each note: title, status, summary, author and last change', async () => {
    const root = makeRepo()
    notePage(root)
    notePage(root, { title: 'Shelf rules', date: '2026-12-03' })
    const index = read(root, 'docs/notes/index.html')
    const records = JSON.parse(
      /<script type="application\/json" id="records">([\s\S]*?)<\/script>/.exec(index)![1]!,
    )
    expect(records).toEqual([
      {
        id: '2026-12-03-shelf-rules',
        href: '2026-12-03-shelf-rules/index.html',
        title: 'Shelf rules',
        status: 'Draft',
        state: 'draft',
        summary: LEAD,
        author: 'Ann',
        updated: '2026-12-03',
        change: 'Made the first draft.',
      },
      expect.objectContaining({ id: '2026-12-01-hold-queue-notes', title: 'Hold queue notes' }),
    ])
    expect(await run(root, 'index', 'all')).toMatchObject({ code: 0 })
    expect((await run(root, 'index', 'all')).out).toContain('docs/notes/index.html: 2 records')
    expect(await run(root, 'tree', 'stale')).toMatchObject({ code: 0 })
    expect((await run(root, 'tree', 'stale')).out).toContain('note/index')
  })
})
