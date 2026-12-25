import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { parseDeployArgs } from '../../src/commands/deploy'

/** A repo folder with the given files. */
function repo(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'commands-'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, { cwd, out: l => out.push(l), err: l => err.push(l) })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

describe('the flags of a command', () => {
  it('takes a word such as constructor as the target of a deploy', () => {
    expect(parseDeployArgs('check', ['constructor', '--ci'])).toMatchObject({
      target: 'constructor',
      ci: true,
    })
  })

  it.each(['constructor', 'toString', '__proto__'])(
    'refuses the deploy target %s when the config does not have it',
    async target => {
      const steps = [{ id: 's', title: 'S', run: 'true' }]
      const config = { deploy: { owner: 'joe', targets: { app: { steps } } } }
      const root = repo({ '.skillsaw/config.json': JSON.stringify(config) })
      for (const action of ['show', 'check', 'run', 'release']) {
        const r = await run(root, 'deploy', action, target)
        expect(r.err).toContain(`deploy has no target ${target}; the targets are app`)
        expect(r.code).toBe(3)
      }
    },
  )

  it('reads the design of `e2e verify --design=PATH`, as with a space', async () => {
    const root = repo({ 'r.json': '{"config":{},"suites":[]}' })
    const spaced = await run(root, 'e2e', 'verify', '--report', 'r.json', '--design', 'no-page')
    expect(spaced.err).toContain('no-page')
    const equals = await run(root, 'e2e', 'verify', '--report=r.json', '--design=no-page')
    expect(equals).toEqual(spaced)
  })
})
