// Claude Code loads each file of `.claude/rules/` in each session, unless the file has `paths`.
// So `rules/` holds only text for all work or for some paths. A text that only a skill reads is
// in `procedures/`. This file checks that, and that each reference finds its file and section.
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
// The language rule is for all text. The Switchyard repo owns its rule (scripts/sync-switchyard.mjs).
const ALWAYS = new Set(['simplified-technical-english.md', 'switchyard-state-machines.md'])

const names = dir => (existsSync(join(root, dir)) ? readdirSync(join(root, dir)) : [])
const markdown = dir =>
  readdirSync(join(root, dir), { recursive: true })
    .filter(f => f.endsWith('.md'))
    .map(f => join(root, dir, f))

const SECTIONS = String.raw`sections? (\d+(?:(?:, | and )\d+)*)`

/** Each section number that `text` cites in the file `name`: "`x.md`, section 2" or "section 2 of `x.md`". */
export function cited(text, name) {
  const flat = text.replace(/\s+/g, ' ')
  const file = '`(?:[./]*(?:rules|procedures)/)?' + name.replace('.', String.raw`\.`) + '`'
  const found = [
    ...flat.matchAll(new RegExp(`${file},? \\(?${SECTIONS}`, 'g')),
    ...flat.matchAll(new RegExp(`${SECTIONS} of ${file}`, 'g')),
  ]
  return found.flatMap(m => m[1].match(/\d+/g))
}

describe('rules and procedures', () => {
  it('has a rule only when it is for all work or gives its paths', () => {
    const loose = names('rules').filter(
      f =>
        !ALWAYS.has(f) &&
        !/^---\npaths:\n {2}- \S/.test(readFileSync(join(root, 'rules', f), 'utf8')),
    )
    assert.deepEqual(loose, [])
  })

  it('resolves each reference to a rule or a procedure, and to its section', () => {
    const home = new Map(
      ['rules', 'procedures'].flatMap(d => names(d).map(f => [f, join(root, d, f)])),
    )
    const problems = []
    for (const path of ['skills', 'agents', 'rules', 'procedures'].flatMap(markdown)) {
      const text = readFileSync(path, 'utf8')
      const at = relative(root, path)
      for (const [, a, b] of text.matchAll(
        /`(?:[./]*(?:rules|procedures)\/([a-z-]+\.md)|(skillsaw-[a-z-]+\.md))`/g,
      ))
        if (!home.has(a ?? b)) problems.push(`${at}: ${a ?? b} does not exist`)
      for (const [name, file] of home) {
        const headings = readFileSync(file, 'utf8')
        for (const n of cited(text, name))
          if (!new RegExp(`^## ${n}\\. `, 'm').test(headings))
            problems.push(`${at}: ${name} has no section ${n}`)
      }
    }
    assert.deepEqual(problems, [])
  })

  it('names the heading, and gives no step number, when a skill cites a different skill', () => {
    const skills = names('skills').filter(d => existsSync(join(root, 'skills', d, 'SKILL.md')))
    const any = '`(' + skills.join('|') + ')`'
    const numbered = new RegExp(
      String.raw`${any}(?: skill)?,? \(?steps? \d|steps? \d[\d., and]*(?: \([^)]*\))? of (?:the )?${any}`,
      'i',
    )
    const problems = ['skills', 'agents', 'procedures'].flatMap(markdown).flatMap(path => {
      const match = numbered.exec(readFileSync(path, 'utf8').replace(/\s+/g, ' '))
      return match ? [`${relative(root, path)}: ${match[0]}`] : []
    })
    assert.deepEqual(problems, [])
  })

  it('cites a heading that the skill or the procedure has', () => {
    const home = new Map([
      ...names('skills').map(d => [d, join(root, 'skills', d, 'SKILL.md')]),
      ...names('procedures').map(f => [f, join(root, 'procedures', f)]),
    ])
    const problems = ['skills', 'agents', 'procedures'].flatMap(markdown).flatMap(path => {
      const flat = readFileSync(path, 'utf8').replace(/\s+/g, ' ')
      return [
        ...[...flat.matchAll(/`([^`\s]+)`, "([^"]+)"/g)].map(m => [m[1], m[2]]),
        ...[...flat.matchAll(/"([^"]+)" of (?:the )?`([^`\s]+)`/g)].map(m => [m[2], m[1]]),
        ...[...flat.matchAll(/`([^`\s]*skillsaw-setup\.md)`, (\w+), step/g)].map(m => [m[1], m[2]]),
      ].flatMap(([ref, heading]) => {
        const file = home.get(ref.split('/').pop())
        if (!file || !existsSync(file)) return []
        const found = readFileSync(file, 'utf8')
          .split('\n')
          .some(l => /^#+ /.test(l) && l.replace(/^#+ (\d+\. )?/, '').startsWith(heading))
        return found ? [] : [`${relative(root, path)}: ${ref} has no heading "${heading}"`]
      })
    })
    assert.deepEqual(problems, [])
  })

  it('gives the path from the file to the procedure at each reference in a skill', () => {
    // `.claude/`, `.agents/` and the plugin all have `skills/` next to `procedures/`, so the path is
    // correct in each install. In the evals, an agent with only a file name looked in `rules/`.
    const any = new RegExp('`([^`\\s]*?)(' + names('procedures').join('|') + ')`', 'g')
    const wrong = [...markdown('skills'), join(root, 'rules/state-machines.md')].flatMap(path =>
      [...readFileSync(path, 'utf8').matchAll(any)]
        .filter(
          ([, dir, name]) => join(dirname(path), dir, name) !== join(root, 'procedures', name),
        )
        .map(([ref]) => `${relative(root, path)}: ${ref}`),
    )
    assert.deepEqual(wrong, [])
  })

  it('tells the agent to read the interview method in each question bank', () => {
    // "The method is in `x.md`" is weak: in the evals, the agent often did not open the file.
    const read = /\bRead `[./]*procedures\/skillsaw-(?:page-)?interviews\.md`/
    const lost = names('skills').filter(d => {
      const bank = join(root, 'skills', d, 'reference/interview.md')
      // The Switchyard repo owns its skills, and they have their own method.
      if (d.startsWith('switchyard') || !existsSync(bank)) return false
      return !read.test(readFileSync(bank, 'utf8'))
    })
    assert.deepEqual(lost, [])
  })

  it('finds a section number on each side of the file name', () => {
    assert.deepEqual(cited('`a.md` (sections 6 and 7), section 11 of\n`a.md`', 'a.md'), [
      '6',
      '7',
      '11',
    ])
    assert.deepEqual(cited('`a.md`, step 2', 'a.md'), [])
  })
})
