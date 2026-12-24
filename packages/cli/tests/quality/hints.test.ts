import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hints, hookOutput } from '../../src/quality/hints'
import { fakeRun, pyRepo, write } from './helpers'

describe('hints', () => {
  const root = pyRepo()
  const run = fakeRun(root)

  it('gives the findings on the changed lines of a file', () => {
    const text = hints(root, ['sample.py'], run)
    expect(text).toContain('Structure hints (advisory)')
    expect(text).toContain('sample.py:8 CQ-CC tangled: CC 12 > 10')
    expect(text).toContain('sample.py:8 CQ-PARAM tangled: parameters 6 > 5')
    expect(text).toContain(
      'sample.py:24 CQ-SIMP RET505 Unnecessary `else` after `return` statement',
    )
  })

  it('gives no hint for the parameters of a route handler, and keeps the other hints', () => {
    const api = pyRepo()
    const lines = readFileSync(join(api, 'sample.py'), 'utf8').split('\n')
    lines[6] = '@router.get("/x")'
    write(api, 'sample.py', lines.join('\n'))
    const text = hints(api, ['sample.py'], fakeRun(api))
    expect(text).not.toContain('CQ-PARAM')
    expect(text).toContain('sample.py:8 CQ-CC tangled: CC 12 > 10')
  })

  it('gives no hint for a function that the edit did not touch', () => {
    expect(hints(root, ['helper.py'], run)).toBe('')
  })

  it('accepts an absolute path', () => {
    expect(hints(root, [join(root, 'sample.py')], run)).toContain('sample.py:8 CQ-CC')
  })

  it('ignores a file outside the repo, a file that is absent and a language that it does not know', () => {
    expect(hints(root, ['/etc/hosts', '../x.py', 'nope.py', 'README.md'], run)).toBe('')
  })

  it('ignores a test file', () => {
    write(root, 'test_sample.py', 'def test_a():\n    assert True\n')
    expect(hints(root, ['test_sample.py'], run)).toBe('')
  })

  it('gives nothing when the tools are absent', () => {
    expect(hints(root, ['sample.py'], fakeRun(root, []))).toBe('')
  })
})

describe('hookOutput', () => {
  const root = pyRepo()
  const run = fakeRun(root)

  it('reads a PostToolUse event and gives the additionalContext JSON', () => {
    const event = JSON.stringify({
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      tool_input: { file_path: join(root, 'sample.py') },
    })
    const out = JSON.parse(hookOutput(event, root, run))
    expect(out.hookSpecificOutput.hookEventName).toBe('PostToolUse')
    expect(out.hookSpecificOutput.additionalContext).toContain('sample.py:8 CQ-CC')
  })

  it('gives no output for an event that it cannot read, or with no hint', () => {
    expect(hookOutput('not json', root, run)).toBe('')
    expect(hookOutput('{}', root, run)).toBe('')
    expect(
      hookOutput(JSON.stringify({ tool_input: { file_path: join(root, 'helper.py') } }), root, run),
    ).toBe('')
  })

  it('fails open when a tool throws', () => {
    const event = JSON.stringify({ tool_input: { file_path: join(root, 'sample.py') } })
    expect(
      hookOutput(event, root, () => {
        throw new Error('boom')
      }),
    ).toBe('')
  })
})
