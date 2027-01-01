import { mkdirSync, symlinkSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { decoratorsOf } from '../../src/quality/decorators'
import { exemptConfig, tune, DEFAULT_EXEMPT } from '../../src/quality/exempt'
import { changedRanges, fileLines, resolveBase, treeWarning } from '../../src/quality/git'
import type { Fn } from '../../src/quality/health'
import { hints } from '../../src/quality/hints'
import { importGraph } from '../../src/quality/imports'
import { goGraph } from '../../src/quality/imports-go'
import { measure } from '../../src/quality/measure'
import { couplingOf } from '../../src/quality/measure-coupling'
import { lizard, overallSide, side } from '../../src/quality/measure-stats'
import { parseGraph, parseLint, parseLintConfig, parseLizard } from '../../src/quality/parse'
import { findTool, toolHome, type Run } from '../../src/quality/run'
import { paramsOf } from '../../src/quality/signature'
import { sourceFiles } from '../../src/quality/sources'
import { loadSpec, thresholdsFor } from '../../src/quality/spec'
import { fakeRun, pyRepo, repoOf, treeOf, write } from './helpers'

describe('a measurement of an unusual repo', () => {
  it('has no warning about the work tree for a link to a file that is not there', () => {
    const root = pyRepo()
    symlinkSync('no-such-file.py', join(root, 'link.py'))
    expect(measure(root, { run: fakeRun(root) }).warnings).toEqual([])
  })
})

describe('the thresholds of the team', () => {
  it('refuses a language with the name of a method of an object', () => {
    const thresholds = JSON.parse('{"constructor":{"cc":5}}')
    expect(() => thresholdsFor(loadSpec(), 'python', { thresholds })).toThrow(
      'quality.thresholds.constructor is not a language',
    )
  })
})

const names = (list: string, name = 'f') =>
  paramsOf([`function ${name}(${list}`], { name, line: 1 })?.map(p => '*'.repeat(p.star) + p.name)

describe('the reader of a parameter list', () => {
  it.each([
    ['a = "x, \\" y", b)', ['a', 'b']],
    ["a = ',)', b)", ['a', 'b']],
    ['a: (x: number, y: string) => void, b)', ['a', 'b']],
    ['a: Map<string, number>, b)', ['a', 'b']],
    ['[a, b], { c, d }: P, ...rest)', ['[]', '{}', '*rest']],
    ['@Body() a, @Param("id", { x: 1 }) b)', ['a', 'b']],
    ['private readonly a, public b)', ['a', 'b']],
    ['a, , 5, -1)', ['a', '5']],
    [')', []],
  ])('reads %j', (list, expected) => {
    expect(names(list)).toEqual(expected)
  })

  it('gives undefined for a list with no end, or with a bracket that has no start', () => {
    for (const list of ['a, b', 'a]', "a = 'x)", 'a = "\\']) expect(names(list)).toBeUndefined()
    expect(paramsOf(['f()'], { name: 'f', line: 9 })).toBeUndefined()
    expect(paramsOf(['f = 1'], { name: 'f', line: 1 })).toBeUndefined()
  })

  it('takes the first list for a name that is not a word, and the list after the name for others', () => {
    expect(paramsOf(['x(q) $f(a)'], { name: '$f', line: 1 })).toEqual([{ name: 'a', star: 0 }])
    expect(paramsOf(['x(q) f(a)'], { name: '(anonymous)', line: 1 })).toEqual([
      { name: 'q', star: 0 },
    ])
  })
})

describe('the decorators above a function', () => {
  const of = (text: string, language = 'typescript') => {
    const lines = text.split('\n')
    return decoratorsOf(lines, lines.length, language)
  }
  it('reads each decorator up to the function above, also with arguments on more lines', () => {
    expect(of('@Old()\n}\n@Get({\n  a: 1,\n})\n// note\n@Roles("x")\nfoo() {')).toEqual([
      'Roles',
      'Get',
    ])
    expect(of('@A()\nconst x = 1\nfoo() {')).toEqual([])
    expect(of('@A()\n\nfoo() {')).toEqual([])
    expect(of('foo() {')).toEqual([])
  })
  it('reads the line of the function, a list of C# and an attribute of Rust', () => {
    expect(of('@A @B("@C") fun foo() {', 'kotlin')).toEqual(['A', 'B'])
    expect(of('[Authorize, HttpGetAttribute("{id}")]\nvoid F() {', 'csharp')).toEqual([
      'Authorize',
      'HttpGet',
    ])
    expect(of('#[get("/")]\n#[!x]\nfn f() {', 'rust')).toEqual(['', 'get'])
  })
})

describe('the exempt metrics', () => {
  const fn = (over: Partial<Fn> = {}): Fn => ({
    name: 'f',
    line: 2,
    end: 9,
    floc: 1,
    cc: 1,
    param: 6,
    nest: 0,
    ...over,
  })
  const run = (comment: string, f = fn(), cfg = DEFAULT_EXEMPT) =>
    tune(
      { file: 'a.ts', language: 'typescript', source: `${comment}\nfunction f(a) {`, fns: [f] },
      cfg,
    )

  it('does not change a template, and records each metric of a comment', () => {
    const template = fn({ template: true })
    expect(run('// skillsaw-exempt CQ-PARAM: why', template)).toEqual({
      fns: [template],
      exemptions: [],
      warnings: [],
    })
    const both = run('// skillsaw-exempt CQ-PARAM, CQ-CC, CQ-X: why', fn(), {
      ...DEFAULT_EXEMPT,
      metrics: ['param', 'cc'],
    })
    expect(both.fns[0]!.exempt).toEqual(['cc', 'param'])
    expect(both.exemptions.map(x => [x.id, x.by, x.reason])).toEqual([
      ['CQ-PARAM', 'comment', 'why'],
      ['CQ-CC', 'comment', 'why'],
    ])
    expect(both.warnings).toEqual([
      'a.ts:1: CQ-X is not a metric of a function, so the comment has no effect for it.',
    ])
    const none = run('// skillsaw-exempt CQ-PARAM:   ')
    expect(none.warnings).toEqual([
      'a.ts:1: the skillsaw-exempt comment has no reason, so it has no effect.',
    ])
    expect(none.fns[0]).toEqual(fn())
  })

  it('refuses a config that is not correct', () => {
    const read = (exempt: object) => () => exemptConfig({ exempt })
    expect(read({ metrics: 'CQ-CC' })).toThrow(
      'quality.exempt.metrics must be a list of metric IDs',
    )
    expect(read({ metrics: ['CQ-LOC'] })).toThrow('metrics: CQ-LOC is not a metric of a function')
    expect(read({ frameworks: 1 })).toThrow('frameworks must be true or false')
    expect(
      exemptConfig({ exempt: { metrics: [], decorators: ['@a.b()', '#[x::y]'].slice(1) } }),
    ).toEqual({
      metrics: [],
      frameworks: true,
      decorators: ['x::y'],
    })
  })
})

describe('git in a measurement', () => {
  const fake =
    (answers: Record<string, string>): Run =>
    (cmd, args) => {
      const key = Object.keys(answers).find(k => `${cmd} ${args.join(' ')}`.includes(k))
      return key === undefined ? { code: 1, stdout: '' } : { code: 0, stdout: answers[key]! }
    }

  it('takes the base of the pull request, and the tip when there is no merge base', () => {
    const run = fake({ 'gh pr view': 'dev\n', 'origin/dev^': 'tip\n' })
    expect(resolveBase('/r', run)).toEqual({ ref: 'origin/dev', sha: 'tip' })
    const odd = fake({ 'gh pr view': 'a b\n', ' main^': 'm\n', 'merge-base m': 'x\n' })
    expect(resolveBase('/r', odd, undefined, '-x')).toEqual({ ref: 'main', sha: 'x' })
    const two = fake({ ' dev^': 'd\n', ' main^': 'm\n' })
    expect(resolveBase('/r', two, 'dev', 'main')).toEqual({ ref: 'dev', sha: 'd' })
  })

  it('refuses a base that git does not know, and a repo with no base', () => {
    expect(() => resolveBase('/r', fake({}), '--x')).toThrow('--base must be a git ref, not "--x"')
    expect(() => resolveBase('/r', fake({}), 'zz')).toThrow('git does not know the base "zz"')
    expect(() => resolveBase('/r', fake({}))).toThrow('no base found. Give one with --base')
  })

  it('reads the changed lines of each side', () => {
    const run = fake({ diff: '@@ -3 +4,2 @@ x\n-a\n@@ -9,0 +11 @@\n@@ -20,3 +22,0 @@\n' })
    expect(changedRanges('/r', run, 'main', 'a.ts')).toEqual({
      base: [
        [3, 3],
        [20, 22],
      ],
      head: [
        [4, 5],
        [11, 11],
      ],
    })
    expect(changedRanges('/r', fake({}), 'main', 'a.ts')).toEqual({ base: [], head: [] })
  })

  it('names five files that came or went, and the count of the others', () => {
    const after = ['a', 'b', 'c', 'd', 'e', 'f', 'g']
    expect(treeWarning(treeOf({}), [], after)[0]).toContain(
      '(0 went away, 7 came): a, b, c, d, e, and 2 more.',
    )
    expect(fileLines('/no', 'x', 1, 2)).toEqual([])
  })
})

describe('the readers of the tools', () => {
  it('stops at the table of the warnings of lizard', () => {
    const line = '='.repeat(30)
    const row = (n: number, file: string) => `  ${n}  1.0 1.0 9.0  2   ${file}`
    const text = ['1 file analyzed.', line, row(3, 'a.ts'), line, row(9, 'late.ts')].join('\n')
    expect(parseLizard(text).loc).toEqual({ 'a.ts': 3 })
  })

  it('reads a finding with no line, and leaves out a file that is not in the repo', () => {
    const eslint = JSON.stringify([
      { filePath: '/r/a.ts', messages: [{ ruleId: 'x', message: 'm' }, { message: 'no rule' }] },
      { filePath: '/other/b.ts', messages: [{ ruleId: 'x', line: 1, message: 'm' }] },
    ])
    expect(parseLint('eslint-json', eslint, '/r')).toEqual([
      { file: 'a.ts', line: 1, end: 1, rule: 'x', message: 'm' },
    ])
    expect(parseLint('no-such-format', '', '/r')).toBeUndefined()
    expect(parseGraph('ruff-graph', 'null')).toBeUndefined()
    expect(parseGraph('no-such-format', '{}')).toBeUndefined()
    const rules = '{"rules":{"a":0,"b":"off","c":["off"],"d":[2,{}],"e":"warn"}}'
    expect(parseLintConfig('eslint-config', rules)).toEqual(new Set(['d', 'e']))
    expect(parseLintConfig('eslint-config', '{')).toBeUndefined()
  })

  it('reads the lines of cargo that are a lint or an error of the compiler', () => {
    const line = (over: object, message: object) =>
      JSON.stringify({
        reason: 'compiler-message',
        message: {
          message: 'm',
          level: 'warning',
          spans: [{ is_primary: true, file_name: 'a.rs', line_start: 2, line_end: 3 }],
          ...message,
        },
        ...over,
      })
    const text = [
      line({}, { code: { code: 'clippy::x' } }),
      line({}, { level: 'error', code: { code: 'E0425' } }),
      line({}, { level: 'error', code: null }),
      line({}, { code: null }),
      line({ reason: 'build-finished' }, { code: { code: 'y' } }),
      line({}, { code: { code: 'z' }, spans: [] }),
      'not json',
    ].join('\n')
    expect(parseLint('cargo-jsonl', text, '/r')).toEqual([
      { file: 'a.rs', line: 2, end: 3, rule: 'clippy::x', message: 'm' },
      { file: 'a.rs', line: 2, end: 3, rule: 'E0425', message: 'm', fatal: true },
      { file: 'a.rs', line: 2, end: 3, rule: '', message: 'm', fatal: true },
    ])
  })

  it('has no value when lizard gives no output, also for the copies of the templates', () => {
    expect(lizard(() => null, 'lizard', '/r', ['a.ts'])).toBeUndefined()
    const root = treeOf({ 'a.gts': 'const x = 1\n' })
    const once: Run = (_, args) => (args.length > 1 ? null : { code: 0, stdout: '' })
    expect(lizard(once, 'lizard', root, ['a.gts'])).toBeUndefined()
    const none = {
      ce: null,
      ca: null,
      instability: null,
      loc: null,
      functions: null,
      cc: null,
      floc: null,
      param: null,
      nest: null,
    }
    expect(side(undefined, 'a', null)).toEqual(none)
    expect(side({ fns: {}, loc: {} }, 'a', null)).toEqual(none)
    expect(side({ fns: {}, loc: { a: 3 } }, 'a', null)).toMatchObject({
      loc: 3,
      functions: 0,
      cc: 0,
    })
    expect(side({ fns: { a: [] }, loc: {} }, 'a', { ce: 1, ca: 0, instability: 1 })).toMatchObject({
      loc: null,
      functions: 0,
      ce: 1,
      ca: 0,
    })
    expect(overallSide([])).toEqual(none)
  })

  it('finds the copy of a tool in the repo, and no tool that the spec does not have', () => {
    const root = treeOf({ 'app/node_modules/.bin/eslint': '', 'node_modules/.bin/eslint': '' })
    const spec = loadSpec()
    expect(findTool(spec, 'eslint', root, () => null)).toBe(join(root, 'node_modules/.bin/eslint'))
    expect(findTool(spec, 'none', root, () => null)).toBeUndefined()
    expect(toolHome(spec, 'none', root, 'app/a.ts')).toBeUndefined()
    expect(toolHome(spec, 'eslint', root, 'app/src/a.ts')).toMatchObject({ dir: 'app' })
  })
})

describe('the hints of a linter', () => {
  it('leaves out a finding of a different file, of no metric and on a line that did not change', async () => {
    const root = repoOf({ 'a.ts': 'one\ntwo\nthree\n' }, { 'a.ts': 'one\n2\nthree\n' })
    write(root, 'node_modules/.bin/eslint', '')
    const m = (line: number, ruleId: string | null, over = {}) => ({
      line,
      ruleId,
      message: `at ${line}`,
      ...over,
    })
    const messages = [
      m(2, 'max-statements'),
      m(3, 'max-statements'),
      m(2, 'semi'),
      m(2, null, { fatal: true }),
    ]
    const out = JSON.stringify([
      { filePath: join(root, 'a.ts'), messages },
      { filePath: join(root, 'b.ts'), messages },
    ])
    const inner = fakeRun(root, [])
    const run: Run = (cmd, args, opts) =>
      cmd.endsWith('eslint') ? { code: 1, stdout: out } : inner(cmd, args, opts)
    const lines = (await hints(root, ['a.ts'], run)).split('\n').filter(l => l.startsWith('a.ts'))
    expect(lines).toEqual(['a.ts:2 CQ-BRANCH max-statements at 2'])
  })
})

describe('the import graphs', () => {
  it('reads an alias with no star, and a module with no name', () => {
    const paths = { '@one': ['./one.ts'], '@two': ['./two.ts'], '~/*': ['./*'] }
    const root = treeOf({
      'tsconfig.json': JSON.stringify({ compilerOptions: { paths } }),
      'a.ts': "import '@one'\nimport x from '~/two'\nimport 'react'\nrequire('./a')\n",
      'one.ts': '',
      'two.ts': '',
    })
    expect(importGraph(root).deps['a.ts']).toEqual(['one.ts', 'two.ts'])
    expect(importGraph(treeOf({ 'tsconfig.json': '{}', 'a.ts': "import 'b'" })).deps).toEqual({
      'a.ts': [],
    })
    expect(goGraph(treeOf({ 'go.mod': 'x', 'a/a.go': 'package a' })).deps).toEqual({})
  })

  it('does not read a hidden folder, a skipped folder and a submodule', () => {
    const root = treeOf({
      'a.ts': '',
      '.x/b.ts': '',
      'skip/c.ts': '',
      'sub/.git': '',
      'sub/d.ts': '',
      'in/e.ts': '',
    })
    const wanted = { match: (n: string) => n.endsWith('.ts'), skip: new Set(['skip']) }
    expect(sourceFiles(root, wanted)).toEqual(['a.ts', 'in/e.ts'])
    expect(sourceFiles(join(root, 'none'), wanted)).toEqual([])
  })

  it('marks each import that came, that went and that stayed', () => {
    const graph = (deps: Record<string, string[]>) => ({ byFolder: false, deps })
    const c = couplingOf(
      graph({ a: ['b', 'c'], b: [] }),
      graph({ a: ['b', 'd'], b: [] }),
      new Set(['a']),
    )
    expect(c.edges.map(e => `${e.to} ${e.state}`)).toEqual(['b kept', 'c added', 'd removed'])
    expect(c.nodes.find(n => n.id === 'd')!.ce).toEqual({ before: null, after: null })
    expect(couplingOf(graph({ a: ['b'] }), undefined, new Set(['a'])).edges[0]!.state).toBe('kept')
  })
})

describe('the limit of the lines of a file', () => {
  it('is broken when the file grew past it, and not when it was above it at the base', () => {
    const limit = { quality: { thresholds: { loc: 6 } } }
    const root = pyRepo()
    write(root, '.skillsaw/config.json', JSON.stringify(limit))
    const ids = (r: string) =>
      measure(r, { run: fakeRun(r) }).violations.filter(v => v.id === 'CQ-LOC')
    expect(ids(root)).toEqual([])
    write(root, '.skillsaw/config.json', JSON.stringify({ quality: { thresholds: { loc: 8 } } }))
    expect(ids(root)).toMatchObject([{ file: 'sample.py', line: null }])
  })
})

describe('sourceFiles', () => {
  it('finds no file in an empty folder', () => {
    const root = treeOf({})
    mkdirSync(join(root, 'docs'), { recursive: true })
    expect(sourceFiles(join(root, 'docs'), { match: () => true, skip: new Set() })).toEqual([])
  })
})
