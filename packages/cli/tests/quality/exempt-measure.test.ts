import { execFileSync } from 'node:child_process'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { measure } from '../../src/quality/measure'
import { exemptSection } from '../../src/quality/report-page'
import { realRun, type Run } from '../../src/quality/run'
import { table } from '../../src/quality/table'
import { write } from './helpers'

const git = (root: string, ...args: string[]) =>
  execFileSync('git', ['-C', root, '-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args])

const VIEWS = `class View:
    def get(self, request, a, b, *args, **kwargs):
        return 1


# skillsaw-exempt CQ-PARAM: The task queue calls it with these arguments
def task(a, b, c, d, e, f, g, h, i, j):
    return 1


def on_save(sender, instance, created, **kwargs):
    return 1


# skillsaw-exempt CQ-PARAM
def wide(a, b, c, d, e, f, g, h, i, j):
    return 1
`

const row = (param: number, name: string, from: number) =>
  `       2      1     12      ${param}       2     0 ${name}@${from}-${from + 1}@views.py\n`
const LIZARD =
  `================================================
  NLOC    CCN   token  PARAM  length   NS   location
------------------------------------------------
` +
  row(6, 'get', 2) +
  row(10, 'task', 7) +
  row(4, 'on_save', 11) +
  row(10, 'wide', 16) +
  `1 file analyzed.
==============================================================
NLOC    Avg.NLOC  AvgCCN  Avg.token  function_cnt    file
--------------------------------------------------------------
      8       2.0     1.0       12.0         4     views.py
`

function repo(config?: object): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-x-'))
  git(root, 'init', '-q', '-b', 'main')
  write(root, 'README.md', 'x\n')
  if (config) write(root, '.skillsaw/config.json', JSON.stringify(config))
  git(root, 'add', '-A')
  git(root, 'commit', '-q', '-m', 'base')
  git(root, 'checkout', '-q', '-b', 'feature/views')
  write(root, 'views.py', VIEWS)
  return root
}

const run: Run = (cmd, args, opts) => {
  if (cmd === 'git' || cmd === 'tar') return realRun(cmd, args, opts)
  if (cmd !== 'lizard') return null
  return { code: 0, stdout: args.includes('--version') ? '1.0' : LIZARD }
}

describe('a measurement with exempt metrics', () => {
  const m = measure(repo(), { base: 'main', run })

  it('does not count the receiver and the star parameters of Python', () => {
    // `get` has 3 parameters that count. `wide` keeps 10, and 10 is two times the limit of 5.
    expect(m.files[0]!.head.param).toBe(10)
    // get: 3 of 5 → 100, within the limit. task: exempt → 100. on_save: exempt → 100. wide: 10 of 5 → 0.
    expect(m.score.after).toBe(75)
  })

  it('lists each exempt metric with its source and its reason', () => {
    expect(m.exemptions).toEqual([
      {
        file: 'views.py',
        name: 'task',
        line: 7,
        id: 'CQ-PARAM',
        by: 'comment',
        reason: 'The task queue calls it with these arguments',
      },
      {
        file: 'views.py',
        name: 'on_save',
        line: 11,
        id: 'CQ-PARAM',
        by: 'framework',
        reason: 'A signal receiver of Django: the framework sets the parameters.',
      },
    ])
  })

  it('gives no broken limit for an exempt metric, and one for the others', () => {
    expect(m.violations.map(v => [v.id, v.name])).toEqual([['CQ-PARAM', 'wide']])
  })

  it('warns about a comment with no reason', () => {
    expect(m.warnings).toContain(
      'views.py:15: the skillsaw-exempt comment has no reason, so it has no effect.',
    )
  })

  it('shows the exempt metrics in the table and in the report', () => {
    const text = table(m).join('\n')
    expect(text).toContain('Exempt: 2')
    expect(text).toContain(
      'views.py:7 task CQ-PARAM (comment): The task queue calls it with these arguments',
    )
    const page = exemptSection(m)
    expect(page).toContain('Exempt metrics')
    expect(page).toContain('The task queue calls it with these arguments')
    expect(exemptSection({ ...m, exemptions: [] })).toBe('')
  })

  it('obeys quality.exempt of the config', () => {
    const off = measure(repo({ quality: { exempt: { metrics: [], frameworks: false } } }), {
      base: 'main',
      run,
    })
    expect(off.exemptions).toEqual([])
    expect(off.violations.map(v => v.name).sort()).toEqual(['task', 'wide'])
  })
})
