import { existsSync, mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { defaultTemplate, parseTemplate, TEMPLATE_KINDS } from '../../src/template/template'

async function run(cwd: string, argv: string[], stdin?: string) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await main(argv, stdin === undefined ? io : { ...io, stdin: () => stdin })
  return { code, out: out.join('\n'), err: err.join('\n') }
}
const repo = () => mkdtempSync(join(tmpdir(), 'skillsaw-template-'))
const config = (root: string) =>
  JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8'))

const TEMPLATE = `<agent>
Read: README.md, docs/adr
Write: Short sentences. No marketing words.
</agent>

# Idea: [title]

## 💡 The Idea

<agent>
Ask: What is the idea, in your own words?
Write: Keep the words of the user.
</agent>

[Two or three sentences in the words of the user.]

## Blast Radius

\\<agent\\>
Read: the models and the jobs that the idea names
Ask: What does the idea touch?
Options: Screens | Data | Background jobs
Follow-up: For Data, ask which records change.
Ask: Which teams must know?
Skip when: The idea touches one screen only.
\\</agent\\>

- [One line for each part that the idea touches.]

## Legal Review (optional)

[Who signs, and by when.] See [the policy](https://example.com/policy) and \`[not a spot]\`.

- [ ] A task, not a spot
`

describe('a template', () => {
  const t = parseTemplate(TEMPLATE, 'idea')

  it('has no problems, and a page block from the text before the first section', () => {
    expect(t.problems).toEqual([])
    expect(t.page).toMatchObject({
      read: ['README.md, docs/adr'],
      write: ['Short sentences. No marketing words.'],
    })
  })

  it('gives each heading 2 as a section, with the id of the kind for a title that it knows', () => {
    expect(t.sections.map(s => [s.id, s.title, s.known, s.optional])).toEqual([
      ['idea', 'The Idea', true, false],
      ['blast-radius', 'Blast Radius', true, false],
      ['t-legal-review', 'Legal Review', false, true],
    ])
    expect(t.sections[0]!.emoji).toBe('💡')
  })

  it('reads the labelled lines of an agent block, also when the tool escaped the tags', () => {
    expect(t.sections[1]!.agent).toEqual({
      read: ['the models and the jobs that the idea names'],
      write: [],
      skip: [],
      questions: [
        {
          ask: 'What does the idea touch?',
          options: ['Screens', 'Data', 'Background jobs'],
          followUp: ['For Data, ask which records change.'],
          skip: [],
        },
        {
          ask: 'Which teams must know?',
          options: [],
          followUp: [],
          skip: ['The idea touches one screen only.'],
        },
      ],
    })
  })

  it('finds the spots with their example text, but no link, code or task box', () => {
    expect(t.sections[0]!.spots).toEqual(['Two or three sentences in the words of the user.'])
    expect(t.sections[1]!.spots).toEqual(['One line for each part that the idea touches.'])
    expect(t.sections[2]!.spots).toEqual(['Who signs, and by when.'])
    expect(t.sections[2]!.agent).toBeUndefined()
  })

  it('lists the necessary sections of the kind that the template does not have', () => {
    expect(t.kept).toEqual(['problem', 'worst-case', 'success', 'scope', 'open-questions'])
  })

  it('reports a label that it does not know, an open block and two sections with one title', () => {
    const bad = parseTemplate(
      '## A\n\n<agent>\nQuestion: Why?\n</agent>\n\n## A\n\n<agent>\nAsk: Why?\n',
      'idea',
    )
    expect(bad.problems).toEqual([
      'line 4: "Question:" is not a label of an agent block; use Read, Ask, Options, Skip when, Follow-up or Write',
      'line 7: the section "A" is in the template two times',
      'line 9: the <agent> block has no </agent>',
    ])
    expect(parseTemplate('## A\n\n<agent>\nOptions: a | b\n</agent>', 'idea').problems).toEqual([
      'line 4: "Options:" must come after an "Ask:" line',
    ])
  })

  it('keeps the letters of each script in the id of a section', () => {
    expect(parseTemplate('## Правовой обзор\n', 'idea').sections[0]!.id).toBe('t-правовой-обзор')
  })
})

describe('the default templates', () => {
  it.each(TEMPLATE_KINDS)('%s has each necessary section, each with an agent block', kind => {
    const t = parseTemplate(defaultTemplate(kind), kind)
    expect(t.problems).toEqual([])
    expect(t.kept).toEqual([])
    expect(t.sections.filter(s => !s.known).map(s => s.title)).toEqual([])
    expect(t.sections.filter(s => !s.agent).map(s => s.title)).toEqual([])
    expect(t.sections.filter(s => !s.spots.length).map(s => s.title)).toEqual([])
  })
})

describe('the template command', () => {
  it('default prints the default template of a kind, and refuses a kind that has none', async () => {
    const r = await run(repo(), ['template', 'default', 'idea'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('## The Idea')
    expect(r.out).toContain('<agent>')
    expect((await run(repo(), ['template', 'default', 'quality'])).code).toBe(2)
  })

  it('save writes the copy, and show prints its sections as JSON', async () => {
    const root = repo()
    const save = await run(root, ['template', 'save', 'idea'], TEMPLATE)
    expect(save.code, save.err).toBe(0)
    expect(readFileSync(join(root, '.skillsaw/templates/idea.md'), 'utf8')).toBe(TEMPLATE)
    const shown = JSON.parse((await run(root, ['template', 'show', 'idea', '--json'])).out)
    expect(shown.sections.map((s: { id: string }) => s.id)).toEqual([
      'idea',
      'blast-radius',
      't-legal-review',
    ])
    expect(shown.kept).toContain('problem')
  })

  it('save tells which sections are new and which are gone', async () => {
    const root = repo()
    await run(root, ['template', 'save', 'idea'], TEMPLATE)
    const again = await run(root, ['template', 'save', 'idea'], '## The Idea\n\n## Budget\n')
    expect(again.out.split('\n')).toEqual([
      'new section: Budget',
      'removed section: Blast Radius',
      'removed section: Legal Review',
      'wrote .skillsaw/templates/idea.md',
    ])
  })

  it('save refuses a template with a problem, and writes nothing', async () => {
    const root = repo()
    const r = await run(root, ['template', 'save', 'idea'], '## A\n\n<agent>\nAsk: Why?\n')
    expect(r.code).toBe(1)
    expect(r.err).toContain('has no </agent>')
    expect(existsSync(join(root, '.skillsaw/templates/idea.md'))).toBe(false)
  })

  it('show prints null with no template, so a skill uses its question bank', async () => {
    const r = await run(repo(), ['template', 'show', 'prd', '--json'])
    expect(r.code).toBe(0)
    expect(r.out).toBe('null')
  })
})

describe('the links of the templates in the config', () => {
  it('docs set --template writes one link for each kind and keeps the others', async () => {
    const root = repo()
    await run(root, [
      'docs',
      'set',
      '--target',
      'linear',
      '--template',
      'prd=https://linear.app/acme/document/prd-1',
    ])
    const set = await run(root, [
      'docs',
      'set',
      '--template',
      'idea=https://linear.app/acme/document/idea-2',
    ])
    expect(set.code).toBe(0)
    expect(config(root).publish).toEqual({
      target: 'linear',
      templates: {
        prd: 'https://linear.app/acme/document/prd-1',
        idea: 'https://linear.app/acme/document/idea-2',
      },
    })
    expect(JSON.parse(set.out).templates.prd).toBe('https://linear.app/acme/document/prd-1')
  })

  it('refuses a kind with no template, a link that is not https, and a value with no kind', async () => {
    const root = repo()
    for (const value of ['quality=https://x.test/a', 'prd=javascript:alert(1)', 'https://x.test/a'])
      expect((await run(root, ['docs', 'set', '--template', value])).code, value).toBe(2)
    expect(existsSync(join(root, '.skillsaw/config.json'))).toBe(false)
  })
})
