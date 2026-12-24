import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { capture, type Driver } from '../../src/walkthrough/capture'
import { parseSteps } from '../../src/walkthrough/steps'

describe('the message of a step that failed', () => {
  it('has no part of a secret that starts with a different secret', async () => {
    const fill = (env: string) => ({ fill: { label: env }, value: { env } })
    const actions = [{ goto: '/' }, fill('A'), fill('B'), { click: { text: 'Go' } }]
    const file = parseSteps(
      JSON.stringify({ audience: 'qa', steps: [{ id: 'a', title: 'A', actions }] }),
    )
    const driver: Driver = {
      act: async a => {
        if (a.kind === 'click') throw new Error('typed hunter2-long and hunter2')
      },
      shot: async () => undefined,
      close: async () => undefined,
    }
    const opts = {
      dir: mkdtempSync(join(tmpdir(), 'skillsaw-wt-steps-')),
      baseUrl: 'http://localhost:4000',
      accent: '#000000',
      env: { A: 'hunter2', B: 'hunter2-long' },
      log: () => {},
    }
    await expect(capture(file, driver, opts)).rejects.toThrow('typed *** and ***')
  })
})
