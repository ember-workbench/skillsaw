// The check of the format of a review guide that ships with skillsaw: a starter, or an active guide.
// skills/review-guide/reference/guide-format.md is the definition.
import { readFileSync } from 'node:fs'
import { expect } from 'vitest'

const SEVERITY = /^(.+) \((Important|Nit)\)$/

/** The `name`, the `paths` and the text of a guide file. */
export function readGuide(file: string) {
  const match =
    /^---\nname: (.+)\n(?:needs: \S+\n)?paths:\n((?: {2}- '.+'\n)*)---\n([\s\S]*)$/.exec(
      readFileSync(file, 'utf8'),
    )
  if (!match) throw new Error(`${file}: no frontmatter with name and paths`)
  const paths = match[2]!.split('\n').flatMap(l => / {2}- '(.+)'/.exec(l)?.[1] ?? [])
  return { name: match[1]!, paths, text: match[3]! }
}

/** Checks the frontmatter, the severity of each section and the lists. Gives the `##` headings. */
export function checkGuide(file: string, name: string): { headings: string[] } {
  const g = readGuide(file)
  expect(g.name).toBe(name)
  expect(g.paths.length).toBeGreaterThan(0)
  // A git pathspec has no brace list: `*.{ts,js}` matches nothing.
  for (const glob of g.paths) expect(glob, glob).not.toMatch(/[{}]|^\/|\s/)
  expect(g.text).toMatch(/^# Review guide: \S/)
  const lines = g.text.split('\n')
  const headings = lines.filter(l => l.startsWith('## ')).map(l => l.slice(3))
  for (const h of headings) if (h !== 'Tests') expect(h, `${name}: ${h}`).toMatch(SEVERITY)
  // A line of a list can end with its own severity. No other word is a severity.
  for (const line of lines.filter(l => /\([A-Z][a-z]+\)\.?$/.test(l)))
    expect(line, `${name}: ${line}`).toMatch(/ \((Important|Nit)\)\.?$/)
  // The Tests section has no severity on its heading, so each of its lines has one.
  const tests = /\n## Tests\n([\s\S]*?)(?=\n## |$)/.exec(g.text)?.[1] ?? ''
  for (const item of tests.split(/\n(?=- )/).filter(i => i.startsWith('- ')))
    expect(item.trim(), `${name}: ${item}`).toMatch(/ \((Important|Nit)\)\.$/)
  // Each list is directly after `Flag:` or `Do not flag:`, or has plain lines.
  for (const l of lines.filter(l => /^[A-Z][a-z ]+:$/.test(l)))
    expect(['Flag:', 'Do not flag:'], `${name}: ${l}`).toContain(l)
  expect(g.text, name).toMatch(/\nFlag:\n- /)
  return { headings }
}
