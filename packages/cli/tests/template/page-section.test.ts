import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'

async function run(cwd: string, argv: string[]) {
  const lines: string[] = []
  const io = { cwd, out: (l: string) => lines.push(l), err: (l: string) => lines.push(l) }
  await main(argv, io)
  return lines
}

const NEW: Record<string, string[]> = {
  idea: ['idea', 'new', 'export', '--title', 'Billing export', '--owner', 'Ann'],
  prd: ['prd', 'new', 'export', '--title', 'Billing export', '--owner', 'Ann'],
  adr: ['adr', 'new', 'export-queue', '--title', 'Export Jobs Run on the Queue', '--owner', 'Ann'],
  'one-pager': ['one-pager', 'new', 'export', '--title', 'billing export', '--owner', 'Ann'],
  bug: ['bug', 'new', 'export-fails', '--title', 'Export fails', '--reporter', 'Ann'],
}
const SECTION =
  '<section id="t-legal-review" data-template>\n  <h2>Legal Review</h2>\n  <p>Ann signs before the release.</p>\n</section>\n\n'

describe('a section that comes from a template', () => {
  it.each(Object.keys(NEW))('gives no new problem in the check of %s', async kind => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-page-section-'))
    const made = (await run(root, NEW[kind]!)).join('\n')
    const file = join(root, /\S+index\.html/.exec(made)![0])
    const before = await run(root, [kind, 'check', file])
    const text = readFileSync(file, 'utf8')
    const at = text.indexOf('<section id="changelog"')
    expect(at).toBeGreaterThan(0)
    writeFileSync(file, text.slice(0, at) + SECTION + text.slice(at))
    expect(await run(root, [kind, 'check', file])).toEqual(before)
  })
})
