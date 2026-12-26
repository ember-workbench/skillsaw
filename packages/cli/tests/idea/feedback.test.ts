import { cpSync, existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { parse } from '../../src/core/html'
import {
  applyFeedback,
  feedbackErrors,
  STATES,
  unknownAnchors,
  type Comment,
  type Feedback,
} from '../../src/idea/feedback'
import { checkIdea } from '../../src/idea/idea'

const EXAMPLE = join(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../skills/idea/reference/example',
)
const DIR = 'docs/ideas/2026-03-01-bulk-tags'

async function run(argv: string[], cwd: string) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { cwd, out: l => out.push(l), err: l => err.push(l) })
  return { code, out, err }
}

/** A small idea page with no feedback: two paragraphs, a list, one mock-up. */
const PAGE = `<!doctype html>
<html lang="en">
<head><title>T</title></head>
<body>
<main class="sheet">
<header>
  <h1>T</h1>
  <p class="lead">The lead.</p>
</header>
<section id="idea">
  <h2>The Idea</h2>
  <div class="authored" data-author="human" data-ste="off"><p>Tag many books. You can undo it if you got it wrong.</p><p>It&#39;s quick &amp; safe.</p></div>
</section>
<section id="scope">
  <h2>Not Part of This Idea</h2>
  <div class="authored" data-author="human" data-ste="off"><ul><li>No bulk delete.</li><li>No new colours.</li></ul></div>
</section>
<section id="mockups">
  <h2>Rough Mock-ups</h2>
  <article class="mockup" data-mockup="tag-picker"><div class="viewer"><div class="viewer-bar"><p class="viewer-say">The picker.</p></div></div></article>
</section>
<section id="open-questions">
  <h2>Open Questions</h2>
  <div class="authored" data-author="human" data-ste="off"><p>Is there a limit?</p></div>
</section>
<section id="interview">
  <h2>Interview Record</h2>
</section>
</main>
</body>
</html>
`

const comment = (c: Partial<Comment>): Comment => ({
  id: 'FB-1',
  kind: 'document',
  reviewer: 'Dana Okafor',
  date: '2026-03-02',
  text: 'Looks good.',
  state: 'open',
  ...c,
})
const feedback = (...comments: Partial<Comment>[]): Feedback => ({
  version: 1,
  comments: comments.map((c, i) => comment({ id: `FB-${i + 1}`, ...c })),
})
const onUndo = {
  kind: 'element' as const,
  anchor: 'idea-p1',
  quote: 'You can undo it',
  text: 'For how long can I undo it?',
}

describe('the feedback file', () => {
  it('has four states', () => {
    expect(STATES).toEqual(['open', 'in-page', 'for-prd', 'declined'])
  })

  it('accepts a comment on an element and a comment on the document', () => {
    expect(feedbackErrors(feedback(onUndo, {}))).toEqual([])
  })

  it('refuses a file that is not a list of comments', () => {
    expect(feedbackErrors([])).toEqual(['feedback.json must be an object with a "comments" list'])
    expect(feedbackErrors({ comments: 'no' })).toEqual([
      'feedback.json must be an object with a "comments" list',
    ])
  })

  it('wants an id, a kind, a reviewer, a date, a text and a state for each comment', () => {
    const errors = feedbackErrors({ version: 1, comments: [{ id: 'one' }] })
    expect(errors).toContain('comment 1: the id "one" must have the form FB-1')
    expect(errors).toContain('one: "kind" must be element or document')
    expect(errors).toContain('one: "reviewer" is missing or empty')
    expect(errors).toContain('one: "date" must be YYYY-MM-DD')
    expect(errors).toContain('one: "text" is missing or empty')
    expect(errors).toContain('one: "state" must be one of: open, in-page, for-prd, declined')
  })

  it('refuses two comments with one id', () => {
    expect(feedbackErrors(feedback({ id: 'FB-1' }, { id: 'FB-1' }))).toContain(
      'FB-1: two comments have this id',
    )
  })

  it('wants an anchor on an element comment, and none on a document comment', () => {
    expect(feedbackErrors(feedback({ kind: 'element' }))).toContain(
      'FB-1: a comment on an element needs "anchor", the id of the element',
    )
    expect(feedbackErrors(feedback({ anchor: 'idea-p1' }))).toContain(
      'FB-1: a comment on the document has no "anchor" and no "quote"',
    )
  })

  it('wants a result on each comment that is not open', () => {
    for (const state of ['in-page', 'for-prd', 'declined'] as const)
      expect(feedbackErrors(feedback({ state }))).toEqual([
        `FB-1: the state ${state} needs "result", the words of the owner`,
      ])
    expect(feedbackErrors(feedback({ state: 'declined', result: 'Not now.' }))).toEqual([])
  })
})

describe('the ids of the elements', () => {
  const built = applyFeedback(PAGE, undefined)
  const doc = parse(built)

  it('gives each paragraph and list item of the authored text an id', () => {
    expect(built).toContain('<p id="idea-p1">Tag many books.')
    expect(built).toContain('<p id="idea-p2">It&#39;s quick')
    expect(built).toContain('<li id="scope-p1">No bulk delete.</li>')
    expect(built).toContain('<li id="scope-p2">No new colours.</li>')
    expect(built).toContain('<p id="open-questions-p1">Is there a limit?</p>')
  })

  it('gives each mock-up an id from its name', () => {
    expect(doc.byId('mockup-tag-picker')?.attrs['data-mockup']).toBe('tag-picker')
  })

  it('changes nothing else with no feedback', () => {
    expect(built.replace(/ id="(?:[a-z-]+-p\d+|mockup-[a-z-]+)"/g, '')).toBe(PAGE)
    expect(built).not.toContain('skillsaw:fb')
    expect(built).not.toContain('id="feedback"')
  })

  it('keeps each id when the text is built again with a new paragraph before it', () => {
    const edited = built.replace(
      '<p id="idea-p1">',
      '<p>A new first paragraph.</p><p id="idea-p1">',
    )
    const again = applyFeedback(edited, undefined)
    expect(again).toContain('<p id="idea-p3">A new first paragraph.</p><p id="idea-p1">Tag many')
    expect(applyFeedback(again, undefined)).toBe(again)
  })
})

describe('the page with feedback', () => {
  const fb = feedback(
    { ...onUndo, state: 'for-prd', result: 'How long does the undo stay?' },
    { kind: 'element', anchor: 'idea-p1', text: 'Second comment.' },
    { kind: 'element', anchor: 'mockup-tag-picker', text: 'Where is the count?' },
    { kind: 'element', anchor: 'scope', text: 'Add members.', state: 'declined', result: 'No.' },
    { reviewer: 'Ravi <b>Patel</b>', text: 'Ship it & see.' },
    { kind: 'element', anchor: 'gone-p9', text: 'Lost?' },
  )
  const built = applyFeedback(PAGE, fb)
  const doc = parse(built)
  const flat = (s: string | undefined) => (s ?? '').split(/\s+/).filter(Boolean).join(' ')

  it('shows the count of open and closed comments in the header, with a link to the section', () => {
    const count = doc.findAll('header')[0]!.findAll('p', 'fb-count')[0]!
    expect(flat(count.text())).toBe('Feedback: 4 open, 2 closed')
    expect(count.findAll('a')[0]!.attrs.href).toBe('#feedback')
  })

  it('puts a link with the count on each element that has comments', () => {
    const link = doc.byId('idea-p1')!.findAll('a', 'fb-n')[0]!
    expect(flat(link.text())).toBe('2 comments')
    expect(link.attrs.href).toBe('#FB-1')
    const onMockup = doc.byId('mockup-tag-picker')!.findAll('a', 'fb-n')[0]!
    expect(flat(onMockup.text())).toBe('1 comment')
    expect(onMockup.attrs.href).toBe('#FB-3')
    const onSection = doc.byId('scope')!.findAll('a', 'fb-n')
    expect(onSection.map(a => a.attrs.href)).toEqual(['#FB-4'])
    expect(doc.byId('idea-p2')!.findAll('a', 'fb-n')).toEqual([])
  })

  it('marks the quoted words when the element has them one time', () => {
    expect(built).toContain('<mark class="fb-quote">You can undo it</mark> if you got it wrong.')
  })

  it('does not mark a quote that the element has two times or does not have', () => {
    const twice = applyFeedback(PAGE, feedback({ ...onUndo, quote: 'it' }))
    expect(twice).not.toContain('<mark')
    const none = applyFeedback(PAGE, feedback({ ...onUndo, quote: 'redo' }))
    expect(none).not.toContain('<mark')
  })

  it('finds a quote with a character that the page writes as an entity', () => {
    const page = applyFeedback(
      PAGE,
      feedback({ ...onUndo, anchor: 'idea-p2', quote: "It's quick & safe" }),
    )
    expect(page).toContain('<mark class="fb-quote">It&#39;s quick &amp; safe</mark>')
  })

  it('adds the open question of a comment, with a mark that names the person', () => {
    const item = doc.byId('oq-FB-1')!
    expect(flat(item.text())).toBe('How long does the undo stay? From feedback: Dana Okafor')
    expect(item.findAll('a', 'fb-from')[0]!.attrs.href).toBe('#FB-1')
    // The words of the user stay: the authored block does not change.
    expect(built).toContain('<p id="open-questions-p1">Is there a limit?</p></div>')
  })

  it('has a Feedback section with one row for each comment', () => {
    const section = doc.byId('feedback')!
    expect(flat(section.findAll('h2')[0]!.text())).toBe('Feedback')
    expect(section.findAll('th').map(th => [flat(th.text()), th.attrs.scope])).toEqual([
      ['Where', 'col'],
      ['From', 'col'],
      ['Comment', 'col'],
      ['State', 'col'],
      ['Result', 'col'],
    ])
    expect(section.findAll('div', 'table-wrap')).toHaveLength(1)
    const rows = section.findAll('tbody')[0]!.findAll('tr')
    expect(rows.map(r => r.attrs.id)).toEqual(['FB-1', 'FB-2', 'FB-3', 'FB-4', 'FB-5', 'FB-6'])
    const cells = (i: number) => rows[i]!.findAll('td').map(td => flat(td.text()))
    expect(cells(0)).toEqual([
      'The Idea, paragraph 1',
      'Dana Okafor 2026-03-02',
      '“You can undo it” For how long can I undo it?',
      'For the PRD',
      'How long does the undo stay?',
    ])
    expect(rows[0]!.findAll('a')[0]!.attrs.href).toBe('#idea-p1')
    expect(cells(2)[0]).toBe('Rough Mock-ups, mock-up tag-picker')
    expect(cells(3)).toEqual([
      'Not Part of This Idea',
      'Dana Okafor 2026-03-02',
      'Add members.',
      'Declined',
      'No.',
    ])
    expect(cells(4)[0]).toBe('The document')
    expect(cells(4)[3]).toBe('Open')
  })

  it('comes before the interview record', () => {
    expect(built.indexOf('<section id="feedback">')).toBeLessThan(
      built.indexOf('<section id="interview">'),
    )
    expect(built.indexOf('<section id="feedback">')).toBeGreaterThan(
      built.indexOf('<section id="open-questions">'),
    )
  })

  it('keeps a comment whose element is gone, and says that the element is not found', () => {
    const row = doc.byId('FB-6')!
    expect(flat(row.findAll('td')[0]!.text())).toBe('gone-p9: element not found')
    expect(flat(row.findAll('td')[2]!.text())).toBe('Lost?')
    expect(unknownAnchors(PAGE, fb)).toEqual(['FB-6: no element has the id "gone-p9"'])
  })

  it('writes the words of a person as text, not as markup', () => {
    expect(built).toContain('Ravi &lt;b&gt;Patel&lt;/b&gt;')
    expect(built).toContain('Ship it &amp; see.')
    expect(doc.byId('FB-5')!.findAll('b')).toEqual([])
  })

  it('gives the same text when the built page is built again', () => {
    expect(applyFeedback(built, fb)).toBe(built)
  })

  it('removes each feedback part when the file has no comment', () => {
    expect(applyFeedback(built, undefined)).toBe(applyFeedback(PAGE, undefined))
    expect(applyFeedback(built, feedback())).toBe(applyFeedback(PAGE, undefined))
  })

  it('takes a comment on an open question that came from feedback', () => {
    const page = applyFeedback(
      PAGE,
      feedback(
        { ...onUndo, state: 'for-prd', result: 'How long does the undo stay?' },
        { kind: 'element', anchor: 'oq-FB-1', text: 'One hour.' },
      ),
    )
    const item = parse(page).byId('oq-FB-1')!
    expect(item.findAll('a', 'fb-n').map(a => a.attrs.href)).toEqual(['#FB-2'])
    expect(flat(parse(page).byId('FB-2')!.findAll('td')[0]!.text())).toBe(
      'Open Questions, question from FB-1',
    )
    expect(applyFeedback(page, undefined)).toBe(applyFeedback(PAGE, undefined))
  })

  it('passes the prose check: the words of each person are out of its scope', () => {
    const errors = checkIdea(built).filter(e => /feedback|FB-|oq-/.test(e))
    expect(errors).toEqual([])
  })
})

describe('the example of the skill', () => {
  const page = readFileSync(join(EXAMPLE, 'index.html'), 'utf8')
  const record = JSON.parse(readFileSync(join(EXAMPLE, 'feedback.json'), 'utf8')) as Feedback

  it('has a valid record with each state and two comments on the document', () => {
    expect(feedbackErrors(record)).toEqual([])
    expect(new Set(record.comments.map(c => c.state))).toEqual(new Set(STATES))
    expect(record.comments.filter(c => c.kind === 'document')).toHaveLength(2)
    expect(unknownAnchors(page, record)).toEqual([])
  })

  it('shows its record: a build does not change the feedback parts', () => {
    expect(applyFeedback(page, record)).toBe(page)
  })
})

describe('idea feedback', () => {
  function repo(): string {
    const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    cpSync(EXAMPLE, join(cwd, DIR), {
      recursive: true,
      filter: path => !path.endsWith('feedback.json'),
    })
    // The copy has no feedback: these tests add their own.
    const page = join(cwd, DIR, 'index.html')
    writeFileSync(page, applyFeedback(readFileSync(page, 'utf8'), undefined))
    return cwd
  }
  const file = (cwd: string) => join(cwd, DIR, 'feedback.json')
  const read = (cwd: string) => JSON.parse(readFileSync(file(cwd), 'utf8')) as Feedback
  const ADD = ['idea', 'feedback', 'add', DIR, '--reviewer', 'Dana Okafor', '--date', '2026-03-02']

  it('add records a comment on an element and prints its id', async () => {
    const cwd = repo()
    const r = await run(
      [
        ...ADD,
        '--anchor',
        'idea-p1',
        '--quote',
        'you can undo it',
        '--text',
        'For how long?',
        '--source',
        'thread 41',
      ],
      cwd,
    )
    expect(r.code).toBe(0)
    expect(r.out).toEqual(['FB-1'])
    expect(read(cwd)).toEqual({
      version: 1,
      comments: [
        {
          id: 'FB-1',
          kind: 'element',
          anchor: 'idea-p1',
          quote: 'you can undo it',
          reviewer: 'Dana Okafor',
          date: '2026-03-02',
          text: 'For how long?',
          state: 'open',
          source: 'thread 41',
        },
      ],
    })
  })

  it('add records a comment on the document, with the next id', async () => {
    const cwd = repo()
    await run([...ADD, '--text', 'One.'], cwd)
    const r = await run([...ADD, '--text', 'Two.'], cwd)
    expect(r.out).toEqual(['FB-2'])
    expect(read(cwd).comments[1]).toMatchObject({ id: 'FB-2', kind: 'document', text: 'Two.' })
    expect(read(cwd).comments[1]).not.toHaveProperty('anchor')
  })

  it('add warns about an anchor that no element has, and keeps the comment', async () => {
    const cwd = repo()
    const r = await run([...ADD, '--anchor', 'idea-p99', '--text', 'Lost?'], cwd)
    expect(r.code).toBe(0)
    expect(r.err.join('\n')).toContain('no element has the id "idea-p99"')
    expect(read(cwd).comments).toHaveLength(1)
  })

  it('add refuses a comment with no text, a quote with no anchor, and a source that is there', async () => {
    const cwd = repo()
    expect((await run([...ADD], cwd)).code).toBe(2)
    expect((await run([...ADD, '--text', 'T', '--quote', 'Q'], cwd)).code).toBe(2)
    await run([...ADD, '--text', 'T', '--source', 'thread 7'], cwd)
    const again = await run([...ADD, '--text', 'T', '--source', 'thread 7'], cwd)
    expect(again.code).toBe(2)
    expect(again.err.join('\n')).toContain('FB-1 has the source "thread 7" already')
    expect(existsSync(file(cwd))).toBe(true)
    expect(read(cwd).comments).toHaveLength(1)
  })

  it('set writes the state and the result', async () => {
    const cwd = repo()
    await run([...ADD, '--text', 'T'], cwd)
    const r = await run(
      ['idea', 'feedback', 'set', DIR, 'FB-1', '--state', 'declined', '--result', 'Not now.'],
      cwd,
    )
    expect(r.code).toBe(0)
    expect(read(cwd).comments[0]).toMatchObject({ state: 'declined', result: 'Not now.' })
  })

  it('set refuses a closed state with no result, a state that is not one, and an unknown id', async () => {
    const cwd = repo()
    await run([...ADD, '--text', 'T'], cwd)
    const set = (...rest: string[]) => run(['idea', 'feedback', 'set', DIR, ...rest], cwd)
    const noResult = await set('FB-1', '--state', 'in-page')
    expect(noResult.code).toBe(2)
    expect(noResult.err.join('\n')).toContain('needs --result')
    expect((await set('FB-1', '--state', 'done', '--result', 'R')).code).toBe(2)
    expect((await set('FB-9', '--state', 'declined', '--result', 'R')).code).toBe(2)
    expect(read(cwd).comments[0]!.state).toBe('open')
  })

  it('set to open removes the result', async () => {
    const cwd = repo()
    await run([...ADD, '--text', 'T'], cwd)
    await run(
      ['idea', 'feedback', 'set', DIR, 'FB-1', '--state', 'declined', '--result', 'No.'],
      cwd,
    )
    await run(['idea', 'feedback', 'set', DIR, 'FB-1', '--state', 'open'], cwd)
    expect(read(cwd).comments[0]).not.toHaveProperty('result')
  })

  it('build shows the feedback of the file, and the check passes', async () => {
    const cwd = repo()
    await run([...ADD, '--anchor', 'idea-p1', '--quote', 'you can undo it', '--text', 'How?'], cwd)
    expect((await run(['idea', 'build', DIR], cwd)).code).toBe(0)
    const html = readFileSync(join(cwd, DIR, 'index.html'), 'utf8')
    expect(html).toContain('<mark class="fb-quote">you can undo it</mark>')
    expect(html).toContain('<section id="feedback">')
    expect(html).toContain('.fb-quote')
    const check = await run(['idea', 'check', DIR], cwd)
    expect(check.out).toEqual([`${DIR}: ok`])
  })

  it('check tells that the page does not show the file', async () => {
    const cwd = repo()
    await run(['idea', 'build', DIR], cwd)
    await run([...ADD, '--text', 'New.'], cwd)
    const check = await run(['idea', 'check', DIR], cwd)
    expect(check.code).toBe(1)
    expect(check.out.join('\n')).toContain('the page does not show feedback.json; run `idea build`')
  })

  it('check reports an invalid file and a closed comment with no result', async () => {
    const cwd = repo()
    await run(['idea', 'build', DIR], cwd)
    writeFileSync(file(cwd), '{ not json')
    const bad = await run(['idea', 'check', DIR], cwd)
    expect(bad.code).toBe(1)
    expect(bad.out.join('\n')).toContain('feedback.json is not JSON')
    writeFileSync(file(cwd), JSON.stringify(feedback({ state: 'declined' })))
    const closed = await run(['idea', 'check', DIR], cwd)
    expect(closed.code).toBe(1)
    expect(closed.out.join('\n')).toContain(
      'feedback.json: FB-1: the state declined needs "result", the words of the owner',
    )
  })

  it('build refuses an invalid file with code 2', async () => {
    const cwd = repo()
    writeFileSync(file(cwd), JSON.stringify(feedback({ state: 'declined' })))
    const r = await run(['idea', 'build', DIR], cwd)
    expect(r.code).toBe(2)
    expect(r.err.join('\n')).toContain('feedback.json')
  })

  it('check warns about an anchor that no element has, and passes', async () => {
    const cwd = repo()
    await run([...ADD, '--anchor', 'idea-p99', '--text', 'Lost?'], cwd)
    await run(['idea', 'build', DIR], cwd)
    const check = await run(['idea', 'check', DIR], cwd)
    expect(check.code).toBe(0)
    expect(check.out).toEqual([
      `${DIR}: ok (1 warning)`,
      '  - warning: feedback.json: FB-1: no element has the id "idea-p99"',
    ])
  })

  it('prd new --idea keeps the feedback of the idea page', async () => {
    const cwd = repo()
    await run([...ADD, '--text', 'New.'], cwd)
    await run(['idea', 'build', DIR], cwd)
    const r = await run(
      ['prd', 'new', 'bulk-tags', '--title', 'Bulk tags', '--owner', 'Sam', '--idea', DIR],
      cwd,
    )
    expect(r.code).toBe(0)
    expect(readFileSync(join(cwd, DIR, 'index.html'), 'utf8')).toContain('<section id="feedback">')
  })
})
