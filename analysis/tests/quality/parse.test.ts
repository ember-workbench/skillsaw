import { describe, expect, it } from 'vitest'
import { parseGraph, parseLint, parseLizard } from '../../src/quality/parse'
import { fixture } from './helpers'

describe('parseLizard', () => {
  const out = parseLizard(fixture('out/lizard.txt'))

  it('reads each function one time, with its metrics', () => {
    expect(out.fns['sample.ts']).toEqual([
      { name: 'simple', line: 3, end: 5, floc: 3, cc: 1, param: 1, nest: 0 },
      { name: 'tangled', line: 7, end: 31, floc: 25, cc: 12, param: 6, nest: 6 },
    ])
  })

  it('reads a fixture for each of the 8 languages', () => {
    for (const file of [
      'sample.ts',
      'sample.py',
      'sample.rb',
      'sample.go',
      'Sample.java',
      'Sample.kt',
      'Sample.cs',
      'sample.rs',
    ]) {
      const tangled = out.fns[file]!.find(f => f.name.endsWith('angled'))!
      expect(tangled.cc, file).toBeGreaterThan(10)
      expect(tangled.param, file).toBeGreaterThanOrEqual(6)
    }
  })

  it('reads the code lines of each file', () => {
    expect(out.loc['sample.ts']).toBe(29)
    expect(out.loc['Sample.cs']).toBe(47)
  })

  it('gives nothing for text that is not lizard output', () => {
    expect(parseLizard('lizard: error')).toEqual({ fns: {}, loc: {} })
  })
})

describe('parseLint', () => {
  const rules = (format: string, file: string) =>
    parseLint(format, fixture(file), '/repo')!.map(h => `${h.file}:${h.line} ${h.rule}`)

  it('reads ESLint JSON', () => {
    expect(rules('eslint-json', 'out/eslint.json')).toEqual([
      'sample.js:4 no-else-return',
      'sample.js:5 no-lonely-if',
      'sample.js:9 no-unneeded-ternary',
    ])
  })
  it('marks a file that ESLint cannot parse, so its metric is not a false 0', () => {
    const fatal = JSON.stringify([
      {
        filePath: '/repo/a.ts',
        messages: [
          {
            ruleId: null,
            fatal: true,
            severity: 2,
            message: 'Parsing error: Unexpected token',
            line: 1,
          },
        ],
      },
    ])
    expect(parseLint('eslint-json', fatal, '/repo')).toEqual([
      {
        file: 'a.ts',
        line: 1,
        end: 1,
        rule: '',
        message: 'Parsing error: Unexpected token',
        fatal: true,
      },
    ])
  })
  it('reads ruff JSON, with paths relative to the repo', () => {
    expect(parseLint('ruff-json', fixture('out/ruff.json'), '/repo')).toEqual([
      {
        file: 'sample.py',
        line: 24,
        end: 24,
        rule: 'RET505',
        message: 'Unnecessary `else` after `return` statement',
        error: true,
      },
    ])
  })
  it('reads RuboCop JSON', () => {
    expect(rules('rubocop-json', 'out/rubocop.json').slice(0, 3)).toEqual([
      'sample.rb:5 Metrics/AbcSize',
      'sample.rb:5 Metrics/PerceivedComplexity',
      'sample.rb:24 Style/GuardClause',
    ])
  })
  it('reads the JSON lines of staticcheck', () => {
    expect(rules('staticcheck-jsonl', 'out/staticcheck.jsonl')).toEqual([
      'sample.go:28 S1008',
      'sample.go:3 U1000',
    ])
  })
  it('reads PMD JSON', () => {
    expect(rules('pmd-json', 'out/pmd.json')).toEqual([
      'Sample.java:6 CognitiveComplexity',
      'Sample.java:14 CollapsibleIfStatements',
    ])
  })
  it('reads the text of detekt', () => {
    expect(rules('detekt-text', 'out/detekt.txt')).toEqual([
      'Sample.kt:5 CognitiveComplexMethod',
      'Sample.kt:26 ReturnCount',
      'Sample.kt:12 CollapsibleIfStatements',
    ])
  })
  it('reads the warnings of a dotnet build one time each', () => {
    expect(rules('msbuild-text', 'out/msbuild.txt')).toEqual([
      'Sample.cs:40 IDE0046',
      'Sample.cs:8 CA1502',
    ])
  })
  it('marks a compile error of staticcheck and of cargo: the linter then read no code', () => {
    const at = { file: '/repo/a.go', line: 3, column: 1 }
    const go = JSON.stringify({ code: 'compile', location: at, end: at, message: 'undefined: x' })
    expect(parseLint('staticcheck-jsonl', go, '/repo')).toMatchObject([
      { rule: 'compile', fatal: true },
    ])
    const rust = (level: string, code: string | null) =>
      JSON.stringify({
        reason: 'compiler-message',
        message: {
          level,
          message: 'm',
          code: code && { code },
          spans: [{ is_primary: true, file_name: 'src/lib.rs', line_start: 1, line_end: 1 }],
        },
      })
    const fatal = (text: string) =>
      parseLint('cargo-jsonl', text, '/repo')!.map(h => h.fatal ?? false)
    expect(fatal(rust('error', 'E0425'))).toEqual([true])
    expect(fatal(rust('error', null))).toEqual([true])
    expect(fatal(rust('error', 'clippy::needless_return'))).toEqual([false])
    expect(fatal(rust('warning', null))).toEqual([])
  })
  it('reads the JSON of gocognit, also with no function above the limit', () => {
    expect(rules('gocognit-json', 'out/gocognit.json')).toEqual(['sample.go:7 gocognit'])
    expect(parseLint('gocognit-json', 'null\n', '/repo')).toEqual([])
    expect(parseLint('gocognit-json', '', '/repo')).toBeUndefined()
  })
  it('reads the JSON lines of cargo clippy', () => {
    expect(rules('cargo-jsonl', 'out/clippy.jsonl')).toEqual([
      'src/lib.rs:5 clippy::too_many_arguments',
      'src/lib.rs:25 clippy::needless_return',
      'src/lib.rs:27 clippy::needless_return',
    ])
  })
  it('gives undefined for output that it cannot read, so the metric is "not measured" and not 0', () => {
    expect(parseLint('eslint-json', 'Oops! Something went wrong', '/repo')).toBeUndefined()
    expect(parseLint('no-such-format', '[]', '/repo')).toBeUndefined()
  })
})

describe('parseGraph', () => {
  it('reads the graph of ruff', () => {
    expect(parseGraph('ruff-graph', fixture('out/ruff-graph.json'))?.deps['sample.py']).toEqual([
      'helper.py',
    ])
  })
  it('gives undefined for output that it cannot read', () => {
    expect(parseGraph('ruff-graph', 'error: x')).toBeUndefined()
  })
})
