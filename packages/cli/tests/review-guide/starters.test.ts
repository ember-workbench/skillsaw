// The starters of the review-guide skill: review guides that ship with the skill and are not
// active. The skill copies one into a repo, so each one must have the format of
// skills/review-guide/reference/guide-format.md.
import { existsSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { install, payloadDir } from '../../src/core/install'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const DIR = join(ROOT, 'skills/review-guide/starters')
const NAMES = [
  'django-migrations',
  'django-package',
  'django',
  'ember-addon',
  'ember',
  'rails-engine',
  'rails-migrations',
  'rails',
  'react',
]
const SEVERITY = /^(.+) \((Important|Nit)\)$/

/** The `name`, the `paths` and the text of a guide file. */
function guide(file: string) {
  const match = /^---\nname: (.+)\npaths:\n((?: {2}- '.+'\n)*)---\n([\s\S]*)$/.exec(
    readFileSync(file, 'utf8'),
  )
  if (!match) throw new Error(`${file}: no frontmatter with name and paths`)
  const paths = match[2]!.split('\n').flatMap(l => / {2}- '(.+)'/.exec(l)?.[1] ?? [])
  return { name: match[1]!, paths, text: match[3]! }
}

const starters = () =>
  readdirSync(DIR)
    .filter(f => f.endsWith('.md'))
    .sort()

describe('the starters of the review-guide skill', () => {
  it('are the nine guides of the frameworks', () => {
    expect(starters()).toEqual(NAMES.map(n => `${n}.md`))
  })

  it.each(NAMES)('%s has a name equal to its file name, and globs that git reads', name => {
    const g = guide(join(DIR, `${name}.md`))
    expect(g.name).toBe(name)
    expect(g.paths.length).toBeGreaterThan(0)
    // A git pathspec has no brace list: `*.{ts,js}` matches nothing.
    for (const glob of g.paths) expect(glob, glob).not.toMatch(/[{}]|^\/|\s/)
    expect(g.text).toMatch(/^# Review guide: \S/)
  })

  it.each(NAMES)('%s has a known severity on each section heading, or is Tests', name => {
    const { text } = guide(join(DIR, `${name}.md`))
    const headings = text.split('\n').filter(l => l.startsWith('## '))
    expect(headings.length).toBeGreaterThan(2)
    for (const h of headings) {
      const title = h.slice(3)
      if (title !== 'Tests') expect(title, `${name}: ${h}`).toMatch(SEVERITY)
    }
    // A line of a list can end with its own severity. No other word is a severity.
    for (const line of text.split('\n').filter(l => /\([A-Z][a-z]+\)\.?$/.test(l)))
      expect(line, `${name}: ${line}`).toMatch(/ \((Important|Nit)\)\.?$/)
    // The Tests section has no severity on its heading, so each of its lines has one.
    const tests = /\n## Tests\n([\s\S]*?)(?=\n## |$)/.exec(text)?.[1] ?? ''
    for (const item of tests.split(/\n(?=- )/).filter(i => i.startsWith('- ')))
      expect(item.trim(), `${name}: ${item}`).toMatch(/ \((Important|Nit)\)\.$/)
  })

  it.each(NAMES.filter(n => !n.endsWith('-migrations')))('%s ends with the Ethos section', name => {
    const { text } = guide(join(DIR, `${name}.md`))
    expect(
      text
        .split('\n')
        .filter(l => l.startsWith('## '))
        .at(-1),
    ).toBe('## Ethos (Nit)')
  })

  it('has each list directly after `Flag:` or `Do not flag:`, or as plain lines', () => {
    for (const name of NAMES) {
      const { text } = guide(join(DIR, `${name}.md`))
      const labels = text.split('\n').filter(l => /^[A-Z][a-z ]+:$/.test(l))
      for (const l of labels) expect(['Flag:', 'Do not flag:'], `${name}: ${l}`).toContain(l)
      expect(text, name).toMatch(/\nFlag:\n- /)
    }
  })

  it('are in the installer payload, and an install copies them with the skill', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    install(repo)
    for (const name of NAMES) {
      const file = `skills/review-guide/starters/${name}.md`
      expect(existsSync(join(payloadDir(), file)), file).toBe(true)
      for (const to of ['.claude', '.agents']) expect(existsSync(join(repo, to, file))).toBe(true)
    }
    // A starter is not active: no folder of the chain has it.
    expect(existsSync(join(payloadDir(), 'review-guides'))).toBe(false)
    expect(existsSync(join(repo, '.claude/review-guides'))).toBe(false)
  })
})
