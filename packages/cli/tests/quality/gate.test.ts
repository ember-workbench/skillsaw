import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { qualityCommand } from '../../src/commands/quality'
import { UsageError } from '../../src/core/command'
import { realRun, type Run } from '@skillsaw/analysis'
import { write } from './helpers'

/**
 * The functions of a file, as lizard measures them: `[name, code lines, complexity]`, then the
 * parameters (1) and the first line (100 lines for each function).
 */
type Fns = Record<
  string,
  [name: string, floc: number, cc: number, param?: number, first?: number][]
>

/** lizard gives the rows of the files that it gets, and git is real. */
const lizardOf =
  (fns: Fns): Run =>
  (cmd, args, opts) => {
    if (cmd === 'git') return realRun(cmd, args, opts)
    if (cmd !== 'lizard') return null
    if (args.includes('--version')) return { code: 0, stdout: '1.0' }
    const files = args.filter(a => Object.hasOwn(fns, a))
    const rows = files.flatMap(f =>
      fns[f]!.map(([name, floc, cc, param = 1, first], i) => {
        const at = first ?? i * 100 + 1
        return `  ${floc}  ${cc}  10  ${param}  ${floc}  0 ${name}@${at}-${at + floc - 1}@${f}\n`
      }),
    )
    const loc = files.map(f => `  ${fns[f]!.reduce((n, [, l]) => n + l, 0)} 1.0 1.0 1.0 1 ${f}\n`)
    const head = '  NLOC    CCN   token  PARAM  length   NS   location\n------------\n'
    return {
      code: 0,
      stdout: `======\n${head}${rows.join('')}${files.length} file analyzed.\n======\nNLOC    Avg.NLOC  AvgCCN  Avg.token  function_cnt    file\n------\n${loc.join('')}`,
    }
  }

const FNS: Fns = {
  // 100: under half of each limit. 50: the complexity is at the limit of 10.
  'packages/good/src/a.ts': [['clean', 10, 2]],
  'packages/bad/src/b.ts': [
    ['clean', 10, 2],
    ['knot', 10, 10],
  ],
  'packages/bad/tests/b.test.ts': [['giant', 10, 40]],
  'scripts/build.ts': [['tool', 10, 40]],
}

/** A repo with the packages `good` and `bad`. `quality`: the other keys of the `quality` section. */
function repo(gate?: unknown, files: string[] = Object.keys(FNS), quality: object = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-gate-'))
  execFileSync('git', ['-C', root, 'init', '-q', '-b', 'main'])
  for (const f of files) write(root, f, 'export {}\n')
  write(root, 'package.json', '{}')
  write(root, 'packages/good/package.json', '{}')
  write(root, 'packages/bad/package.json', '{}')
  if (gate !== undefined)
    write(root, '.skillsaw/config.json', JSON.stringify({ quality: { ...quality, gate } }))
  execFileSync('git', ['-C', root, 'add', '-A'])
  return root
}

async function gate(root: string, argv: string[] = [], run: Run = lizardOf(FNS)) {
  const out: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => out.push(l) }
  const code = await qualityCommand(run).run(['gate', ...argv], io)
  return { code, out: out.join('\n') }
}

describe('quality gate', () => {
  it('passes when each package is at its minimum', async () => {
    const r = await gate(repo({ min: 75 }))
    expect(r.out).toMatch(/packages\/good +100 +75 +ok/)
    expect(r.out).toMatch(/packages\/bad +75 +75 +ok/)
    expect(r.code).toBe(0)
  })

  it('measures a folder of quality.product, and not its test files', async () => {
    const fns: Fns = {
      'packages/good/src/tests/run.ts': [['knot', 10, 10]],
      'packages/good/src/tests/run.test.ts': [['giant', 10, 40]],
      'packages/bad/src/b.ts': [['clean', 10, 2]],
    }
    const files = Object.keys(fns)
    const on = repo({ min: 50 }, files, { product: ['packages/good/src/tests'] })
    expect((await gate(on, [], lizardOf(fns))).out).toMatch(/packages\/good +50 +50 +ok/)
    const off = await gate(repo({ min: 50 }, files), [], lizardOf(fns))
    expect(off.out).not.toContain('packages/good')
  })

  it('fails for a package below its minimum, and names its worst functions', async () => {
    const r = await gate(repo({ min: 95 }))
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/packages\/bad +75 +95 +BELOW/)
    expect(r.out).toMatch(/packages\/good +100 +95 +ok/)
    expect(r.out).toContain('packages/bad/src/b.ts:101 knot: complexity 10, limit 10 (score 50)')
    expect(r.out).not.toContain('clean:')
  })

  it('leaves the tests, and the files at the root of a repo with packages, out of the score', async () => {
    const r = await gate(repo({ min: 75 }))
    expect(r.out).not.toContain('scripts')
    expect(r.out).not.toMatch(/^\. /m)
  })

  it('permits a score below the minimum by the margin, and no more', async () => {
    expect((await gate(repo({ min: 76, margin: 1 }))).code).toBe(0)
    expect((await gate(repo({ min: 77, margin: 1 }))).code).toBe(1)
  })

  it('uses the minimum of a package in place of the usual one', async () => {
    const r = await gate(repo({ min: 95, packages: { 'packages/bad': 70 } }))
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/packages\/bad +75 +70 +ok/)
  })

  // The gate and `measure` must use the same limits, or CI refuses code that the report accepts.
  describe('the limits of the team in quality.thresholds', () => {
    const withLimits = (thresholds: object) =>
      gate(repo({ min: 80 }, Object.keys(FNS), { thresholds }))

    it('raise and lower the health of a package', async () => {
      const usual = await withLimits({})
      expect(usual.out).toMatch(/packages\/bad +75 +80 +BELOW/)
      expect(usual.code).toBe(1)
      // 10 is half of the limit of 20, so the function has the full score.
      const loose = await withLimits({ cc: 20 })
      expect(loose.out).toMatch(/packages\/bad +100 +80 +ok/)
      expect(loose.code).toBe(0)
      const strict = await withLimits({ cc: 5 })
      expect(strict.out).toMatch(/packages\/bad +50 +80 +BELOW/)
      expect(strict.out).toContain('b.ts:101 knot: complexity 10, limit 5 (score 0)')
      expect(strict.code).toBe(1)
    })

    it('can be for one language only', async () => {
      expect((await withLimits({ typescript: { cc: 20 } })).code).toBe(0)
      expect((await withLimits({ python: { cc: 20 } })).code).toBe(1)
    })

    it('stop the gate when one is not a threshold', async () => {
      await expect(withLimits({ ccc: 20 })).rejects.toThrow(/quality\.thresholds\.ccc/)
    })
  })

  describe('an exempt metric', () => {
    // 8 parameters are two times the limit of 4, so the function has the score 0.
    const file = 'packages/bad/src/b.ts'
    const fns: Fns = {
      'packages/good/src/a.ts': [['clean', 10, 2]],
      [file]: [['wide', 10, 2, 8, 2]],
    }
    const COMMENT = '// skillsaw-exempt CQ-PARAM: The SDK sets this list'
    const run = async (comment: string, exempt?: object) => {
      const root = repo({ min: 95 }, Object.keys(fns), exempt ? { exempt } : {})
      write(root, file, `${comment}\nexport function wide(a, b, c, d, e, f, g, h) {}\n`)
      return gate(root, [], lizardOf(fns))
    }

    it('costs no health when a comment gives the reason', async () => {
      const counted = await run('// An ordinary comment')
      expect(counted.out).toContain(`${file}:2 wide: parameters 8, limit 4 (score 0)`)
      expect(counted.code).toBe(1)
      const exempt = await run(COMMENT)
      expect(exempt.out).toMatch(/packages\/bad +100 +95 +ok/)
      expect(exempt.code).toBe(0)
    })

    it('counts again when quality.exempt of the config does not permit the metric', async () => {
      const r = await run(COMMENT, { metrics: [] })
      expect(r.out).toMatch(/packages\/bad +0 +95 +BELOW/)
      expect(r.code).toBe(1)
    })
  })

  it('has the minimum 95 and the margin 0 with no config', async () => {
    const r = await gate(repo())
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/packages\/bad +75 +95 +BELOW/)
  })

  it('leaves out the paths of `ignore`: a folder or one file', async () => {
    expect((await gate(repo({ ignore: ['packages/bad/src/b.ts'] }))).code).toBe(0)
    expect((await gate(repo({ ignore: ['packages/bad/src'] }))).code).toBe(0)
    expect((await gate(repo({ ignore: ['packages/bad/sr'] }))).code).toBe(1)
  })

  describe('a package in a folder with the name of a test folder', () => {
    const fns: Fns = {
      ...FNS,
      'packages/test/src/t.ts': [['knot', 10, 10]],
      'packages/test/tests/t.test.ts': [['giant', 10, 40]],
    }
    const withTest = (config: unknown) => {
      const root = repo(config, Object.keys(fns))
      write(root, 'packages/test/package.json', '{}')
      execFileSync('git', ['-C', root, 'add', '-A'])
      return root
    }

    it('has no score, and the result says so', async () => {
      const root = withTest({ min: 75 })
      const r = await gate(root, [], lizardOf(fns))
      expect(r.code).toBe(0)
      expect(r.out).toContain('Not measured, because the folder has the name of a test folder:')
      expect(r.out).toContain('  packages/test')
      const json = JSON.parse((await gate(root, ['--json'], lizardOf(fns))).out)
      expect(json.notMeasured).toEqual(['packages/test'])
    })

    it('has a score when the config names it, without its own tests', async () => {
      const root = withTest({ min: 75, packages: { 'packages/test': 95 } })
      const r = await gate(root, [], lizardOf(fns))
      expect(r.out).toMatch(/packages\/test +50 +95 +BELOW/)
      expect(r.out).not.toContain('giant')
      expect(r.out).not.toContain('Not measured')
    })
  })

  it('measures the root when it is the only package', async () => {
    const root = mkdtempSync(join(tmpdir(), 'skillsaw-gate-'))
    execFileSync('git', ['-C', root, 'init', '-q', '-b', 'main'])
    write(root, 'package.json', '{}')
    write(root, 'src/one.ts', 'export {}\n')
    execFileSync('git', ['-C', root, 'add', '-A'])
    const r = await gate(root, [], lizardOf({ 'src/one.ts': [['knot', 10, 10]] }))
    expect(r.out).toMatch(/^\. +50 +95 +BELOW/m)
    expect(r.code).toBe(1)
  })

  it('skips a tracked file that is not on the disk', async () => {
    const root = repo({ min: 75 })
    rmSync(join(root, 'packages/good/src/a.ts'))
    expect((await gate(root)).out).not.toContain('packages/good')
  })

  it('gives the result as JSON', async () => {
    const r = await gate(repo({ min: 95, margin: 1 }), ['--json'])
    expect(r.code).toBe(1)
    expect(JSON.parse(r.out)).toMatchObject({
      ok: false,
      margin: 1,
      packages: [
        {
          path: 'packages/bad',
          health: 75,
          min: 95,
          ok: false,
          worst: [{ name: 'knot', health: 50 }],
        },
        { path: 'packages/good', health: 100, min: 95, ok: true, worst: [] },
      ],
    })
  })

  // A gate that measures nothing must not pass: CI would be green with no check.
  it('stops with an error when lizard is absent or gives no function', async () => {
    const none: Run = (cmd, args, opts) => (cmd === 'git' ? realRun(cmd, args, opts) : null)
    await expect(gate(repo(), [], none)).rejects.toThrow(/lizard is not here/)
    await expect(gate(repo(), [], lizardOf({}))).rejects.toThrow(/no function/)
  })

  it('refuses a config that is not correct', async () => {
    const refused = (config: unknown, text: RegExp) =>
      expect(gate(repo(config))).rejects.toThrow(text)
    await refused({ min: 101 }, /quality\.gate\.min must be a number from 0 to 100/)
    await refused({ min: '95' }, /quality\.gate\.min must be/)
    await refused({ margin: -1 }, /quality\.gate\.margin must be/)
    await refused({ packages: { 'packages/bad': 'x' } }, /packages\.packages\/bad must be/)
    await refused({ packages: { 'packages/gone': 80 } }, /packages\/gone is not a package/)
    await refused({ ignore: 'x' }, /quality\.gate\.ignore must be a list of paths/)
    await refused({ minimum: 80 }, /quality\.gate\.minimum is not a key/)
    await expect(gate(repo({ min: 101 }))).rejects.toBeInstanceOf(UsageError)
  })
})
