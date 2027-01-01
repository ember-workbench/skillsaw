import { execFileSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { parseDeployArgs } from '../../src/commands/deploy'
import { ladderCommand, parseLadderArgs } from '../../src/commands/ladder'
import { qualityCommand } from '../../src/commands/quality'
import { realExec } from '../../src/polish/exec'
import type { Command, IO } from '../../src/core/command'
import type { Run } from '@skillsaw/analysis'

function repo(files: Record<string, string> = {}) {
  const root = mkdtempSync(join(tmpdir(), 'commands-'))
  for (const [path, text] of Object.entries(files)) write(root, path, text)
  return root
}
function write(root: string, path: string, text: string) {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}
const config = (raw: object) => ({ '.skillsaw/config.json': JSON.stringify(raw) })

async function capture(cwd: string, use: (io: IO) => Promise<number> | number) {
  const out: string[] = []
  const err: string[] = []
  const code = await use({ cwd, out: l => out.push(l), err: l => err.push(l) })
  return { code, out: out.join('\n'), err: err.join('\n') }
}
const run = (cwd: string, ...argv: string[]) => capture(cwd, io => main(argv, io))
const runOf = (command: Command, cwd: string, ...argv: string[]) =>
  capture(cwd, io => command.run(argv, io))

const PLAYWRIGHT = { 'r.json': '{"config":{},"suites":[]}' }

describe('a bad call of a command', () => {
  it.each([
    ['design', 'use `design show`'],
    ['design mockup', 'design mockup needs the path of the new file'],
    ['design check', 'design check needs one file or more'],
    ['design refresh', 'design refresh needs one file or more'],
    ['e2e', 'use e2e verify'],
    ['e2e verify --report r.txt', 'e2e verify needs a Playwright JSON report'],
    ['e2e verify', 'e2e verify needs a Playwright JSON report'],
    ['e2e verify --report r.json --threshold 2', '--threshold is a part of the pixels'],
    ['e2e verify --report r.json --threshold=-1', '--threshold is a part of the pixels'],
    ['e2e verify --report r.json --threshold x', '--threshold is a part of the pixels'],
    ['e2e verify --report r.json --no-design=', '--no-design needs a reason'],
    ['e2e verify --report r.json --design', '--design needs a value'],
    ['idea', 'use `idea new`'],
    ['idea new', 'use `idea new`'],
    ['idea new a', '--title is necessary'],
    ['idea new a --title T', '--owner is necessary'],
    ['idea ui a', 'use `idea new`'],
    ['idea ui a b', '--title is necessary'],
    ['idea build', 'use `idea new`'],
    ['idea check', 'use `idea new`'],
    ['idea new a --title', '--title needs a value'],
    ['index', 'index needs a kind: '],
    ['index nope', 'index needs a kind: '],
    ['livery', 'use `livery show` or `livery set`'],
    ['livery set', 'livery set needs one flag or more'],
    ['prose', 'use prose check <file>'],
    ['prose check', 'prose check needs a file'],
    ['prose check no.md', 'no.md does not exist'],
    ['publish', 'use `publish <page> [--json]`'],
    ['publish a b', 'use `publish <page> [--json]`'],
    ['publish a --out x', '--out is for `publish tree`'],
    ['publish a --assets cdn', '--assets is for `publish tree`'],
    ['publish tree x', 'use `publish tree [--assets'],
    ['publish tree --assets x', '--assets must be cdn or files'],
    ['quality', 'use `quality doctor`'],
    ['quality check', 'quality check needs the path of a report page'],
    ['tracker', 'use `tracker show`'],
    ['tracker set', 'tracker set needs one flag or more'],
    ['tracker set --issue-url https://x.dev/issue', '--issue-url must be an https URL with {id}'],
    ['tracker set --issue-url http://x.dev/{id}', '--issue-url must be an https URL with {id}'],
    ['tracker url', 'use `tracker url <file>`'],
    ['tracker url a.html --part x', 'a.html is not there, so --part cannot be checked'],
    ['tree', 'use `tree build`'],
    ['tree publish-record', 'tree publish-record needs a key'],
    ['tree publish-record tree', '--url is necessary'],
  ])('%s: %s', async (line, message) => {
    const r = await run(repo(PLAYWRIGHT), ...line.split(' '))
    expect(r.err).toContain(`error: ${message}`)
    expect(r).toMatchObject({ code: 2, out: '' })
  })

  it.each([
    ['deploy', 'use `deploy show`'],
    ['deploy toString', 'use `deploy show`'],
    ['deploy init x', 'deploy init takes no argument'],
    ['ladder', 'use `ladder check`'],
    ['ladder init x', 'ladder init takes no argument'],
    ['ladder show x', 'ladder show takes no argument'],
  ])('%s, with code 3: %s', async (line, message) => {
    const r = await run(repo(), ...line.split(' '))
    expect(r.err).toContain(`error: ${message}`)
    expect(r.code).toBe(3)
  })

  it('names the design set flag that is necessary, and a mock-up that is absent', async () => {
    const root = repo({
      ...config({ design: { name: 'S', tokens: ['t.css'] } }),
      't.css': ':root{}',
    })
    expect((await run(root, 'design', 'set')).err).toContain('design set needs one flag or more')
    expect((await run(root, 'design', 'check', 'no.html')).err).toContain('no.html does not exist')
  })
})

describe('the arguments of deploy and ladder', () => {
  const deploy = (line: string) => parseDeployArgs('run', line.split(' '))
  const ladder = (line: string) => parseLadderArgs(line.split(' '))

  it('reads each flag of deploy', () => {
    expect(
      deploy('web --ci --yes --json --dry-run --rung auto --answer a=done --answer a.b=na'),
    ).toEqual({
      action: 'run',
      target: 'web',
      ci: true,
      yes: true,
      json: true,
      dryRun: true,
      rung: 'auto',
      answers: { a: 'done', 'a.b': 'na' },
      accept: {},
    })
    expect(deploy('--accept a --reason r --accept b --reason s').accept).toEqual({ a: 'r', b: 's' })
    expect(deploy('--rung fix')).toMatchObject({ rung: 'fix', ci: false })
  })

  it.each([
    ['--rung', '--rung needs a value'],
    ['--rung big', '--rung must be auto or one of patch, fix, win, feature'],
    ['--answer a=yes', '--answer must be <id>=done, <id>=no or <id>=na, not a=yes'],
    ['--reason r', '--reason comes after --accept <id>'],
    ['--accept a', '--accept a needs --reason <text>'],
    ['--nope', 'deploy has no argument --nope'],
    ['a b', 'give one target'],
  ])('deploy refuses %s', (line, message) => {
    expect(() => deploy(line)).toThrow(message)
  })

  it('reads each flag of ladder check', () => {
    expect(
      ladder(
        '--json --claim win --keep patch --base b --reason r --slug s --answer q=yes --answer p=no',
      ),
    ).toEqual({
      claim: 'win',
      keep: 'patch',
      base: 'b',
      reason: 'r',
      slug: 's',
      answers: { q: true, p: false },
      json: true,
    })
  })

  it.each([
    ['--claim', '--claim needs a value'],
    ['--claim big', '--claim must be one of patch, fix, win, feature'],
    ['--keep big', '--keep must be one of patch, fix, win, feature'],
    ['--answer q', '--answer must be <id>=yes or <id>=no, not q'],
    ['--reason r', '--reason goes with --keep'],
    ['web', 'ladder check has no argument web'],
  ])('ladder check refuses %s', (line, message) => {
    expect(() => ladder(line)).toThrow(message)
  })

  it('gives an error that is not of the user to the caller', async () => {
    const broken = ladderCommand(() => {
      throw new Error('a defect')
    })
    const root = repo()
    await run(root, 'ladder', 'init')
    await expect(runOf(broken, root, 'check')).rejects.toThrow('a defect')
  })

  it('prints the branch of --slug in the JSON of ladder check', async () => {
    const root = repo({ 'a.txt': 'a\n' })
    const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args])
    git('init', '-q', '-b', 'main')
    git('add', '-A')
    git('-c', 'user.name=A', '-c', 'user.email=a@example.com', 'commit', '-qm', 'one')
    await run(root, 'ladder', 'init')
    const check = async (...argv: string[]) =>
      JSON.parse((await runOf(ladderCommand(realExec), root, 'check', '--json', ...argv)).out)
    expect((await check('--slug', 'my-change')).branch).toContain('my-change')
    expect(await check()).not.toHaveProperty('branch')
  })
})

describe('the output of a command', () => {
  it('writes a warning when gh has no login for the owner of the deploy', async () => {
    const root = repo()
    const r = await run(root, 'deploy', 'init')
    expect(r.code).toBe(0)
    expect(r.out).toBe('Wrote a starter deploy key to .skillsaw/config.json.')
    const { owner } = JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8')).deploy
    expect(r.err.includes('warning: gh has no login')).toBe(!owner)
    const again = await run(root, 'deploy', 'init')
    expect(again).toMatchObject({ code: 3 })
    expect(again.err).toContain('.skillsaw/config.json has a deploy key')
  })

  it('prints the target of docs and its place', async () => {
    const root = repo()
    const set = ['docs', 'set', '--target', 'notion', '--place', 'https://notion.so/x']
    const r = await run(root, ...set)
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out)).toMatchObject({ target: 'notion', place: 'https://notion.so/x' })
    expect(r.err).toContain('target: notion at https://notion.so/x')
    expect((await run(repo(), 'docs', 'show')).err).toMatch(/target: claude$/)
  })

  it('prints no open work and no pages for an empty repo', async () => {
    const root = repo()
    expect(await run(root, 'next')).toEqual({ code: 0, out: 'no open work', err: '' })
    expect(await run(root, 'next', '--json')).toEqual({ code: 0, out: '[]', err: '' })
    expect((await run(root, 'tree', 'show')).out).toBe('no pages')
    expect((await run(root, 'tree', 'build')).out).toBe('no pages: nothing to build')
  })

  it('prints the count of the records of an index', async () => {
    const root = repo()
    expect((await run(root, 'index', 'note')).out).toBe('docs/notes/index.html: 0 records')
    await run(root, 'idea', 'new', 'a', '--title', 'T', '--owner', 'O')
    expect((await run(root, 'index', 'idea')).out).toBe('docs/ideas/index.html: 1 record')
    expect((await run(root, 'publish', 'tree')).out).toMatch(/: 1 page, \d+ files, [\d.]+ [KM]B\n/)
  })

  it('reads the standard input for prose check -, and an absent input is empty', async () => {
    const root = repo({ 'a.md': 'The cat sat.\n' })
    expect(await run(root, 'prose', 'check', '-', 'a.md')).toMatchObject({ code: 0 })
    expect(await run(root, 'prose', 'hook')).toEqual({ code: 0, out: '', err: '' })
  })

  it('keeps an old rule that git tracks in a local install, and tells of AGENTS.md', async () => {
    const root = repo({ 'AGENTS.md': '# Mine\n' })
    const git = (...args: string[]) => execFileSync('git', ['-C', root, ...args])
    git('init', '-q')
    git('add', '-A')
    const dry = await run(root, 'install', '--local', '--dry-run')
    expect(dry.out).toMatch(/Would write \d+ files\.$/)
    expect(existsSync(join(root, '.claude'))).toBe(false)
    const r = await run(root, 'install', '--local')
    expect(r.out).toContain('Local install: git does not show these files.')
    expect(r.out).toContain('AGENTS.md: git tracks it, so it stays as it is.')
    expect(readFileSync(join(root, 'AGENTS.md'), 'utf8')).toBe('# Mine\n')
  })

  it('installs for one person only in a git repo, and keeps an old rule that git tracks there', async () => {
    const none = repo()
    const refused = await run(none, 'install', '--local')
    expect(refused).toMatchObject({ code: 2, out: '' })
    expect(existsSync(join(none, '.claude'))).toBe(false)

    const old = '.claude/rules/skillsaw-interviews.md'
    const make = () => {
      const root = repo({ 'AGENTS.md': '# Mine\n', [old]: '# old\n' })
      execFileSync('git', ['-C', root, 'init', '-q'])
      execFileSync('git', ['-C', root, 'add', '-A'])
      return root
    }
    const local = make()
    expect((await run(local, 'install', '--local')).out).toContain(`Kept ${join(local, old)}: git`)
    expect(existsSync(join(local, old))).toBe(true)
    // The next install in a local repo needs no flag to keep it.
    expect((await run(local, 'install')).out).toContain(`Kept ${join(local, old)}: git`)
    const team = make()
    expect((await run(team, 'install')).out).toContain(`Removed ${join(team, old)}`)
    expect(readFileSync(join(team, 'AGENTS.md'), 'utf8')).toMatch(/^# Mine\n\n<!--/)
  })

  it('prints the own link and the link in the bundle of a page', async () => {
    const root = repo(config({ tracker: { pagesUrl: 'https://pages.example.com/repo/' } }))
    const page = 'docs/ideas/2026-12-01-a'
    const words = ['--title', 'T', '--owner', 'O', '--date', '2026-12-01']
    await run(root, 'idea', 'new', 'a', ...words)
    const url = (...argv: string[]) => run(root, 'tracker', 'url', ...argv)
    expect((await url(page, '--team')).err).toContain(`${page} has no claude.ai link: publish it`)
    const own = 'https://claude.ai/code/artifact/own'
    await run(root, 'tree', 'publish-record', page, '--url', own)
    expect((await url(page, '--team')).out).toBe(own)
    expect((await url(page)).out).toBe(`https://pages.example.com/repo/${page}/index.html`)

    const first = (await run(root, 'publish', 'tree')).out
    expect(first).toContain('  tree.json records no bundle: publish each file')
    expect(JSON.parse((await run(root, 'publish', 'tree', '--json')).out)).toMatchObject({
      pages: 1,
    })
    const bundle = 'https://claude.ai/code/artifact/all'
    const recorded = await run(root, 'tree', 'publish-record', 'tree', '--url', bundle)
    expect(recorded.out).toMatch(/^tree: published at \S+, 1 page, \d+ assets$/)
    expect((await url(page, '--team')).out).toContain(`${bundle}#`)
    expect((await run(root, 'publish', 'tree')).out).not.toContain('records no bundle')
    expect((await url(page)).out).toMatch(
      /^https:\/\/pages\.example\.com\/repo\/docs\/.*#.*2026-12-01-a/,
    )
  })
})

describe('quality doctor', () => {
  /** The text before the metrics and the limits, which `quality/commands.test.ts` checks. */
  const tools = (out: string) => out.split('\n\nMetrics\n')[0]!

  it('names the languages when the repo has no file of one, and when git fails', async () => {
    const none: Run = () => null
    const r = await runOf(qualityCommand(none), repo(), 'doctor')
    expect(r.code).toBe(0)
    expect(tools(r.out)).toMatch(
      /^No file of a language that skillsaw measures\. Languages: .+, .+\.$/,
    )
  })

  it('tells of a metric with no tool, for each language', async () => {
    const files = ['a.rb', 'a.ts', 'a.sol']
    const all: Run = (cmd, args) => ({
      code: 0,
      stdout: args.includes('ls-files') ? files.join('\0') : `${cmd} 1.0`,
      stderr: '',
    })
    const r = await runOf(qualityCommand(all), repo(), 'doctor')
    const health = 'lizard       present  CQ-HEALTH, CQ-CC, CQ-FLOC, CQ-PARAM, CQ-NEST, CQ-LOC'
    expect(tools(r.out).split('\n')).toEqual([
      'TypeScript and JavaScript',
      `  ${health}`,
      '  eslint       present  CQ-BRANCH, CQ-SIMP',
      '  skillsaw     present  CQ-COUP',
      'Ruby',
      `  ${health}`,
      '  rubocop      present  CQ-BRANCH, CQ-SIMP',
      '  (no tool)    not measured  CQ-COUP. Ruby loads constants with no import statement, so no standard tool gives a file graph.',
      'Solidity',
      `  ${health}`,
      '  (no tool)    not measured  CQ-BRANCH, CQ-SIMP. No linter of the list gives these metrics for Solidity.',
      '  skillsaw     present  CQ-COUP',
      '',
      'All tools are present.',
      '',
      'Standard linters',
      '  eslint               missing  Install: npm install --save-dev eslint',
      '  rubocop              missing  Install: gem install rubocop',
      'Missing standard linters: eslint, rubocop. Only the reviewer checks their rules.',
    ])
  })
})
