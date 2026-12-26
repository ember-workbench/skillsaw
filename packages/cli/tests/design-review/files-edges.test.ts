import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { stripCrumbs } from '../../src/core/crumbs'
import { newRound, removeStep, setStatus } from '../../src/design-review/actions'
import { buildReview, pageData, renderPage } from '../../src/design-review/build'
import { checkReview } from '../../src/design-review/check'
import type { Review, Step } from '../../src/design-review/core'
import { onePagerSteps, prdSteps } from '../../src/design-review/draft'
import {
  addCardReview,
  addOnePagerReview,
  inboundErrors,
  removeCardReview,
  removeOnePagerReview,
} from '../../src/design-review/links'
import { newReview, type NewReview } from '../../src/design-review/new'
import { inviteText, progressLines, summaryText } from '../../src/design-review/report'
import { mergeResponses, normalize } from '../../src/design-review/responses'
import { readReview } from '../../src/design-review/review'
import { makeRepo, plan, sample, writeSample } from './helpers'

const withStep = (over: object): Review => {
  const review = sample()
  review.steps[0] = { ...review.steps[0]!, ...over }
  return review
}

describe('the errors of a step', () => {
  const root = makeRepo()
  /** The errors of the first step and its variants, for other values in it. */
  const errors = (over: object, more: Partial<Review> = {}): string[] => {
    const dir = writeSample(root, { ...withStep(over), ...more })
    return checkReview(root, dir).errors.filter(e => /^(shelf|step|the step|verdicts)/.test(e))
  }
  const stage = (value: object | undefined, key = 'now') => ({
    variants: [{ key, label: 'Now', stage: value }],
  })

  it.each([
    [{ kind: 'film' }, 'the stage kind must be one of mockup, image, url, text, code, mermaid'],
    [{ kind: 'url' }, 'a url stage must be https, or http://localhost'],
    [{ kind: 'code', text: ' ' }, 'a code stage needs text'],
    [{ kind: 'mockup' }, 'the stage file  is missing'],
    [{ kind: 'mockup', src: '../../../mock' }, 'the stage file ../../../mock is missing'],
    [{ kind: 'mockup', src: '../../../src/app.ts' }, 'a mockup stage must be an .html page'],
    [
      { kind: 'image', src: '../../../../../x.png' },
      'the stage file ../../../../../x.png is outside the repo',
    ],
    [undefined, 'each variant of a compare step needs a stage'],
  ])('finds the stage %j', (value, message) => {
    expect(errors(stage(value))).toContain(`shelf/now: ${message}`)
  })

  it('permits a variant with no stage in a step that is not a compare, and 4 variants or fewer', () => {
    const variants = ['a', 'b', 'c', 'd'].map(key => ({ key, label: key }))
    expect(errors({ type: 'text', variants })).toEqual([])
    expect(errors({ type: 'text', variants: [...variants, { key: 'e', label: 'e' }] })).toEqual([
      'shelf: a step has 4 variants or fewer',
    ])
  })

  it('finds a bad id, a bad type, an empty text and an id that is there two times', () => {
    expect(errors({ id: 'Bad Id' })).toEqual([
      'step "Bad Id": the id must be lower case words with hyphens',
    ])
    expect(errors({ id: undefined })[0]).toBe(
      'step "undefined": the id must be lower case words with hyphens',
    )
    expect(errors({ type: 'vote' })).toEqual([
      'shelf: the type must be one of compare, pick, rank, scale, text',
    ])
    expect(errors({ section: '', title: undefined, prompt: ' ' })).toEqual([
      'shelf: section is empty',
      'shelf: title is empty',
      'shelf: prompt is empty',
    ])
    expect(errors({ id: 'words' })).toEqual(['the step id words is there two times'])
  })

  it.each([
    [undefined, false],
    [['a'], false],
    [['a', 'b'], true],
    [['a', 'a'], false],
    [['a', ' '], false],
    [Array.from({ length: 8 }, (_, i) => `c${i}`), true],
    [Array.from({ length: 9 }, (_, i) => `c${i}`), false],
  ])('checks the choices %j of a pick and a rank', (choices, ok) => {
    for (const type of ['pick', 'rank'])
      expect(errors({ type, choices, variants: [] })).toEqual(
        ok ? [] : [`shelf: a ${type} step needs 2 to 8 different choices`],
      )
  })

  it('checks the evidence and its links', () => {
    expect(errors({ evidence: [{ ref: 'no/file.ts:3' }, { ref: 'words' }] })).toEqual([
      'shelf: no/file.ts:3: no such file',
    ])
    expect(errors({ evidence: [{ ref: 'src/app.ts:4' }, { ref: 'FR-1' }] })).toEqual([
      'shelf: src/app.ts:4: the file has 3 lines',
      'shelf: FR-1: links.prd names no PRD, so the id cannot be found',
    ])
    expect(errors({ evidence: [{ ref: 'x', href: 'http://a.dev' }] })).toEqual([
      'shelf: the link http://a.dev must be https, http://localhost or relative',
    ])
  })

  it('checks each verdict set', () => {
    const set = (...list: object[]) =>
      errors({ verdicts: 'mine' }, { verdicts: { mine: list as never } })
    const yes = { id: 'yes', label: 'Yes' }
    expect(set(yes, { id: 'no', label: 'No' })).toEqual([])
    expect(set(yes)).toEqual(['verdicts.mine needs 2 to 6 choices'])
    const bad = ['verdicts.mine: each choice needs a unique id and a label']
    for (const other of [yes, { id: 'No', label: 'No' }, { id: 'no', label: ' ' }, {}])
      expect(set(yes, other)).toEqual(bad)
  })
})

describe('the errors of the header and the records', () => {
  it('names each part of the header that is not good', () => {
    const root = makeRepo()
    const dir = writeSample(
      root,
      sample({
        title: ' ',
        owner: 5 as never,
        status: 'lost',
        deadline: 'soon',
        interview: [{ question: 'Q', answer: '', source: 'User' }],
        changelog: [],
      }),
    )
    const { errors } = checkReview(root, dir)
    expect(errors.filter(e => e.startsWith('review.json'))).toEqual([
      'review.json: title is empty',
      'review.json: owner is empty',
      'review.json: status must be one of draft, open, closed, applied',
      'review.json: deadline must be YYYY-MM-DD',
      'review.json: interview needs one row or more of question, answer and source',
      'review.json: changelog needs one row or more of date, author and change',
    ])
    expect(errors).toContain('the review is lost but has no round; run `review status <dir> open`')
  })

  it('finds a record with a part that is not good, and a responses.json with no list', () => {
    const root = makeRepo()
    const dir = writeSample(root)
    buildReview(root, dir)
    const good = { reviewer: 'a', role: 'design', round: 1, answers: {}, updated: '' }
    const errors = (value: unknown) => {
      writeFileSync(join(dir, 'responses.json'), JSON.stringify(value))
      return checkReview(root, dir).errors.filter(e => e.includes('responses.json'))
    }
    const bad = [{ reviewer: 5 }, { reviewer: ' ' }, { role: 'x' }, { round: 1.5 }, { round: 0 }]
    expect(errors({ records: [good] })).toEqual([])
    for (const part of [...bad, { answers: 'x' }, { answers: null }])
      expect(errors({ records: [good, { ...good, ...part }] }), JSON.stringify(part)).toEqual([
        'responses.json record 2: it needs a reviewer, a role (engineer, design, product, other), a round of 1 or more and answers',
      ])
    rmSync(join(dir, 'responses.json'))
  })
})

describe('the drafts and the links', () => {
  it('refuses the names of a new review that are not good', () => {
    const root = makeRepo()
    plan(root)
    const make = (over: Partial<NewReview>) => () =>
      newReview(root, { slug: 'x', title: 'A name', owner: 'Sam', date: '2026-12-02', ...over })
    expect(make({ date: 'now' })).toThrow('--date "now" must be YYYY-MM-DD')
    expect(make({ deadline: 'soon' })).toThrow('--deadline "soon" must be YYYY-MM-DD')
    expect(make({ decisions: ['DEC-1'] })).toThrow('--decisions needs --from-prd')
    expect(make({ fromPrd: 'docs/prd/none' })).toThrow('no page at docs/prd/none/index.html')
    const page = make({
      deadline: '2026-12-09',
      fromPrd: 'docs/prd/2026-12-01-shelf',
      decisions: [],
    })()
    const review = readReview(dirname(page))
    expect([review.deadline, review.links, review.steps]).toEqual([
      '2026-12-09',
      { prd: 'docs/prd/2026-12-01-shelf' },
      [],
    ])
  })

  it('drafts a step from a card and from a screen with little text', () => {
    const root = makeRepo()
    const write = (dir: string, html: string) => {
      mkdirSync(join(root, dir), { recursive: true })
      writeFileSync(join(root, dir, 'index.html'), html)
    }
    const row = '<tr><td>A <a href="#x">link</a></td></tr>'
    write(
      'p',
      `<article class="decision" id="DEC-1" data-reqs="FR-1  FR-2"><table class="options">${row}${row}</table></article>
       <article class="decision" id="DEC-2"><h3><span class="decision-id">DEC-2</span> Why?</h3><p class="x">no</p><p>Two  ways.</p><table class="options">${row}</table></article>`,
    )
    const [card] = prdSteps(root, 'p', ['DEC-1'], join(root, 'r'))
    expect(card).toMatchObject({
      title: 'DEC-1',
      reason: '',
      variants: [{ label: 'A' }, { key: 'B' }],
    })
    expect(card!.evidence!.map(e => e.href)).toEqual(
      ['DEC-1', 'FR-1', 'FR-2'].map(id => `../p/index.html#${id}`),
    )
    expect(() => prdSteps(root, 'p', ['DEC-2'], join(root, 'r'))).toThrow('DEC-2 has 1 options')

    const frame = (src: string, title = '') => `<iframe src="${src}" title="${title}"></iframe>`
    write(
      'o',
      `<div class="tab-panel" data-tab="main">${frame('a.html')}${frame('b.html#x', 'B: Grid')}</div>`,
    )
    const [screen] = onePagerSteps(root, 'o', join(root, 'r'))
    expect(screen).toMatchObject({
      id: 'screen-main',
      title: 'main',
      reason: 'TODO: say why the screen has more than one design.',
      variants: [
        { key: 'A', label: 'a.html', stage: { src: '../o/a.html' } },
        { key: 'B', label: 'Grid', stage: { src: '../o/b.html#x' } },
      ],
    })
    write('o', `<div class="tab-panel" data-tab="m">${frame('../../a.html').repeat(2)}</div>`)
    expect(() => onePagerSteps(root, 'o', root)).toThrow('../../a.html is outside the repo')
    write('o', `<div class="tab-panel" data-tab="m">${frame('a.html').repeat(5)}</div>`)
    expect(() => onePagerSteps(root, 'o', root)).toThrow('the screen m has 5 mock-ups')
  })

  it('writes and removes the link in a card and in the header of a one-pager', () => {
    const a = '<a href="r/index.html">R</a>'
    const b = '<a href="s/index.html">S</a>'
    const card = '<article class="decision" id="DEC-1"><h3>X</h3></article>'
    const once = addCardReview(card, 'DEC-1', a)
    expect(once).toContain(`<p class="review" data-state="in-review">In review: ${a}.</p>`)
    expect(addCardReview(once, 'DEC-1', b)).toBe(once.replace(a, b))
    expect(() => addCardReview('<article id="DEC-1"></article>', 'DEC-1', a)).toThrow(
      'no decision card DEC-1',
    )
    expect(removeCardReview(once, 'DEC-1', 'r/index.html')).toBe(
      card.replace('</article>', '\n  </article>'),
    )
    expect(removeCardReview(once, 'DEC-9', 'r/index.html')).toBe(once)

    const cell = (inner: string) => `<dd data-meta="review">${inner}</dd>`
    expect(addOnePagerReview(cell(' '), a)).toBe(cell(a))
    expect(addOnePagerReview(cell('None'), a)).toBe(cell(a))
    expect(addOnePagerReview(cell(a), a)).toBe(cell(a))
    expect(addOnePagerReview(cell(a), b)).toBe(cell(`${a}, ${b}`))
    expect(addOnePagerReview('<dl class="meta">\n</dl>', a)).toBe(
      `<dl class="meta">\n    <div><dt>Design review</dt>${cell(a)}</div>\n</dl>`,
    )
    expect(() => addOnePagerReview('<p>x</p>', a)).toThrow('the one-pager has no dl.meta')
    expect(removeOnePagerReview(cell(`${a}, ${b}`), 'r/index.html')).toBe(cell(b))
    expect(removeOnePagerReview(cell(a), 'r/index.html')).toBe(cell('None'))
    expect(removeOnePagerReview('<p>x</p>', 'r/index.html')).toBe('<p>x</p>')
  })

  it('checks the links between the review and its pages in the two directions', () => {
    const root = makeRepo()
    const { op } = plan(root)
    const onePager = 'docs/one-pagers/2026-12-01-shelf'
    const page = newReview(root, {
      slug: 'x',
      title: 'A name',
      owner: 'Sam',
      date: '2026-12-02',
      fromOnePager: onePager,
    })
    const dir = dirname(page)
    expect(inboundErrors(root, op, 'onePager')).toEqual({ errors: [], reviews: [dir] })
    const text = readFileSync(op, 'utf8')
    writeFileSync(
      op,
      text.replace(
        /<dd data-meta="review">.*?<\/dd>/,
        '<dd data-meta="review"><a href="x.html">x</a></dd>',
      ),
    )
    expect(inboundErrors(root, op, 'onePager').errors).toEqual([
      'the review link x.html does not point to the index.html of a design review',
      'the design review 2026-12-02-x names this one-pager, but the page does not link it; run `review new` with --from-one-pager, or link it',
    ])
    expect(checkReview(root, dir).errors).toContain(
      `links.onePager: the one-pager at ${onePager} does not link this review back`,
    )
    writeFileSync(op, text)
    const review = readReview(dir)
    writeFileSync(
      join(dir, 'review.json'),
      JSON.stringify({ ...review, links: { onePager: 'docs/none' } }),
    )
    expect(inboundErrors(root, op, 'onePager').errors).toEqual([
      expect.stringMatching(
        /^the design review at .* does not name this one-pager in links.onePager of its review.json$/,
      ),
    ])
    expect(checkReview(root, dir).errors).toContain(
      'links.onePager: no page at docs/none/index.html',
    )
    writeFileSync(join(dir, 'review.json'), '[')
    expect(inboundErrors(root, op, 'onePager').errors).toHaveLength(1)
  })
})

describe('the life of a review', () => {
  it('removes a step whose page does not link the review, and keeps the links of the others', () => {
    const root = makeRepo()
    const { prd } = plan(root)
    const at = 'docs/prd/2026-12-01-shelf'
    const dir = writeSample(root, {
      ...withStep({ source: { prd: 'DEC-1' } }),
      links: { prd: at },
    })
    const text = () => stripCrumbs(readFileSync(prd, 'utf8'))
    const before = text()
    const review = readReview(dir)
    review.steps.push({ ...review.steps[0]!, id: 'other' })
    writeSample(root, review)
    removeStep(root, dir, 'other')
    expect(readReview(dir).links).toEqual({ prd: at })
    removeStep(root, dir, 'shelf')
    expect(readReview(dir).links).toBeUndefined()
    expect(text()).toBe(before)
    removeStep(root, dir, 'words')
    expect(readReview(dir).steps).toEqual([])
  })

  it('gives only the error of the stage file when the hash of an open review cannot be made', () => {
    const root = makeRepo()
    const dir = writeSample(root)
    setStatus(root, dir, 'open')
    const review = readReview(dir)
    review.steps[0]!.variants[0]!.stage!.src = '../../../../out.html'
    writeSample(root, review)
    expect(checkReview(root, dir).errors).toEqual([
      'shelf/now: the stage file ../../../../out.html is outside the repo',
    ])
  })

  it('refuses a round for a draft, and a status out of order', () => {
    const root = makeRepo()
    const dir = writeSample(root)
    expect(() => newRound(root, dir)).toThrow('a new round needs an open or closed review')
    expect(() => setStatus(root, dir, 'closed')).toThrow(
      'the review cannot go from draft to closed',
    )
    setStatus(root, dir, 'open')
    expect(readReview(dir).rounds).toHaveLength(1)
    setStatus(root, dir, 'closed')
    expect(readReview(dir).rounds).toHaveLength(1)
  })

  it('writes the evidence links and the header cells of a page with and with no repoUrl', () => {
    const root = makeRepo()
    const evidence = [
      { ref: 'a', href: '../../../src/app.ts#L2' },
      { ref: 'b', href: '../../../src/app.ts' },
      { ref: 'c', href: '../../../../up.md' },
      { ref: 'd', href: 'https://a.dev' },
      { ref: 'e', href: '#x' },
      { ref: 'f' },
    ]
    const links = { prd: 'docs/prd/x' }
    const dir = writeSample(root, { ...withStep({ evidence }), links, status: 'lost' })
    const plain = renderPage(root, dir)
    const shown = (text: string) => pageData(text).review.steps[0]!.evidence
    const same = evidence.slice(3)
    expect(shown(plain)).toEqual([
      { ref: 'a', path: 'src/app.ts#L2' },
      { ref: 'b', path: 'src/app.ts' },
      { ref: 'c', path: '../../../../up.md' },
      ...same,
    ])
    expect(plain).toContain('<dd data-meta="prd"><code>docs/prd/x</code></dd>')
    expect(plain).toContain('data-status="lost"><span class="tag">lost</span>')
    const hosted = renderPage(root, dir, {
      ...readReview(dir),
      repoUrl: 'https://h.dev/r',
      published: { url: 'https://c.ai/x', date: '' },
    })
    expect(shown(hosted)!.slice(0, 3)).toEqual([
      { ref: 'a', href: 'https://h.dev/r/src/app.ts#L2' },
      { ref: 'b', href: 'https://h.dev/r/src/app.ts' },
      { ref: 'c', path: '../../../../up.md' },
    ])
    expect(hosted).toContain('<a href="https://h.dev/r/docs/prd/x/index.html">x</a>')
    expect(hosted).toContain('<a href="https://c.ai/x">https://c.ai/x</a></dd>')
    expect(() => pageData('<p>x</p>')).toThrow('the page has no review data')
  })
})

describe('the response files', () => {
  const warn = (input: unknown, channel: 'reviewer' | 'agent' = 'agent') =>
    normalize(input, { id: 'r', channel })
  const good = { reviewer: 'Ana', role: 'design', round: 1, answers: {}, updated: 't' }

  it.each([
    [5, 'the file is not a response file, a list of them or a responses export'],
    [{ answers: {} }, 'the file is not a response file, a list of them or a responses export'],
    [[5], 'a list item is not an object'],
    [{ ...good, reviewer: 5 }, 'a record has no reviewer'],
    [{ ...good, reviewer: ' name: ' }, 'a record has no reviewer'],
    [
      { ...good, role: 'x' },
      'name:Ana: the role "x" is not one of engineer, design, product, other',
    ],
    [{ ...good, round: '1' }, 'name:Ana: the round must be 1 or more'],
    [{ ...good, round: 0 }, 'name:Ana: the round must be 1 or more'],
    [{ ...good, answers: [] }, 'name:Ana: the record has no answers'],
    [{ ...good, review: 'q' }, 'Ana: the record is for the review "q"; it is skipped'],
  ])('gives a warning for %j', (input, message) => {
    expect(warn(input)).toEqual({ records: [], warnings: [message] })
  })

  it('reads a record, a list under each key and an export document', () => {
    const typed = { ...good, reviewer: 'name:Ana', signedIn: false }
    expect(warn(good).records).toEqual([typed])
    expect(warn({ ...good, updated: 5, review: 'r' }).records).toEqual([{ ...typed, updated: '' }])
    for (const key of ['docs', 'documents', 'items', 'records'])
      expect(warn({ [key]: [good] }).records).toEqual([typed])
    const round = { answers: {}, updated: 't' }
    const doc = { role: 'design', rounds: { 1: round, 2: 5 } }
    const read = {
      records: [{ reviewer: 'u1', role: 'design', round: 1, ...round, signedIn: true }],
      warnings: ['u1: the record has no answers'],
    }
    expect(warn({ id: 'u1', data: doc })).toEqual(read)
    expect(warn({ doc_id: 'u1', ...doc })).toEqual(read)
    expect(warn({ id: 'u1', data: {} })).toEqual({ records: [], warnings: [] })
    expect(warn({ id: 5, data: doc }).warnings[0]).toContain('has no document id')
  })

  it('reads a snapshot, and drops the parts of it that are not records', () => {
    const root = makeRepo()
    const dir = writeSample(root)
    const merge = (value: unknown, closedAt?: string) => {
      writeFileSync(join(root, 'snap.json'), JSON.stringify(value))
      return mergeResponses(root, dir, { snapshot: 'snap.json', closedAt })
    }
    expect(() => merge([])).toThrow('snap.json is not a results/all snapshot')
    expect(() => merge({ records: 5 })).toThrow('snap.json is not a results/all snapshot')
    expect(() => merge({ records: [], closedAt: '' })).toThrow('the close time "" is not an ISO')
    expect(() => merge({ records: [] }, 'now')).toThrow('the close time "now" is not an ISO time')
    const out = merge({
      closedAt: 5,
      records: [
        5,
        { ...good, role: 'x' },
        { ...good, signedIn: true },
        { ...good, reviewer: 'Bo' },
      ],
    })
    expect(out.warnings).toEqual([
      'snap.json: a snapshot record is not an object',
      'snap.json: Ana: the role "x" is not one of engineer, design, product, other',
    ])
    expect(out.records.map(r => [r.reviewer, r.signedIn])).toEqual([
      ['Ana', true],
      ['Bo', undefined],
    ])
    expect(out.read).toBe(1)
  })
})

describe('the texts for the owner', () => {
  it('writes the summary of a review with no answer, and of a rank', () => {
    const rank: Step = { ...sample().steps[1]!, type: 'rank', choices: ['Speed', 'Cost'] }
    const review = sample({ steps: [rank], status: 'lost' })
    expect(progressLines(review, [])).toEqual(['Progress of round 1: nobody answered yet.'])
    expect(summaryText(review, []).split('\n').slice(0, 7)).toEqual([
      'Design review: Hold shelf (lost, round 1)',
      'Reviewers: 0',
      'Progress of round 1: nobody answered yet.',
      '',
      'Step words: Anything else [Other]',
      '  Answers: 0. Speed first: 0 · Cost first: 0',
      '  Split: no',
    ])
    const answers = { words: { value: ['Cost', 'Speed'], note: 'n', time: '' } }
    const text = summaryText(review, [
      { reviewer: 'name:Ana', role: 'design', round: 1, answers, updated: '' },
    ])
    expect(text).toContain('Reviewers: 1 (design 1)\n')
    expect(text).toContain('  Notes by role:\n    design: Ana (Cost > Speed): n\n')
  })

  it('writes an invite for one step and for a folder', () => {
    const review = sample({ steps: [sample().steps[1]!], purpose: 'P.' })
    expect(inviteText(review, { path: 'docs/r' })).toBe(
      [
        'Please review "Hold shelf".',
        '',
        'P.',
        '',
        'The review has 1 step and takes about 1 minute. For each step, choose an answer.',
        'Open the file docs/r/index.html in a browser. At the end, download your answers and send the file to Sam Rivera.',
        'With Claude Code, you can also run: /skillsaw:design-review respond docs/r',
        'Response files are in the repo: anyone with access to the repo can read them.',
        'After the close, all reviewers see the summary.',
      ].join('\n'),
    )
  })
})
