import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { hintsCommand } from '../../src/commands/hints'
import { qualityCommand } from '../../src/commands/quality'
import { legendOf, loadSpec, type Metric, thresholdsFor } from '@skillsaw/analysis'
import { fakeRun, pyRepo, repoOf, write } from './helpers'

const LANGS = Object.keys(loadSpec().languages)
const defaults = Object.fromEntries(LANGS.map(id => [id, thresholdsFor(loadSpec(), id, undefined)]))

async function run(argv: string[], root = pyRepo(), present?: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await qualityCommand(fakeRun(root, present)).run(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n'), root }
}

describe('quality doctor', () => {
  it('lists the tools of the languages in the repo: present, or missing with the install command', async () => {
    const r = await run(['doctor'], undefined, ['lizard'])
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/Python/)
    expect(r.out).toMatch(/lizard\s+present/)
    expect(r.out).toMatch(/ruff\s+missing\s+.*no Python installer is present/)
    expect(r.out).not.toMatch(/rubocop/)
  })
  it('gives the install command of the first Python installer that is present', async () => {
    const hint = async (present: string[]) =>
      /ruff\s+missing.*Install: (.*)$/m.exec((await run(['doctor'], undefined, present)).out)![1]
    expect(await hint(['pipx', 'uv', 'python3'])).toBe('pipx install ruff')
    expect(await hint(['uv', 'python3'])).toBe('uv tool install ruff')
    expect(await hint(['python3'])).toBe('python3 -m venv .venv && .venv/bin/pip install ruff')
    expect(await hint([])).toMatch(/^no Python installer is present \(pipx, uv or python3\)/)
  })
  it('gives the tools and the standard linters as JSON with --json', async () => {
    const r = await run(['doctor', '--json'], undefined, ['lizard', 'uv'])
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out)).toEqual({
      schema: 1,
      skips: {},
      checks: [],
      languages: [
        {
          id: 'python',
          name: 'Python',
          tools: [
            {
              tool: 'lizard',
              present: true,
              metrics: ['CQ-HEALTH', 'CQ-CC', 'CQ-FLOC', 'CQ-PARAM', 'CQ-NEST', 'CQ-LOC'],
            },
            {
              tool: 'ruff',
              present: false,
              metrics: ['CQ-BRANCH', 'CQ-SIMP'],
              install: 'uv tool install ruff',
            },
            {
              tool: 'ruff',
              present: false,
              metrics: ['CQ-COUP'],
              install: 'uv tool install ruff',
            },
          ],
          notMeasured: [],
        },
      ],
      standard: [
        {
          tool: 'ruff',
          guide: 'python',
          file: 'helper.py',
          inRepo: false,
          present: false,
          install: 'uv tool install ruff',
          rules: ['E722', 'S110', 'B006', 'S113', 'S602', 'ASYNC251'],
        },
      ],
      legend: legendOf(loadSpec(), LANGS),
      thresholds: defaults,
    })
  })
  it('gives empty lists as JSON in a repo with no language that skillsaw measures', async () => {
    const r = await run(['doctor', '--json'], repoOf({ 'a.txt': 'x\n' }, {}))
    expect(JSON.parse(r.out)).toMatchObject({ languages: [], standard: [], thresholds: defaults })
  })
  it('prints each metric, and the limits of each language, also of one with no file yet', async () => {
    const { out } = await run(['doctor'], repoOf({ 'a.txt': 'x\n' }, {}))
    expect(out).toContain('No file of a language that skillsaw measures.')
    for (const m of loadSpec().metrics) expect(out, m.id).toContain(`| ${m.id} | ${m.name} |`)
    expect(out).toContain('| Ruby (`ruby`) | 10 | 25 | 150 | 5 | 5 | 400 | 0.05, 10 importers |')
    for (const id of LANGS) expect(out, id).toContain(`(\`${id}\`) |`)
  })
  it('puts each value of the team into the limits', async () => {
    const root = pyRepo()
    const go = { cc: 7, floc: 41, tfloc: 80, param: 3, nest: 2, loc: 99, coupDelta: 0.2 }
    const thresholds = { coupImporters: 3, go }
    write(root, '.skillsaw/config.json', JSON.stringify({ quality: { thresholds } }))
    const { out } = await run(['doctor'], root, ['lizard'])
    expect(out).toContain('| Go (`go`) | 7 | 41 | 80 | 3 | 2 | 99 | 0.2, 3 importers |')
    expect(out).toContain('| Python (`python`) | 10 | 50 | 150 | 5 | 5 | 400 | 0.05, 3 importers |')
  })
  it.each(['doctor', 'measure', 'gate'])('%s refuses a mistake in another key', async action => {
    const root = pyRepo()
    write(root, '.skillsaw/config.json', '{"livery":{"accent":"red"}}')
    await expect(run([action], root)).rejects.toThrow(/livery\.accent must be a colour/)
  })
  it('refuses a threshold that it does not know, as `measure` does', async () => {
    const root = pyRepo()
    write(root, '.skillsaw/config.json', '{"quality":{"thresholds":{"ccc":7}}}')
    await expect(run(['doctor'], root)).rejects.toThrow(
      /quality\.thresholds\.ccc is not a threshold/,
    )
  })
})

describe('quality measure', () => {
  it('prints a table', async () => {
    const r = await run(['measure', '--base', 'main'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('Health: 100 → 46 (DOWN)')
  })
  it('prints the normalised JSON with --json', async () => {
    const r = await run(['measure', '--base', 'main', '--json'])
    expect(JSON.parse(r.out)).toMatchObject({ schema: 1, score: { after: 46, direction: 'DOWN' } })
  })
  it('explains each metric ID in the JSON, so that a reader needs no copy of metrics.json', async () => {
    const m = JSON.parse((await run(['measure', '--base', 'main', '--json'])).out)
    const spec = loadSpec()
    expect(m.legend.healthy).toBe(spec.healthy)
    expect(m.legend.languages).toEqual({ python: { name: 'Python' } })
    expect(m.legend.metrics.map((x: Metric) => x.id)).toEqual(spec.metrics.map(x => x.id))
    const cc = spec.metrics.find(x => x.id === 'CQ-CC')!
    expect(m.legend.metrics.find((x: Metric) => x.id === 'CQ-CC')).toEqual({
      id: 'CQ-CC',
      name: cc.name,
      threshold: '≤ 10',
      measuredBy: cc.measuredBy,
      description: cc.description,
      fix: cc.fix,
    })
    expect(JSON.stringify(m.legend)).not.toMatch(/\{\w+\}/)
    expect(m.violations.length).toBeGreaterThan(0)
    for (const v of m.violations) expect(v.fix, v.id).toBeTruthy()
  })
  it('gives the version of each tool that ran', async () => {
    const json = async (present?: string[]) =>
      JSON.parse((await run(['measure', '--base', 'main', '--json'], undefined, present)).out)
    expect((await json()).tools).toEqual([
      { tool: 'lizard', dir: '.', version: '1.0' },
      { tool: 'ruff', dir: '.', version: '1.0' },
    ])
    expect((await json(['lizard'])).tools).toEqual([{ tool: 'lizard', dir: '.', version: '1.0' }])
    expect((await json([])).tools).toEqual([])
  })
})

describe('quality report', () => {
  // Git runs for real here, and other work on the machine can make it slow.
  it('writes the round record of --record to the page of --out', { timeout: 30_000 }, async () => {
    const root = pyRepo()
    const record = {
      round: 3,
      level: 'high',
      commit: null,
      head: 'a'.repeat(40),
      gates: [],
      findings: [],
      notes: ['The note of the round.'],
    }
    writeFileSync(join(root, 'round.json'), JSON.stringify(record))
    const argv = ['report', '--base', 'main', '--out', join(root, 'x')]
    const page = async (...more: string[]) => {
      expect((await run([...argv, ...more], root)).code).toBe(0)
      return readFileSync(join(root, 'x/index.html'), 'utf8')
    }
    expect(await page()).not.toContain('The note of the round.')
    expect(await page('--record', 'round.json')).toContain('The note of the round.')
  })
  it('writes the page and prints the summary', { timeout: 30_000 }, async () => {
    const root = pyRepo()
    writeFileSync(join(root, 'review.json'), JSON.stringify({ findings: [] }))
    const r = await run(['report', '--base', 'main', '--findings', 'review.json'], root)
    expect(r.code).toBe(0)
    expect(r.out).toContain('Health: 100 → 46 (DOWN)')
    const path = /Report: (\S+)/.exec(r.out)![1]!
    expect(existsSync(join(root, path))).toBe(true)
    // The last line gives the page key, for "report" of the round record.
    const key = /^Page key: (quality\/\S+)$/m.exec(r.out)![1]!
    expect(path).toBe(`docs/${key}/index.html`)
    expect(r.out.split('\n').at(-1)).toBe(`Page key: ${key}`)
    expect(existsSync(join(root, 'docs/quality/index.html'))).toBe(true)
    expect(
      JSON.parse(readFileSync(join(root, '.skillsaw/quality-history.json'), 'utf8')).runs,
    ).toHaveLength(1)
    const check = await run(['check', path], root)
    expect(check.code).toBe(0)
    expect(check.out).toBe(`${path}: ok`)
  })
})

describe('quality report --no-save', () => {
  it('prints the summary and writes no page, no index and no history point', async () => {
    const r = await run(['report', '--base', 'main', '--no-save'])
    expect(r.code).toBe(0)
    expect(r.out).toContain('Health: 100 → 46 (DOWN)')
    expect(r.out).toContain('Findings: 3 Important, 0 Nit, 0 Good')
    expect(r.out).toContain('Report: not saved (--no-save)')
    expect(r.out).not.toContain('Page key:')
    expect(existsSync(join(r.root, 'docs'))).toBe(false)
    expect(existsSync(join(r.root, '.skillsaw'))).toBe(false)
  })
})

describe('quality check', () => {
  it('exits 1 with one line for each problem', async () => {
    const root = pyRepo()
    writeFileSync(join(root, 'bad.html'), '<h1>x</h1>')
    const r = await run(['check', 'bad.html'], root)
    expect(r.code).toBe(1)
    // The form of each `check`: the count, then one indented line for each problem.
    const [first, ...rest] = r.out.split('\n')
    expect(rest.length).toBeGreaterThan(1)
    expect(first).toBe(`bad.html: ${rest.length} problems`)
    expect(rest.every(line => line.startsWith('  - '))).toBe(true)
    expect(r.err).toBe('')
  })
})

describe('quality', () => {
  it('refuses an action that it does not know', async () => {
    await expect(run(['nope'])).rejects.toThrow(UsageError)
  })
})

describe('hints command', () => {
  const io = (root: string, out: string[]) => ({
    cwd: root,
    out: (l: string) => out.push(l),
    err: () => {},
  })

  it('prints the hints and exits 0', async () => {
    const root = pyRepo()
    const out: string[] = []
    expect(await hintsCommand(fakeRun(root), () => ({})).run(['sample.py'], io(root, out))).toBe(0)
    expect(out.join('\n')).toContain('sample.py:8 CQ-CC')
  })

  it('exits 0 with no file, and when the runner throws', async () => {
    const root = pyRepo()
    const out: string[] = []
    expect(await hintsCommand(fakeRun(root), () => ({})).run([], io(root, out))).toBe(0)
    expect(
      await hintsCommand(() => {
        throw new Error('boom')
      }).run(['sample.py'], io(root, out)),
    ).toBe(0)
    expect(out).toEqual([])
  })

  it('in hook mode, reads the event from the given input', async () => {
    const root = pyRepo()
    const out: string[] = []
    const event = JSON.stringify({ tool_input: { file_path: join(root, 'sample.py') } })
    const withInput = { ...io(root, out), stdin: () => event }
    expect(await hintsCommand(fakeRun(root), () => ({})).run(['--hook'], withInput)).toBe(0)
    expect(JSON.parse(out.join('')).hookSpecificOutput.additionalContext).toContain('CQ-CC')
  })

  it('names the review guides with the folders that it gets, and one time for each session', async () => {
    const root = pyRepo()
    const home = mkdtempSync(join(tmpdir(), 'skillsaw-home-'))
    write(
      home,
      '.claude/review-guides/docs.md',
      "---\nname: docs\npaths:\n  - '*.md'\n---\n\n## Links (Nit)\n",
    )
    const places = () => ({ home, state: join(home, 'state') })
    const out: string[] = []
    expect(await hintsCommand(fakeRun(root), places).run(['README.md'], io(root, out))).toBe(0)
    expect(out.join('\n')).toContain(
      '  docs (user): ~/.claude/review-guides/docs.md\n    Links (Nit)',
    )
    const event = JSON.stringify({
      session_id: 's',
      tool_input: { file_path: join(root, 'README.md') },
    })
    const hook: string[] = []
    const withInput = { ...io(root, hook), stdin: () => event }
    await hintsCommand(fakeRun(root), places).run(['--hook'], withInput)
    await hintsCommand(fakeRun(root), places).run(['--hook'], withInput)
    expect(hook).toHaveLength(1)
    expect(JSON.parse(hook[0]!).hookSpecificOutput.additionalContext).toContain('docs (user)')
  })

  it('in hook mode with no input reader, prints nothing and exits 0', async () => {
    const root = pyRepo()
    const out: string[] = []
    expect(await hintsCommand(fakeRun(root), () => ({})).run(['--hook'], io(root, out))).toBe(0)
    expect(out).toEqual([])
  })
})
