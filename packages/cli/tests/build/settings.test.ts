import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { agentSettings } from '../../src/build/settings'
import { command } from '../../src/commands/agents'

const CONFIG = '.skillsaw/config.json'
function repo(config?: unknown) {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-agents-'))
  mkdirSync(join(root, '.skillsaw'))
  if (config) writeFileSync(join(root, CONFIG), JSON.stringify(config))
  return root
}
const read = (root: string) => JSON.parse(readFileSync(join(root, CONFIG), 'utf8')) as object
function run(root: string, ...argv: string[]) {
  const out: string[] = []
  const code = command.run(argv, { cwd: root, out: l => void out.push(l), err: () => {} })
  return { code, json: () => JSON.parse(out.join('\n')) as unknown }
}

describe('agentSettings', () => {
  it('has a limit of 3 and no model by default', () => {
    expect(agentSettings({})).toEqual({ parallel: 3, models: {} })
  })

  it('refuses a bad limit, role or model, and names the key', () => {
    for (const parallel of [0, 9, 1.5, '3', null])
      expect(() => agentSettings({ build: { parallel } })).toThrow(/build\.parallel must be/)
    expect(() => agentSettings({ models: { plan: 'x' } })).toThrow(/models\.plan is not a role/)
    for (const build of ['', 'a b', '--yes', 7])
      expect(() => agentSettings({ models: { build } })).toThrow(/models\.build must be/)
    expect(() => agentSettings({ models: [] })).toThrow(/models must be an object/)
  })
})

describe('the agents command', () => {
  it('writes the flags that it gets, and keeps the other keys', () => {
    const root = repo({ polish: { level: 'high' }, models: { review: 'opus' } })
    const r = run(root, 'set', '--parallel', '2', '--build', 'sonnet')
    expect(r.json()).toEqual({ parallel: 2, models: { review: 'opus', build: 'sonnet' } })
    expect(read(root)).toEqual({
      polish: { level: 'high' },
      build: { parallel: 2 },
      models: { review: 'opus', build: 'sonnet' },
    })
  })

  it('removes the model of a role with "session"', () => {
    const root = repo({ models: { review: 'opus', build: 'sonnet' } })
    run(root, 'set', '--review', 'session')
    expect(read(root)).toEqual({ models: { build: 'sonnet' } })
  })

  it('writes nothing for a bad value, and shows the defaults with no config', () => {
    const root = repo()
    expect(() => run(root, 'set', '--parallel', '20')).toThrow(/from 1 to 8/)
    expect(() => run(root, 'set', '--parallel', 'two')).toThrow(/--parallel must be a number/)
    expect(() => run(root, 'set', '--build', 'a b')).toThrow(/models\.build/)
    expect(() => run(root, 'set')).toThrow(/one flag or more/)
    expect(() => run(root, 'edit')).toThrow(/use `agents show`/)
    expect(existsSync(join(root, CONFIG))).toBe(false)
    expect(run(root, 'show').json()).toEqual({ parallel: 3, models: {} })
  })
})
