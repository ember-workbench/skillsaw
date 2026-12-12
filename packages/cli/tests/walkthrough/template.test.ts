import { cpSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { parse, type Node } from '../../src/core/html'
import { checkPage } from '../../src/walkthrough/page'

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(['walkthrough', ...argv], {
    cwd,
    out: l => out.push(l),
    err: l => err.push(l),
  })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const DIR = 'docs/walkthroughs/2026-01-02-hold-queue'
const read = (cwd: string, name = 'index.html') => readFileSync(join(cwd, DIR, name), 'utf8')

async function made(audience = 'both') {
  const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-tpl-'))
  const r = await run(
    cwd,
    'new',
    'hold-queue',
    '--title',
    'Hold queue',
    '--owner',
    'Sam',
    '--date',
    '2026-01-02',
    '--audience',
    audience,
  )
  expect(r.err).toBe('')
  expect(r.code).toBe(0)
  return cwd
}

/** The element after `node` among the children of its parent. */
function next(parent: Node, node: Node): Node | undefined {
  const els = parent.elements()
  return els[els.indexOf(node) + 1]
}

describe('walkthrough new: the house style', () => {
  it('writes a steps file with one flow to fill', async () => {
    const cwd = await made()
    const steps = JSON.parse(read(cwd, 'steps.json'))
    expect(steps.steps).toEqual([])
    expect(steps.flows).toHaveLength(1)
    expect(steps.flows[0]).toMatchObject({ id: expect.any(String), title: expect.any(String) })
  })

  it('starts the page as a tour with the shared top, the folds and the closed interview record', async () => {
    const cwd = await made()
    const html = read(cwd)
    const doc = parse(html)
    // The shared top: the TL;DR sentence in .tldr, then the meta.
    const header = doc.findAll('header')[0]!
    expect(header.findAll('div', 'tldr')[0]?.findAll('p', 'lead')).toHaveLength(1)
    expect(header.findAll('dl', 'meta')).toHaveLength(1)
    // Before you start: a callout with one line, then a fold.
    const callout = doc.findAll('div', 'callout')[0]!
    expect(callout.elements()[0]!.tag).toBe('p')
    expect(callout.elements()[1]!.tag).toBe('details')
    expect(callout.elements()[1]!.attrs.class).toBe('more')
    // The tour: a tab for each flow, and Back and Next.
    expect(html).toContain('<div class="tabs" data-group="flow">')
    expect(html).toMatch(/data-wt="next"/)
    expect(html).toMatch(/data-aud="users"[^>]*>End users</)
    expect(
      /<!-- walkthrough:steps -->[\s\S]*<!-- \/walkthrough:steps -->/.exec(html)![0],
    ).not.toContain('wt-test')
    // Each section: an h2 as a direct child, then a one-line p.
    for (const id of ['steps', 'interview', 'changelog']) {
      const section = doc.byId(id)!
      expect(section.tag).toBe('section')
      const h2 = section.elements()[0]!
      expect(h2.tag).toBe('h2')
      expect(next(section, h2)?.tag).toBe('p')
    }
    // A section with detail has its detail in a closed fold after the summary line.
    for (const id of ['interview', 'changelog']) {
      const section = doc.byId(id)!
      const fold = section.elements()[2]!
      expect(fold.tag).toBe('details')
      expect(fold.attrs.class).toBe('more')
      expect('open' in fold.attrs).toBe(false)
      expect(fold.findAll('summary')[0]!.text()).toMatch(/^Show /)
      expect(fold.findAll('div', 'more-body')[0]!.findAll('table')).toHaveLength(1)
    }
    expect(doc.byId('interview')!.findAll('table', 'interview')).toHaveLength(1)
  })

  it('names the audience switch only when the page has it', async () => {
    expect(read(await made('both'))).toContain('reviewers or for end users')
    expect(read(await made('users'))).not.toContain('reviewers or for end users')
  })

  it('does not pass the check before the agent writes the flow and the steps', async () => {
    const cwd = await made()
    const problems = checkPage(join(cwd, DIR), cwd).join('\n')
    expect(problems).toMatch(/no steps/)
    expect(problems).toMatch(/flows\[0\].*placeholder/)
    expect(problems).toMatch(/placeholder text/)
  })

  it('shows the video under the tour when the steps file has a video', async () => {
    const cwd = await made()
    const steps = {
      audience: 'both',
      video: {},
      intro: 'This video shows the hold queue.',
      outro: 'The hold is in the queue.',
      flows: [{ id: 'hold', title: 'Place a hold' }],
      steps: [{ id: 'open', title: 'Open', flow: 'hold', expected: 'It opens.', help: 'Open it.' }],
    }
    writeFileSync(join(cwd, DIR, 'steps.json'), JSON.stringify(steps))
    expect((await run(cwd, 'build', DIR)).code).toBe(0)
    const block = /<!-- walkthrough:steps -->[\s\S]*<!-- \/walkthrough:steps -->/.exec(
      read(cwd),
    )![0]
    expect(block).toContain('wt-tour')
    expect(block).toMatch(/<div class="wt-video">[\s\S]*No video yet/)
  })
})

describe('walkthrough check: the finished example', () => {
  it('passes the hold queue example of the house style', () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-wt-ex-'))
    const dir = join(root, 'docs/walkthroughs/2026-04-14-hold-queue')
    mkdirSync(join(dir, 'shots'), { recursive: true })
    cpSync(join(__dirname, 'fixtures/hold-queue'), dir, { recursive: true })
    const { steps } = JSON.parse(readFileSync(join(dir, 'steps.json'), 'utf8'))
    steps.forEach((s: { id: string }, i: number) =>
      writeFileSync(join(dir, `shots/${String(i + 1).padStart(2, '0')}-${s.id}.png`), ''),
    )
    expect(checkPage(dir, root)).toEqual([])
  })
})
