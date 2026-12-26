// The `publish` skill writes the section emoji into the heading text of a Notion or Linear
// copy. Its table is a copy of the map in the page styles, so the two must stay the same.
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, it } from 'vitest'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
const read = (path: string) => readFileSync(join(ROOT, path), 'utf8')
const emoji = (css: string) =>
  css
    .trim()
    .split('\\')
    .filter(Boolean)
    .map(hex => String.fromCodePoint(parseInt(hex, 16)))
    .join('')

it('the emoji table of the publish skill agrees with base.css', () => {
  const fromCss: Record<string, string> = {}
  for (const m of read('packages/cli/assets/runtime/base.css').matchAll(
    /((?:#[\w-]+,?)+)\{--tile-emoji:"([^"]+)"\}/g,
  ))
    for (const id of m[1]!.split(',')) fromCss[id.slice(1)] = emoji(m[2]!)

  const fromSkill: Record<string, string> = {}
  for (const m of read('skills/publish/reference/targets.md').matchAll(
    /^\| ((?:`[\w-]+`(?:, )?)+) \| (\S+) \|$/gm,
  ))
    for (const id of m[1]!.split(', ')) fromSkill[id.slice(1, -1)] = m[2]!

  expect(Object.keys(fromSkill).length).toBeGreaterThan(30)
  for (const [id, value] of Object.entries(fromSkill)) expect(fromCss[id], id).toBe(value)
})
