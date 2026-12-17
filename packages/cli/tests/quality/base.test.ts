import { execFileSync } from 'node:child_process'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { qualityCommand } from '../../src/commands/quality'
import { resolveBase } from '../../src/quality/git'
import { measure } from '../../src/quality/measure'
import { writeReport } from '../../src/quality/report'
import { table } from '../../src/quality/table'
import { fakeRun, pyRepo, write } from './helpers'

const git = (root: string, ...args: string[]) =>
  execFileSync(
    'git',
    ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args],
    {
      encoding: 'utf8',
    },
  ).trim()

/** A repo on `main` with one commit and a clean work tree. */
function cleanRepo(): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-b-'))
  git(root, 'init', '-q', '-b', 'main')
  writeFileSync(join(root, 'a.py'), 'def a():\n    return 1\n')
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'one')
  return root
}

/** `cleanRepo` with a second commit on `main`, and `master` at the first commit. */
function twoCommits(): { root: string; first: string } {
  const root = cleanRepo()
  const first = git(root, 'rev-parse', 'HEAD')
  git(root, 'branch', 'master')
  writeFileSync(join(root, 'b.py'), 'def b():\n    return 2\n')
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'two')
  return { root, first }
}

describe('resolveBase with no given base', () => {
  it('does not use a ref that is the commit of HEAD when a later candidate gives a diff', () => {
    const { root, first } = twoCommits()
    expect(resolveBase(root, fakeRun(root))).toEqual({ ref: 'master', sha: first })
    expect(measure(root, { run: fakeRun(root) }).files.map(f => f.path)).toEqual(['b.py'])
  })

  it('does not use the configured base when it is the commit of HEAD', () => {
    const { root } = twoCommits()
    expect(resolveBase(root, fakeRun(root), undefined, 'main').ref).toBe('master')
  })

  it('does not use a ref that is ahead of HEAD: its merge base is HEAD', () => {
    const { root, first } = twoCommits()
    git(root, 'checkout', '-q', '-b', 'old', first)
    git(root, 'branch', '-D', 'master')
    expect(resolveBase(root, fakeRun(root))).toMatchObject({ ref: 'main', sha: first })
  })

  it('uses the given base, also when it is the commit of HEAD', () => {
    const { root } = twoCommits()
    expect(resolveBase(root, fakeRun(root), 'main').ref).toBe('main')
  })

  it('uses the first ref when each candidate is the commit of HEAD, for the changes with no commit', () => {
    const root = pyRepo()
    expect(resolveBase(root, fakeRun(root)).ref).toBe('main')
    expect(measure(root, { run: fakeRun(root) }).files.map(f => f.path)).toEqual(['sample.py'])
  })
})

describe('quality measure with nothing to measure', () => {
  it('says that nothing changed and which base it used, with code 0', async () => {
    const root = cleanRepo()
    const out: string[] = []
    const io = { cwd: root, out: (l: string) => out.push(l), err: () => {} }
    expect(await qualityCommand(fakeRun(root)).run(['measure'], io)).toBe(0)
    const sha = git(root, 'rev-parse', '--short=9', 'HEAD')
    expect(out[0]).toBe(`Quality of main against main (${sha})`)
    expect(out.join('\n')).toContain(
      `Nothing changed: no file is different from the base main (${sha}).`,
    )
    expect(out.join('\n')).toContain('The base is the commit of HEAD')
    expect(out.join('\n')).toContain('--base')
    expect(out.join('\n')).not.toContain('Limits broken')
  })
})

describe('a changed source file that no tool reads', () => {
  const root = pyRepo()
  write(root, 'app/card.svelte', '<template>x</template>\n')
  write(root, 'app/view.vue', '<template>x</template>\n')
  write(root, 'notes.txt', 'x\n')
  const m = measure(root, { base: 'main', run: fakeRun(root) })

  it('is in the measurement, and a file that is not source code is not', () => {
    expect(m.noTool).toEqual(['app/card.svelte', 'app/view.vue'])
    expect(m.skipped).toEqual(['README.md', 'app/card.svelte', 'app/view.vue', 'notes.txt'])
    expect(JSON.parse(JSON.stringify(m)).noTool).toEqual(['app/card.svelte', 'app/view.vue'])
  })

  it('is in the table, under a note that says why', () => {
    const lines = table(m)
    const at = lines.indexOf('Not measured: no tool reads this file type (2 files):')
    expect(at).toBeGreaterThan(0)
    expect(lines.slice(at + 1, at + 3)).toEqual(['  app/card.svelte', '  app/view.vue'])
    expect(lines.join('\n')).not.toContain('notes.txt')
  })

  it('is in the report page and in the summary', () => {
    const { path, summary } = writeReport(root, m, undefined, { owner: 'Dev' })
    expect(summary).toContain(
      'Not measured: no tool reads this file type: app/card.svelte, app/view.vue',
    )
    const page = execFileSync('cat', [path], { encoding: 'utf8' })
    expect(page).toContain(
      'No tool reads this file type:</strong> <code>app/card.svelte</code>, <code>app/view.vue</code>',
    )
  })

  it('is not in the table or the summary when there is none', () => {
    const plain = pyRepo()
    const pm = measure(plain, { base: 'main', run: fakeRun(plain) })
    expect(pm.noTool).toEqual([])
    expect(table(pm).join('\n')).not.toContain('no tool reads')
    expect(
      writeReport(plain, pm, undefined, { owner: 'Dev', save: false }).summary.join('\n'),
    ).not.toContain('no tool reads')
  })
})

describe('the line "Limits broken"', () => {
  it('says which limits, with the count of each', () => {
    const root = pyRepo()
    const text = table(measure(root, { base: 'main', run: fakeRun(root) })).join('\n')
    expect(text).toContain('Limits broken: 3 (CQ-CC 1, CQ-PARAM 1, CQ-SIMP 1)')
    expect(text).not.toContain('The table has no number')
  })

  it('says where the count comes from when each value of the table is n/a', () => {
    const root = pyRepo()
    const lines = table(measure(root, { base: 'main', run: fakeRun(root, ['ruff']) }))
    expect(lines.find(l => l.startsWith('sample.py'))).toMatch(/(n\/a\s+){5}/)
    expect(lines).toContain('Limits broken: 1 (CQ-SIMP 1)')
    const at = lines.indexOf('Limits broken: 1 (CQ-SIMP 1)')
    expect(lines[at + 1]).toBe(
      '  The table has no number for these limits: lizard gave no value, and the table has no column for a linter finding.',
    )
    expect(lines[at + 2]).toBe(
      '  Each line below is one broken limit, from the linter or the dependency tool.',
    )
    expect(lines[at + 3]).toBe('  CQ-SIMP sample.py:24 RET505')
  })

  it('has no list when no limit is broken', () => {
    const root = pyRepo()
    write(
      root,
      '.skillsaw/config.json',
      JSON.stringify({ quality: { thresholds: { cc: 12, param: 6 } } }),
    )
    const lines = table(measure(root, { base: 'main', run: fakeRun(root, ['lizard']) }))
    expect(lines).toContain('Limits broken: 0')
  })
})
