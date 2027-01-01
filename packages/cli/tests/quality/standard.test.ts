// The standard linters of `quality doctor`, and the rules of the review guides that they check.
import { describe, expect, it } from 'vitest'
import { qualityCommand } from '../../src/commands/quality'
import { loadSpec, realRun, type Run } from '@skillsaw/analysis'
import { repoOf } from './helpers'

/** Runs `doctor` with the output of each tool that is present. */
async function doctor(
  files: Record<string, string>,
  tools: Record<string, string | ((args: string[]) => string)>,
  calls: string[][] = [],
  flags: string[] = [],
  code = 0,
) {
  const root = repoOf(files, {})
  const run: Run = (cmd, args, opts) => {
    if (cmd === 'git') return realRun(cmd, args, opts)
    const name = cmd.split('/').at(-1)!
    calls.push([name, ...args])
    const tool = tools[name]
    if (tool === undefined) return null
    return { code: 0, stdout: typeof tool === 'string' ? tool : tool(args) }
  }
  const out: string[] = []
  const io = { cwd: root, out: (s: string) => out.push(s), err: () => {} }
  expect(await qualityCommand(run).run(['doctor', ...flags], io as never)).toBe(code)
  return out.join('\n')
}

const EMBER = '{"devDependencies":{"ember-source":"6","eslint":"10"}}'
const RUFF = '[tool.ruff.lint]\nselect = ["E"]\n'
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
      /^ {2}ember-template-lint +missing +Install: npm install --save-dev eslint-plugin-ember, and put eslint-plugin-ember\/configs\/template-lint-migration in the ESLint config\. Or: npm install --save-dev ember-template-lint\. Not in: web$/m,
    )
    expect(out).toMatch(/^Missing standard linters: ember-template-lint\. /m)
    expect(out).not.toMatch(/brakeman|golangci-lint/)
  })

  it('says when each guide rule is on, and when the config is not readable', async () => {
    const files = { 'a.py': 'x\n', 'pyproject.toml': RUFF }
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
    await doctor({ 'a.rb': 'x\n', '.rubocop.yml': '' }, { rubocop: '' }, calls)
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

describe('the template rules of an Ember app', () => {
  const ALL = ['no-invalid-interactive', 'require-input-label', 'require-valid-alt-text']
  const MIGRATION = `import lint from 'eslint-plugin-ember/configs/template-lint-migration'
export default [...lint]
`
  const APP = { 'web/package.json': EMBER, 'web/app/a.gts': 'x\n', [ESLINT]: '' }
  const printed = (rules: string[]) =>
    JSON.stringify({
      rules: Object.fromEntries([
        ...['ember/no-side-effects', 'ember/no-tracked-properties-from-args'].map(r => [r, [2]]),
        ...rules.map(r => [`ember/template-${r}`, [2]]),
      ]),
    })
  const row = (out: string) => out.split('\n').find(l => l.startsWith('  ember-template-lint '))

  it.each([
    ['web/eslint.config.js', MIGRATION],
    ['eslint.config.mjs', MIGRATION],
    ['web/eslint.config.ts', "export default [{ rules: { 'ember/template-no-action': 2 } }]\n"],
  ])('accepts the ESLint config of the package or of a folder above: %s', async (file, text) => {
    const files = { ...APP, [file]: text }
    const out = await doctor(files, { eslint: printed(ALL) }, [], ['--check'])
    expect(row(out)).toBe(
      '  ember-template-lint  present  ESLint has its rules. Each rule of the ember guide that it checks is on',
    )
    expect(out).not.toContain('Missing standard linters')
  })

  it('names a rule that the ESLint config has off, with its name in ESLint', async () => {
    const files = { ...APP, 'web/eslint.config.js': MIGRATION }
    const on = { eslint: printed(ALL.slice(1)) }
    expect(row(await doctor(files, on))).toMatch(
      /Rules of the ember guide that are off: ember\/template-no-invalid-interactive \(web\/app\/a\.gts\)$/,
    )
    expect(await doctor(files, on, [], ['--check'], 1)).toMatch(
      /^ {2}ember-template-lint: rules of the ember guide are off: ember\/template-no-invalid-interactive$/m,
    )
    for (const rule of ['no-invalid-interactive', 'ember/template-no-invalid-interactive']) {
      const skip = JSON.stringify({ quality: { standard: { skip: { [rule]: 'A map.' } } } })
      await doctor({ ...files, '.skillsaw/config.json': skip }, on, [], ['--check'])
    }
  })

  it('reads another file when the ESLint config ignores the first file', async () => {
    const copies = ['a', 'b', 'c'].map(n => [`web/app/copied/${n}.gts`, 'x\n'])
    const files = {
      ...APP,
      'web/eslint.config.js': MIGRATION,
      ...Object.fromEntries(copies),
      'web/app/own.gts': 'x\n',
    }
    delete (files as Record<string, string>)['web/app/a.gts']
    const eslint = (args: string[]) =>
      args.at(-1)!.includes('copied/') ? 'undefined\n' : printed(ALL)
    expect(row(await doctor(files, { eslint }, [], ['--check']))).toMatch(
      /Each rule of the ember guide that it checks is on$/,
    )
    // With no file that ESLint reads, no rule is on.
    expect(row(await doctor(files, { eslint: 'undefined\n' }))).toMatch(
      /guide that are off: .*\(web\/app\/copied\/a\.gts\)$/,
    )
  })

  it('reads a component before a config file, which can have other rules', async () => {
    const files = {
      ...APP,
      'package.json': EMBER,
      'vitest.config.ts': 'x\n',
      'web/app/a.config.ts': 'x\n',
      'web/eslint.config.js': MIGRATION,
    }
    const calls: string[][] = []
    await doctor(files, { eslint: printed(ALL) }, calls)
    const read = calls.filter(c => c.includes('--print-config')).map(c => c.at(-1))
    expect(new Set(read)).toEqual(new Set(['app/a.gts']))
  })

  it('does not accept a config without the template rules', async () => {
    const files = { ...APP, 'web/eslint.config.js': 'export default []\n' }
    const out = await doctor(files, { eslint: printed([]) }, [], ['--check'], 1)
    expect(out).toMatch(/^ {2}ember-template-lint: it is not in web$/m)
  })

  it('says that the rules are off for a template that the ESLint config does not read', async () => {
    const files = {
      'web/package.json': EMBER,
      'web/app/a.hbs': 'x\n',
      [ESLINT]: '',
      'web/eslint.config.js': MIGRATION,
    }
    const out = await doctor(files, { eslint: 'undefined\n' })
    expect(row(out)).toContain('that are off: ember/template-no-invalid-interactive, ')
  })

  it('reads ember-template-lint in a repo that uses it, with its names of the rules', async () => {
    const files = {
      'package.json': '{"devDependencies":{"ember-source":"6","ember-template-lint":"7"}}',
      'app/a.hbs': 'x\n',
      'eslint.config.js': MIGRATION,
      'node_modules/.bin/ember-template-lint': '',
    }
    const rules = {
      'no-invalid-interactive': { severity: 2 },
      'require-input-label': { severity: 0 },
    }
    const out = await doctor(files, { 'ember-template-lint': JSON.stringify({ rules }) })
    expect(row(out)).toMatch(
      /present +rules .* off: require-input-label, require-valid-alt-text \(/,
    )
    expect(out).not.toContain('ESLint has its rules')
  })

  it('accepts one package with each linter, and names the package with none', async () => {
    const files = {
      ...APP,
      'web/eslint.config.js': MIGRATION,
      'old/package.json': '{"devDependencies":{"ember-source":"4","ember-template-lint":"7"}}',
      'old/app/a.hbs': 'x\n',
      'none/package.json': EMBER,
      'none/app/a.hbs': 'x\n',
    }
    const out = await doctor(files, {})
    expect(row(out)).toMatch(/^ {2}ember-template-lint {2}present .*Not in: none$/)
  })
})

describe('the linters that the repo has', () => {
  const TS = { 'src/a.ts': 'x\n', 'package.json': '{"name":"a"}' }
  const row = (out: string, tool: string) => out.split('\n').find(l => l.startsWith(`  ${tool} `))
  const standard = (out: string) => out.slice(out.indexOf('Standard linters'))

  it('expects ESLint in a TypeScript repo with no Ember', async () => {
    expect(row(standard(await doctor(TS, {})), 'eslint')).toMatch(
      /missing +Install: npm install --save-dev eslint$/,
    )
  })

  it('shows a linter of the machine as missing when the repo does not have it', async () => {
    const calls: string[][] = []
    const out = standard(await doctor({ ...TS, 'b.py': 'x\n' }, { eslint: '{}', ruff: '' }, calls))
    expect(row(out, 'eslint')).toContain('missing')
    expect(row(out, 'ruff')).toContain('missing')
    expect(calls.filter(c => c.includes('--show-settings'))).toEqual([])
  })

  it('shows a linter that the repo has and the machine does not', async () => {
    const out = await doctor({ ...TS, 'package.json': '{"devDependencies":{"eslint":"10"}}' }, {})
    expect(row(standard(out), 'eslint')).toMatch(
      /not installed +Install the packages of the repo\.$/,
    )
    expect(out).not.toContain('Missing standard linters')
  })

  it('names the packages with no linter', async () => {
    const out = await doctor(
      {
        'app/package.json': '{"devDependencies":{"eslint":"10"}}',
        'app/src/a.ts': 'x\n',
        'server/package.json': '{}',
        'server/src/b.ts': 'x\n',
        // No linter reads these files.
        'types/package.json': '{}',
        'types/index.d.ts': 'x\n',
        'e2e/package.json': '{}',
        'e2e/tests/c.test.ts': 'x\n',
      },
      { eslint: '' },
    )
    expect(row(standard(out), 'eslint')).toMatch(/present +Not in: server$/)
  })

  it('accepts one linter at the root for all the packages', async () => {
    const out = await doctor(
      {
        'package.json': '{"devDependencies":{"eslint":"10"}}',
        'packages/a/package.json': '{}',
        'packages/a/src/a.ts': 'x\n',
      },
      { eslint: '' },
    )
    expect(row(standard(out), 'eslint')).toMatch(/present$/)
  })

  it('does not ask twice for ESLint in an Ember app', async () => {
    const files = { 'package.json': EMBER, 'app/a.ts': 'x\n' }
    const out = standard(await doctor(files, {}))
    expect(out.split('\n').filter(l => l.startsWith('  eslint '))).toHaveLength(1)
  })
})

describe('quality doctor --check', () => {
  const PY = { 'a.py': 'x\n', 'pyproject.toml': RUFF }
  const settings = (...codes: string[]) =>
    `linter.rules.enabled = [\n${codes.map(c => `\tname (${c}),`).join('\n')}\n]\n`
  const most = ['B006', 'E722', 'S110', 'S602', 'ASYNC251']
  const check = (files: Record<string, string>, tools: Record<string, string>, code: number) =>
    doctor(files, tools, [], ['--check'], code)
  const skip = (value: unknown) => ({
    '.skillsaw/config.json': JSON.stringify({ quality: { standard: { skip: value } } }),
  })

  it('passes when the repo has each linter and each guide rule is on', async () => {
    const out = await check(PY, { ruff: settings(...most, 'S113') }, 0)
    expect(out).toMatch(/^Each standard linter is in the repo, with the rules of its guide\.$/m)
  })

  it('fails for a linter that is missing, and for a package with none', async () => {
    expect(await check({ 'a.ts': 'x\n' }, { eslint: '' }, 1)).toMatch(
      /^ {2}eslint: the repo does not have it$/m,
    )
    const files = {
      'a/package.json': '{"devDependencies":{"eslint":"10"}}',
      'a/a.ts': 'x\n',
      'b/package.json': '{}',
      'b/b.ts': 'x\n',
    }
    expect(await check(files, { eslint: '' }, 1)).toMatch(/^ {2}eslint: it is not in b$/m)
  })

  it('names the packages when the Ember app has ESLint and the server does not', async () => {
    const files = {
      'app/package.json': EMBER,
      'app/a.ts': 'x\n',
      'server/package.json': '{}',
      'server/b.ts': 'x\n',
    }
    const out = await check(files, {}, 1)
    expect(out).toMatch(/^ {2}eslint: it is not in server$/m)
    expect(out).not.toContain('eslint: the repo does not have it')
  })

  it('accepts a package that the team skips, and still checks the others', async () => {
    const files = {
      ...PY,
      'pyproject.toml': '',
      'lib/a.py': 'x\n',
      'lib/pyproject.toml': RUFF,
      'spikes/b.py': 'x\n',
      'spikes/pyproject.toml': '',
    }
    const on = { ruff: settings(...most, 'S113') }
    expect(await check(files, on, 1)).toMatch(
      /^ {2}ruff: it is not in the root of the repo, spikes$/m,
    )
    const reasons = { 'ruff@spikes': 'A trial.', 'ruff@.': 'One script.' }
    const out = await check({ ...files, ...skip(reasons) }, on, 0)
    expect(out).toMatch(/^ {2}ruff@spikes: A trial\.$/m)
    await check({ ...files, ...skip({ 'ruff@spikes': 'A trial.' }) }, on, 1)
  })

  it('fails for a rule that is off, and for a config that it cannot read', async () => {
    expect(await check(PY, { ruff: settings(...most) }, 1)).toMatch(
      /^ {2}ruff: rules of the python guide are off: S113$/m,
    )
    expect(await check(PY, { ruff: 'Oops' }, 1)).toMatch(
      /^ {2}ruff: the rules of its config are not readable$/m,
    )
    expect(await check(PY, {}, 1)).toMatch(
      /^ {2}ruff: it is not installed, so its rules are not readable$/m,
    )
  })

  it('accepts a linter and a rule that the team skips, and shows the reason', async () => {
    const files = {
      ...PY,
      'b.ts': 'x\n',
      ...skip({ eslint: 'Biome checks it.', S113: 'No HTTP.' }),
    }
    const out = await check(files, { ruff: settings(...most) }, 0)
    expect(out).toMatch(/^ {2}eslint +skipped$/m)
    expect(out).toMatch(/^ {2}eslint: Biome checks it\.$/m)
    expect(out).toMatch(/^ {2}S113: No HTTP\.$/m)
    expect(out).not.toContain('Missing standard linters')
  })

  it('does not fail for Brakeman, which can need a paid license', async () => {
    const files = {
      'a.rb': 'x\n',
      Gemfile: "gem 'rails'\n",
      ...skip({ rubocop: 'Standard checks it.' }),
    }
    await check(files, {}, 0)
  })

  it('refuses a name that it does not know, and a skip with no reason', async () => {
    await expect(check({ ...PY, ...skip({ rufff: 'x' }) }, {}, 2)).rejects.toThrow(
      '.skillsaw/config.json: quality.standard.skip: rufff is not a standard linter or a rule of a guide',
    )
    for (const reason of ['', '  ', true])
      await expect(check({ ...PY, ...skip({ ruff: reason }) }, {}, 2)).rejects.toThrow(
        'quality.standard.skip.ruff must be a reason',
      )
    await expect(check({ ...PY, ...skip({ 'ruff@gone': 'x' }) }, {}, 2)).rejects.toThrow(
      'ruff@gone: gone is not a folder of this repo',
    )
    await expect(check({ ...PY, ...skip(['ruff']) }, {}, 2)).rejects.toThrow(
      'quality.standard.skip must be an object',
    )
  })
})

describe('quality doctor --json', () => {
  const json = async (files: Record<string, string>, tools: Record<string, string>) =>
    JSON.parse(await doctor(files, tools, [], ['--json']))
  const rails = { 'a.rb': 'x\n', Gemfile: "gem 'rails'\ngem 'rubocop-rails'\n" }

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
      inRepo: true,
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
