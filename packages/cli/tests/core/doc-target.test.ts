import { mkdtempSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const code = await main(argv, { cwd, out: l => out.push(l), err: () => {} })
  return { code, out: out.join('\n') }
}
const repo = () => mkdtempSync(join(tmpdir(), 'skillsaw-target-'))
const config = (root: string) =>
  JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8'))

describe('the doc target', () => {
  it('is claude with no config', async () => {
    expect(JSON.parse((await run(repo(), 'docs', 'show')).out).target).toBe('claude')
  })

  it('docs set --target writes one target and its place, and docs show prints them', async () => {
    const root = repo()
    const set = await run(
      root,
      'docs',
      'set',
      '--target',
      'notion',
      '--place',
      'https://www.notion.so/acme/Specs-1a2b',
    )
    expect(set.code).toBe(0)
    expect(config(root).publish).toEqual({
      target: 'notion',
      place: 'https://www.notion.so/acme/Specs-1a2b',
    })
    expect(JSON.parse(set.out)).toMatchObject({
      target: 'notion',
      place: 'https://www.notion.so/acme/Specs-1a2b',
      prd: 'docs/prd',
    })
  })

  it('accepts claude, lumberyard, notion and linear, and refuses each other name', async () => {
    for (const t of ['claude', 'lumberyard', 'notion', 'linear'])
      expect((await run(repo(), 'docs', 'set', '--target', t)).code).toBe(0)
    expect((await run(repo(), 'docs', 'set', '--target', 'confluence')).code).toBe(2)
  })

  it('refuses a place that is not an https URL, and keeps the file as it was', async () => {
    const root = repo()
    await run(root, 'docs', 'set', '--target', 'linear')
    expect((await run(root, 'docs', 'set', '--place', 'javascript:alert(1)')).code).toBe(2)
    expect(config(root).publish).toEqual({ target: 'linear' })
  })
})

describe('the task target', () => {
  it('tracker set accepts kiln', async () => {
    expect((await run(repo(), 'tracker', 'set', '--kind', 'kiln')).code).toBe(0)
  })
})
