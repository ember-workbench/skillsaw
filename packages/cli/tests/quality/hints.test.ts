import { mkdirSync, mkdtempSync, readdirSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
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

const GUIDE = `---
name: scripts
paths:
  - '*.py'
  - 'docs/**'
---

# Review guide: Scripts

## Arguments (Important)

Text of the section that the hint must not print.

## Tests
`

describe('hints with review guides', () => {
  function repo() {
    const root = pyRepo()
    write(root, '.claude/review-guides/scripts.md', GUIDE)
    write(root, 'docs/a.txt', 'x\n')
    write(root, 'lib/REVIEW.md', '# Lib\n\n## Imports (Nit)\n')
    write(root, 'lib/b.txt', 'x\n')
    write(root, 'other/c.txt', 'x\n')
    return root
  }

  it('names the guide of a file after the structure hints: name, level, path and sections', () => {
    const root = repo()
    const text = hints(root, ['sample.py'], fakeRun(root))
    expect(text.split('\n').slice(-7)).toEqual([
      '',
      'Review guides (advisory) of the files that you just changed:',
      'sample.py',
      '  scripts (repo): .claude/review-guides/scripts.md',
      '    Arguments (Important)',
      '    Tests',
      'Read each guide before you change more code of its area.',
    ])
    expect(text.indexOf('Structure hints')).toBe(0)
    expect(text).not.toContain('Text of the section')
  })

  it('names a guide for a file with no structure hint, in each language and for a test file', () => {
    const root = repo()
    write(root, 'test_sample.py', 'def test_a():\n    assert True\n')
    const text = hints(root, ['docs/a.txt', 'lib/b.txt', 'test_sample.py'], fakeRun(root, []))
    expect(text.split('\n')).toEqual([
      'Review guides (advisory) of the files that you just changed:',
      'docs/a.txt',
      '  scripts (repo): .claude/review-guides/scripts.md',
      '    Arguments (Important)',
      '    Tests',
      'lib/b.txt',
      '  lib (repo): lib/REVIEW.md',
      '    Imports (Nit)',
      'test_sample.py',
      '  scripts (repo): .claude/review-guides/scripts.md',
      '    Arguments (Important)',
      '    Tests',
      'Read each guide before you change more code of its area.',
    ])
  })

  it('prints nothing for a file with no guide and no structure hint', () => {
    const root = repo()
    expect(hints(root, ['other/c.txt', 'README.md'], fakeRun(root))).toBe('')
    expect(
      hints(root, ['other/c.txt', '/etc/hosts', '../x.py', 'docs/absent.txt'], fakeRun(root)),
    ).toBe('')
  })

  it('names no guide for a file that git ignores', () => {
    const root = repo()
    write(root, '.gitignore', 'docs/built.txt\n')
    write(root, 'docs/built.txt', 'x\n')
    expect(hints(root, ['docs/built.txt'], fakeRun(root))).toBe('')
  })

  it('reads the guides of the user and of the plugin', () => {
    const root = pyRepo()
    const home = mkdtempSync(join(tmpdir(), 'skillsaw-home-'))
    write(home, '.claude/review-guides/mine.md', GUIDE.replace('scripts', 'mine'))
    const text = hints(root, ['README.md'], fakeRun(root), { home })
    expect(text).toBe('')
    write(root, 'docs/a.txt', 'x\n')
    expect(hints(root, ['docs/a.txt'], fakeRun(root), { home })).toContain(
      '  mine (user): ~/.claude/review-guides/mine.md',
    )
    expect(hints(root, ['docs/a.txt'], fakeRun(root), { plugin: join(home, '.claude') })).toContain(
      `  mine (plugin): ${join(home, '.claude/review-guides/mine.md')}`,
    )
  })

  it('gives the structure hints when a guide is not readable', () => {
    const root = pyRepo()
    mkdirSync(join(root, '.claude/review-guides/broken.md'), { recursive: true })
    expect(hints(root, ['sample.py'], fakeRun(root))).toContain('sample.py:8 CQ-CC')
  })
})

describe('hookOutput with review guides', () => {
  const context = (out: string): string =>
    out ? JSON.parse(out).hookSpecificOutput.additionalContext : ''
  const event = (root: string, file: string, session?: string) =>
    JSON.stringify({ session_id: session, tool_input: { file_path: join(root, file) } })

  function repo() {
    const root = pyRepo()
    write(root, '.claude/review-guides/scripts.md', GUIDE)
    write(root, 'docs/a.txt', 'x\n')
    write(root, 'docs/b.txt', 'x\n')
    return { root, state: mkdtempSync(join(tmpdir(), 'skillsaw-state-')) }
  }

  it('names a guide one time for each session, with a state folder', () => {
    const { root, state } = repo()
    const run = fakeRun(root)
    const first = context(hookOutput(event(root, 'docs/a.txt', 's1'), root, run, { state }))
    expect(first).toContain('  scripts (repo): .claude/review-guides/scripts.md')
    expect(first).toContain('    Arguments (Important)')
    // The same file, and a second file of the same area.
    expect(hookOutput(event(root, 'docs/a.txt', 's1'), root, run, { state })).toBe('')
    expect(hookOutput(event(root, 'docs/b.txt', 's1'), root, run, { state })).toBe('')
    // The structure hints stay.
    const code = context(hookOutput(event(root, 'sample.py', 's1'), root, run, { state }))
    expect(code).toContain('sample.py:8 CQ-CC')
    expect(code).not.toContain('Review guides')
    // A new session gets the guide again.
    expect(context(hookOutput(event(root, 'docs/b.txt', 's2'), root, run, { state }))).toContain(
      'scripts (repo)',
    )
  })

  it('keeps the sessions of two repos apart, and a session id is never a path', () => {
    const a = repo()
    const b = repo()
    const id = '../../escape'
    const places = { state: a.state }
    expect(hookOutput(event(a.root, 'docs/a.txt', id), a.root, fakeRun(a.root), places)).not.toBe(
      '',
    )
    expect(hookOutput(event(b.root, 'docs/a.txt', id), b.root, fakeRun(b.root), places)).not.toBe(
      '',
    )
    const names = readdirSync(a.state)
    expect(names).toHaveLength(2)
    for (const n of names) expect(n).toMatch(/^[0-9a-f]{32}\.json$/)
    expect(readdirSync(dirname(a.state)).filter(n => n === 'escape')).toEqual([])
  })

  it('gives a short block each time, with no session id or no state folder', () => {
    const { root, state } = repo()
    const run = fakeRun(root)
    const short = [
      'Review guides (advisory) of the files that you just changed:',
      'docs/a.txt',
      '  scripts (repo): .claude/review-guides/scripts.md',
      'Read each guide before you change more code of its area.',
    ].join('\n')
    for (const places of [{ state }, {}]) {
      const session = 'state' in places ? undefined : 's1'
      for (let i = 0; i < 2; i++)
        expect(context(hookOutput(event(root, 'docs/a.txt', session), root, run, places))).toBe(
          short,
        )
    }
  })

  it('gives the short block when it cannot write the state', () => {
    const { root } = repo()
    const state = join(root, 'README.md', 'no-folder')
    const out = context(hookOutput(event(root, 'docs/a.txt', 's1'), root, fakeRun(root), { state }))
    expect(out).toContain('  scripts (repo): .claude/review-guides/scripts.md')
    expect(out).not.toContain('Arguments')
  })
})
