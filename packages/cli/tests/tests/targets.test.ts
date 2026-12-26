import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { beforeEach, describe, expect, it } from 'vitest'
import { runEnv, targetName, targetProblems } from '../../src/tests/targets'

describe('targetName', () => {
  it('reads each of the four targets', () => {
    for (const t of ['local', 'test', 'staging', 'production']) expect(targetName(t)).toBe(t)
  })

  it('reads sandbox as staging', () => {
    expect(targetName('sandbox')).toBe('staging')
  })

  it('gives local for no value', () => {
    expect(targetName(undefined)).toBe('local')
  })

  it('refuses a different name', () => {
    expect(() => targetName('prod')).toThrow(/local, test, staging \(or sandbox\) or production/)
  })
})

describe('targetProblems', () => {
  it('accepts a base URL and the name of a variable for each target', () => {
    expect(
      targetProblems({
        local: { baseUrl: 'http://localhost:4200' },
        test: { baseUrl: 'https://test.shelfmark.example', signIn: 'E2E_TEST_SIGN_IN' },
        staging: { baseUrl: 'https://staging.shelfmark.example', signIn: 'E2E_STAGING_SIGN_IN' },
        production: { baseUrl: 'https://shelfmark.example', signIn: 'E2E_PRODUCTION_SIGN_IN' },
      }),
    ).toEqual([])
  })

  it('refuses a target with a different name, and tells the name for sandbox', () => {
    expect(targetProblems({ qa: { baseUrl: 'https://qa.example' } })).toEqual([
      'tests.targets.qa is not a target: use local, test, staging or production',
    ])
    expect(targetProblems({ sandbox: { baseUrl: 'https://s.example' } })[0]).toMatch(
      /tests\.targets\.sandbox: write this target as staging/,
    )
  })

  it('refuses a base URL that is not http(s), or that has a sign-in or a query', () => {
    const bad = (baseUrl: unknown) => targetProblems({ test: { baseUrl } })
    expect(bad('ftp://test.example')[0]).toMatch(/tests\.targets\.test\.baseUrl must be an http/)
    expect(bad(undefined)[0]).toMatch(/baseUrl/)
    expect(bad('https://reader:hunter2@test.example')[0]).toMatch(/must not have a sign-in/)
    expect(bad('https://test.example/?token=abc')[0]).toMatch(/must not have a query/)
  })

  it('never prints the value of a sign-in that is not the name of a variable', () => {
    const problems = targetProblems({
      test: { baseUrl: 'https://test.example', signIn: 'okafor:hunter2' },
    })
    expect(problems).toEqual([
      'tests.targets.test.signIn must be the name of an environment variable, such as E2E_TEST_SIGN_IN; never a secret value',
    ])
  })

  it('refuses each other key, so a target has no place for a secret', () => {
    expect(
      targetProblems({ test: { baseUrl: 'https://test.example', password: 'hunter2' } }),
    ).toEqual(['tests.targets.test.password is not a key: use baseUrl and signIn'])
  })
})

describe('runEnv', () => {
  let root: string
  beforeEach(() => {
    root = mkdtempSync(join(tmpdir(), 'sk-targets-'))
    mkdirSync(join(root, '.skillsaw'))
  })
  const config = (tests: unknown) =>
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ tests }))

  it('gives E2E_TARGET for local with no targets in the config', () => {
    config({})
    expect(runEnv(root, 'local', {})).toEqual({ E2E_TARGET: 'local' })
  })

  it('refuses a remote target that the config does not have', () => {
    config({ targets: { local: { baseUrl: 'http://localhost:4200' } } })
    expect(() => runEnv(root, 'staging', {})).toThrow(/tests\.targets\.staging/)
  })

  it('refuses a remote target whose sign-in variable is not set, and names the variable', () => {
    config({ targets: { test: { baseUrl: 'https://test.example', signIn: 'E2E_TEST_SIGN_IN' } } })
    expect(() => runEnv(root, 'test', {})).toThrow(/E2E_TEST_SIGN_IN is not set/)
    expect(runEnv(root, 'test', { E2E_TEST_SIGN_IN: 'okafor:hunter2' })).toEqual({
      E2E_TARGET: 'test',
    })
  })

  it('refuses a config with a target problem', () => {
    config({ targets: { test: { baseUrl: 'https://test.example', signIn: 'a b' } } })
    expect(() => runEnv(root, 'test', {})).toThrow(/never a secret value/)
  })
})
