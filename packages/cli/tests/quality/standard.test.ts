// The standard linters of `quality doctor`, and the rules of the review guides that they check.
import { describe, expect, it } from 'vitest'
import { qualityCommand } from '../../src/commands/quality'
import { loadSpec, realRun, type Run } from '@skillsaw/analysis'
import { repoOf } from './helpers'

/** Runs `doctor` with the output of each tool that is present. */
async function doctor(
  files: Record<string, string>,
  tools: Record<string, string>,
  calls: string[][] = [],
  flags: string[] = [],
) {
  const root = repoOf(files, {})
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git') return realRun(cmd, args, opts)
    const name = cmd.split('/').at(-1)!
    calls.push([name, ...args])
    return name in tools ? { code: 0, stdout: tools[name]! } : null
  }
  const out: string[] = []
  const io = { cwd: root, out: (s: string) => out.push(s), err: () => {} }
  expect(await qualityCommand(run).run(['doctor', ...flags], io as never)).toBe(0)
  return out.join('\n')
}

const EMBER = '{"devDependencies":{"ember-source":"6"}}'
const ESLINT = 'web/node_modules/.bin/eslint'

describe('the standard linters of quality doctor', () => {
  it('names each guide rule of Ember that is off, and a linter that is missing', async () => {
    const config = { 'ember/no-side-effects': [2], 'ember/no-tracked-properties-from-args': [0] }
    const out = await doctor(
      { 'web/package.json': EMBER, 'web/app/a.gts': 'x\n', [ESLINT]: '' },
      { eslint: JSON.stringify({ rules: config }) },
    )
    expect(out).toContain('Standard linters')
    expect(out).toMatch(
      /^ {2}eslint +present +rules of the ember guide that are off: ember\/no-tracked-properties-from-args \(web\/app\/a\.gts\)\. They need: npm install --save-dev eslint-plugin-ember$/m,
    )
    expect(out).toMatch(
      /^ {2}ember-template-lint +missing +Install: npm install --save-dev ember-template-lint$/m,
    )
    expect(out).toMatch(/^Missing standard linters: ember-template-lint\. /m)
    expect(out).not.toMatch(/brakeman|golangci-lint/)
  })

  it('says when each guide rule is on, and when the config is not readable', async () => {
    const files = { 'a.py': 'x\n' }
    const codes = ['B006', 'E722', 'S110', 'S113', 'S602', 'ASYNC251']
    const settings = `linter.rules.enabled = [\n${codes.map(c => `\tname (${c}),`).join('\n')}\n]\n`
    expect(await doctor(files, { ruff: settings })).toMatch(
      /^ {2}ruff +present +each rule of the python guide that it checks is on$/m,
    )
    expect(await doctor(files, { ruff: '1' })).toMatch(
      /^ {2}ruff +present +the rules of its config are not readable$/m,
    )
  })

  it('asks RuboCop for the state of each rule of the guide', async () => {
    const calls: string[][] = []
    await doctor({ 'a.rb': 'x\n' }, { rubocop: '' }, calls)
    const { rules } = loadSpec().standard.find(s => s.tool === 'rubocop')!
    expect(calls).toContainEqual(['rubocop', '--show-cops', rules.join(',')])
  })

  it('asks for the linters of Rails only in a repo with Rails, and gives the license of Brakeman', async () => {
    const plain = await doctor({ 'a.rb': 'x\n', Gemfile: "gem 'rack'\n" }, {})
    expect(plain).toMatch(/rubocop +missing/)
    expect(plain).not.toContain('brakeman')
    const rails = await doctor({ 'a.rb': 'x\n', Gemfile: 'gem "rails", "~> 8"\n' }, {})
    expect(rails).toMatch(/^ {2}brakeman +missing .*gem install brakeman.*license/m)
  })
})

describe('quality doctor --json', () => {
  const json = async (files: Record<string, string>, tools: Record<string, string>) =>
    JSON.parse(await doctor(files, tools, [], ['--json']))
  const rails = { 'a.rb': 'x\n', Gemfile: "gem 'rails'\n" }

  it('gives the metrics with no tool, with the reason', async () => {
    const [ruby] = (await json(rails, {})).languages
    expect(ruby.notMeasured).toEqual([
      { metrics: ['CQ-COUP'], why: loadSpec().languages.ruby!.couplingNote },
    ])
    const [solidity] = (await json({ 'a.sol': 'x\n' }, {})).languages
    expect(solidity.notMeasured[0].metrics).toEqual(['CQ-BRANCH', 'CQ-SIMP'])
  })

  it('gives the guide rules that are off, or null when the config is not readable', async () => {
    const on = 'Rails/Date:\n  Enabled: true\n'
    const { standard } = await json(rails, { rubocop: on })
    expect(standard[1]).toEqual({
      tool: 'rubocop',
      guide: 'ruby',
      file: 'a.rb',
      present: true,
      rules: ['Rails/UniqueValidationWithoutIndex', 'Rails/TimeZone', 'Rails/Date'],
      off: ['Rails/UniqueValidationWithoutIndex', 'Rails/TimeZone'],
      plugin: 'gem install rubocop-rails',
    })
    expect(standard[2]).toMatchObject({ tool: 'brakeman', present: false, rules: [] })
    expect(standard[2].note).toContain('license')
    expect((await json(rails, { rubocop: 'Oops' })).standard[1].off).toBeNull()
  })
})
