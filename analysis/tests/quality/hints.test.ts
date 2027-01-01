import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { describe, expect, it } from 'vitest'
import { hints, hookOutput } from '../../src/quality/hints'
import type { Run } from '../../src/quality/run'
import { fakeRun, fixture, pyRepo, repoOf, write } from './helpers'

/** `fakeRun`, with the findings of sample.py given for a different file. */
const runFor =
  (root: string, file: string): Run =>
  (cmd, args, opts) => {
    const r = fakeRun(root)(cmd, args, opts)
    return r && cmd !== 'git' ? { ...r, stdout: r.stdout.replaceAll('sample.py', file) } : r
  }

describe('hints', () => {
  const root = pyRepo()
  const run = fakeRun(root)

  it('gives the findings on the changed lines of a file', async () => {
    const text = await hints(root, ['sample.py'], run)
    expect(text).toContain('Structure hints (advisory)')
    expect(text).toContain('sample.py:8 CQ-CC tangled: CC 12 > 10')
    expect(text).toContain('sample.py:8 CQ-PARAM tangled: parameters 6 > 5')
    expect(text).toContain(
      'sample.py:24 CQ-SIMP RET505 Unnecessary `else` after `return` statement',
    )
  })

  it('gives no hint for the parameters of a route handler, and keeps the other hints', async () => {
    const api = pyRepo()
    const lines = readFileSync(join(api, 'sample.py'), 'utf8').split('\n')
    lines[6] = '@router.get("/x")'
    write(api, 'sample.py', lines.join('\n'))
    const text = await hints(api, ['sample.py'], fakeRun(api))
    expect(text).not.toContain('CQ-PARAM')
    expect(text).toContain('sample.py:8 CQ-CC tangled: CC 12 > 10')
  })

  it('gives no hint for a function that the edit did not touch', async () => {
    // `tangled` is over its limits at the base too. The edit is in `simple`, above it.
    const text = fixture('src/sample.py')
    const edited = text.replace('def simple(a)', 'def simple(b)')
    expect(edited).not.toBe(text)
    const api = repoOf({ 'sample.py': text }, { 'sample.py': edited })
    expect(await hints(api, ['sample.py'], fakeRun(api))).toBe('')
  })

  it('accepts an absolute path', async () => {
    expect(await hints(root, [join(root, 'sample.py')], run)).toContain('sample.py:8 CQ-CC')
  })

  it('ignores a file outside the repo, a file that is absent and a language that it does not know', async () => {
    expect(await hints(root, ['nope.py', 'README.md'], run)).toBe('')
    // The file outside is there and has findings, so only the check of the path can hide them.
    const outside = join(mkdtempSync(join(tmpdir(), 'skillsaw-outside-')), 'sample.py')
    writeFileSync(outside, fixture('src/sample.py'))
    const path = relative(root, outside)
    expect(await hints(root, [outside, path], runFor(root, path))).toBe('')
  })

  it('ignores a test file', async () => {
    // The same code gives hints with a name that is not the name of a test.
    for (const file of ['test_sample.py', 'best_sample.py'])
      write(root, file, fixture('src/sample.py'))
    const of = (file: string) => hints(root, [file], runFor(root, file))
    expect(await of('best_sample.py')).toContain('best_sample.py:8 CQ-CC')
    expect(await of('test_sample.py')).toBe('')
  })

  it('gives nothing when the tools are absent', async () => {
    expect(await hints(root, ['sample.py'], fakeRun(root, []))).toBe('')
  })
})

describe('hookOutput', () => {
  const root = pyRepo()
  const run = fakeRun(root)

  it('reads a PostToolUse event and gives the additionalContext JSON', async () => {
    const event = JSON.stringify({
      hook_event_name: 'PostToolUse',
      tool_name: 'Edit',
      tool_input: { file_path: join(root, 'sample.py') },
    })
    const out = JSON.parse(await hookOutput(event, root, run))
    expect(out.hookSpecificOutput.hookEventName).toBe('PostToolUse')
    expect(out.hookSpecificOutput.additionalContext).toContain('sample.py:8 CQ-CC')
  })

  it('gives no output for an event that it cannot read, or with no hint', async () => {
    expect(await hookOutput('not json', root, run)).toBe('')
    expect(await hookOutput('{}', root, run)).toBe('')
    expect(
      await hookOutput(
        JSON.stringify({ tool_input: { file_path: join(root, 'helper.py') } }),
        root,
        run,
      ),
    ).toBe('')
  })

  it('fails open when a tool throws', async () => {
    const event = JSON.stringify({ tool_input: { file_path: join(root, 'sample.py') } })
    expect(
      await hookOutput(event, root, () => {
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

  it('names the guide of a file after the structure hints: name, level, path and sections', async () => {
    const root = repo()
    const text = await hints(root, ['sample.py'], fakeRun(root))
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

  it('names a guide for a file with no structure hint, in each language and for a test file', async () => {
    const root = repo()
    write(root, 'test_sample.py', 'def test_a():\n    assert True\n')
    const text = await hints(root, ['docs/a.txt', 'lib/b.txt', 'test_sample.py'], fakeRun(root, []))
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

  it('prints nothing for a file with no guide and no structure hint', async () => {
    const root = repo()
    expect(await hints(root, ['other/c.txt', 'README.md'], fakeRun(root))).toBe('')
    expect(
      await hints(root, ['other/c.txt', '/etc/hosts', '../x.py', 'docs/absent.txt'], fakeRun(root)),
    ).toBe('')
  })

  it('names no guide for a file that git ignores', async () => {
    const root = repo()
    write(root, '.gitignore', 'docs/built.txt\n')
    write(root, 'docs/built.txt', 'x\n')
    expect(await hints(root, ['docs/built.txt'], fakeRun(root))).toBe('')
  })

  it('reads the guides of the user and of the plugin', async () => {
    const root = pyRepo()
    const home = mkdtempSync(join(tmpdir(), 'skillsaw-home-'))
    write(home, '.claude/review-guides/mine.md', GUIDE.replace('scripts', 'mine'))
    const text = await hints(root, ['README.md'], fakeRun(root), { home })
    expect(text).toBe('')
    write(root, 'docs/a.txt', 'x\n')
    expect(await hints(root, ['docs/a.txt'], fakeRun(root), { home })).toContain(
      '  mine (user): ~/.claude/review-guides/mine.md',
    )
    expect(
      await hints(root, ['docs/a.txt'], fakeRun(root), { plugin: join(home, '.claude') }),
    ).toContain(`  mine (plugin): ${join(home, '.claude/review-guides/mine.md')}`)
  })

  it('gives the structure hints when a guide is not readable', async () => {
    const root = pyRepo()
    mkdirSync(join(root, '.claude/review-guides/broken.md'), { recursive: true })
    expect(await hints(root, ['sample.py'], fakeRun(root))).toContain('sample.py:8 CQ-CC')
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

  it('names a guide one time for each session, with a state folder', async () => {
    const { root, state } = repo()
    const run = fakeRun(root)
    const first = context(await hookOutput(event(root, 'docs/a.txt', 's1'), root, run, { state }))
    expect(first).toContain('  scripts (repo): .claude/review-guides/scripts.md')
    expect(first).toContain('    Arguments (Important)')
    // The same file, and a second file of the same area.
    expect(await hookOutput(event(root, 'docs/a.txt', 's1'), root, run, { state })).toBe('')
    expect(await hookOutput(event(root, 'docs/b.txt', 's1'), root, run, { state })).toBe('')
    // The structure hints stay.
    const code = context(await hookOutput(event(root, 'sample.py', 's1'), root, run, { state }))
    expect(code).toContain('sample.py:8 CQ-CC')
    expect(code).not.toContain('Review guides')
    // A new session gets the guide again.
    expect(
      context(await hookOutput(event(root, 'docs/b.txt', 's2'), root, run, { state })),
    ).toContain('scripts (repo)')
  })

  it('keeps the sessions of two repos apart, and a session id is never a path', async () => {
    const a = repo()
    const b = repo()
    const id = '../../escape'
    const places = { state: a.state }
    expect(
      await hookOutput(event(a.root, 'docs/a.txt', id), a.root, fakeRun(a.root), places),
    ).not.toBe('')
    expect(
      await hookOutput(event(b.root, 'docs/a.txt', id), b.root, fakeRun(b.root), places),
    ).not.toBe('')
    const names = readdirSync(a.state)
    expect(names).toHaveLength(2)
    for (const n of names) expect(n).toMatch(/^[0-9a-f]{32}\.json$/)
    expect(readdirSync(dirname(a.state)).filter(n => n === 'escape')).toEqual([])
  })

  it('gives a short block each time, with no session id or no state folder', async () => {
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
        expect(
          context(await hookOutput(event(root, 'docs/a.txt', session), root, run, places)),
        ).toBe(short)
    }
  })

  it('names a guide again in the next edit when the hook stopped before its answer', async () => {
    const { root } = repo()
    const state = join(root, 'state')
    const run = fakeRun(root)
    // The first hook never ends: its linter does not answer.
    void hookOutput(event(root, 'sample.py', 's1'), root, run, {
      state,
      start: () => new Promise(() => {}),
    })
    await new Promise(done => setTimeout(done, 300))
    const next = await hookOutput(event(root, 'sample.py', 's1'), root, run, { state })
    expect(context(next)).toContain('Arguments (Important)')
  })

  it('gives the short block when it cannot write the state', async () => {
    const { root } = repo()
    const state = join(root, 'README.md', 'no-folder')
    const out = context(
      await hookOutput(event(root, 'docs/a.txt', 's1'), root, fakeRun(root), { state }),
    )
    expect(out).toContain('  scripts (repo): .claude/review-guides/scripts.md')
    expect(out).not.toContain('Arguments')
  })
})
