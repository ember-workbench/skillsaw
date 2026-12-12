import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..')
const MINOR = new Set([
  'a',
  'an',
  'and',
  'as',
  'at',
  'but',
  'by',
  'for',
  'in',
  'of',
  'on',
  'or',
  'the',
  'to',
  'vs',
  'with',
])

// A heading is in Title Case when the first word and each major word start with a capital.
function isTitleCase(heading: string): boolean {
  return heading
    .split(/\s+/)
    .filter(w => /^[a-z]/i.test(w))
    .every((w, i) => /^[A-Z]/.test(w) || (i > 0 && MINOR.has(w)))
}

const PAGES = [
  'assets/idea/template.html',
  'assets/one-pager/template.html',
  'assets/prd/template.html',
  '../../skills/idea/reference/example/index.html',
  '../../skills/prd/reference/example.html',
]

describe('section headings', () => {
  for (const page of PAGES) {
    it(`are Title Case in ${page}`, () => {
      const html = readFileSync(join(ROOT, page), 'utf8')
      const headings = [...html.matchAll(/<h2[^>]*>([^<]+)<\/h2>/g)].map(m => (m[1] ?? '').trim())
      expect(headings.length).toBeGreaterThan(0)
      expect(headings.filter(h => !isTitleCase(h))).toEqual([])
    })
  }
})
