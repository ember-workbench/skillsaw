// The word budget of each skill (rules/simplified-technical-english.md, "Brevity").
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const LIMITS = { skill: 1500, reference: 1500, total: 5000 }
// A hash-locked copy of the Switchyard skills (scripts/sync-switchyard.mjs). Not edited here.
const SYNCED = new Set(['switchyard', 'switchyard-design'])

// A word has a letter or a digit: table pipes, rules and bullets do not count, so a table costs no more than prose.
const words = path =>
  readFileSync(path, 'utf8')
    .split(/\s+/)
    .filter(t => /[\p{L}\p{N}]/u.test(t)).length

export function budgetProblems(skillsDir) {
  const problems = []
  for (const name of readdirSync(skillsDir)) {
    const dir = join(skillsDir, name)
    if (SYNCED.has(name) || !existsSync(join(dir, 'SKILL.md'))) continue
    const skill = words(join(dir, 'SKILL.md'))
    let total = skill
    if (skill > LIMITS.skill) problems.push(`${name}/SKILL.md: ${skill} words > ${LIMITS.skill}`)
    const ref = join(dir, 'reference')
    for (const file of existsSync(ref) ? readdirSync(ref).filter(f => f.endsWith('.md')) : []) {
      const n = words(join(ref, file))
      total += n
      if (n > LIMITS.reference)
        problems.push(`${name}/reference/${file}: ${n} words > ${LIMITS.reference}`)
    }
    if (total > LIMITS.total) problems.push(`${name}: ${total} words > ${LIMITS.total}`)
  }
  return problems
}

describe('skill word budget', () => {
  it('keeps each skill in its word budget', () => {
    assert.deepEqual(budgetProblems(join(root, 'skills')), [])
  })

  it('keeps each shared procedure in the word budget of a reference file', () => {
    const dir = join(root, 'procedures')
    const long = readdirSync(dir).filter(f => words(join(dir, f)) > LIMITS.reference)
    assert.deepEqual(long, [])
  })
})
