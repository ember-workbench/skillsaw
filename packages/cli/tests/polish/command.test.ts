import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { polishCommand } from '../../src/commands/polish'
import type { AppDeps } from '../../src/polish/app'
import type { Exec } from '../../src/polish/exec'
import { DIFF, HEAD, KEY, fakeExec, fakeFetch, record, type Call } from './helpers'
import { LADDERS, ladderRepo, reportPage, reportUrl, seedLadders } from './ladder-fixture'

function repo(data: unknown = record()) {
  const root = mkdtempSync(join(tmpdir(), 'polish-cmd-'))
  writeFileSync(join(root, 'round.json'), JSON.stringify(data))
  return root
}

/** gh and git of a repo with a GitHub remote, a pull request 7 with DIFF, and a review that posts. */
const remote = (over: (c: Call) => ReturnType<Parameters<typeof fakeExec>[0]> = () => undefined) =>
  fakeExec(c => {
    const o = over(c)
    if (o) return o
    if (c.cmd === 'git' && c.args.includes('get-url'))
      return { stdout: 'git@github.com:acme/widget.git\n' }
    if (c.cmd === 'git' && c.args.includes('diff')) return { stdout: DIFF }
    if (c.args[0] === 'pr' && c.args[1] === 'diff') return { stdout: DIFF }
    if (c.args.includes('.head.sha')) return { stdout: HEAD }
    if (c.args.includes('repos/acme/widget/pulls/7/reviews'))
      return { stdout: '{"id":900,"html_url":"https://github.com/acme/widget/pull/7#r900"}' }
    if (c.args.some(a => a.includes('/reviews/900/comments')))
      return { stdout: '[{"id":11},{"id":12}]' }
    if (c.args.includes('graphql'))
      return {
        stdout: '{"data":{"repository":{"pullRequest":{"reviewThreads":{"nodes":[]}}}}}',
      }
    return undefined
  })

/** No app, no key and no network, so the machine of the developer does not change a test. */
const noApp = (over: Partial<AppDeps> = {}): AppDeps => ({
  fetch: fakeFetch().fetch,
  env: {},
  home: mkdtempSync(join(tmpdir(), 'polish-home-')),
  now: () => 1_800_000_000_000,
  ...over,
})

async function run(argv: string[], exec: Exec, root = repo(), deps = noApp()) {
  const out: string[] = []
  const err: string[] = []
  const io = { cwd: root, out: (l: string) => out.push(l), err: (l: string) => err.push(l) }
  const code = await polishCommand(exec, deps).run(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n'), root }
}

describe('polish review: the facts of the round (FR-10)', () => {
  const PAGES = 'https://fernbook.example/notebooks'
  const BASE = '118c42c5b0e1d2c3b4a5968778695a4b3c2d1e0f'
  /** git of a branch, with its base at BASE. */
  const onBranch = (branch: string) =>
    remote(c =>
      c.cmd === 'git' && c.args.includes('--show-current')
        ? { stdout: `${branch}\n` }
        : c.cmd === 'git' && c.args.includes('merge-base')
          ? { stdout: `${BASE}\n` }
          : undefined,
    )
  const history = (runs: { branch: string; base: string }[]) => ({
    schema: 1,
    runs: runs.map(r => ({
      time: '2026-12-01T10:00:00Z',
      date: '2026-12-01',
      head: 'abc1234',
      score: 70,
      direction: 'UP',
      important: 0,
      nit: 0,
      good: 0,
      author: 'Dana Okafor',
      ...r,
    })),
  })

  it('gives the body the crumbs, the base, the date and the history of the ladder', async () => {
    const root = await ladderRepo({ tracker: { pagesUrl: PAGES } })
    await seedLadders(root)
    writeFileSync(join(root, 'round.json'), JSON.stringify(record()))
    const g = onBranch('wi-3-export-dialog')
    const r = await run(
      ['review', '--record', 'round.json', '--pr', '7', '--base', 'main'],
      g.exec,
      root,
    )
    expect(r.code).toBe(0)
    const body = JSON.parse(r.out).review.body as string
    expect(body).toMatch(
      /^<sub>\[Notebooks\]\(https:\/\/fernbook\.example\/notebooks\/[^)]+#group-notebooks\) › \[Notebook Export Jobs\]\([^)]+\) › \[PRD\]\([^)]+\) › \[WI-3\]\([^)]+#WI-3\) › \[#219\]\(https:\/\/github\.com\/fernbook\/notebooks\/pull\/219\) › Round 2<\/sub>$/m,
    )
    expect(body).toContain('| `main` at `118c42c5b` | 2026-12-02 |')
    expect(body).toMatch(
      new RegExp(
        `^\\[Round 1 · 71 ▲\\]\\(${reportUrl(219, 1)}\\) → \\*\\*Round 2 · 74 ▲\\*\\* · \\[Knowledge base: WI-3\\]\\(https://fernbook\\.example/notebooks/[^)]+#p-[^)]+\\)$`,
        'm',
      ),
    )
    expect(g.calls.find(c => c.args.includes('merge-base'))!.args).toEqual([
      '-C',
      root,
      '-c',
      'core.quotePath=false',
      'merge-base',
      'main',
      HEAD,
    ])
  })

  it('links an earlier round with a report page in the quality folder in the history', async () => {
    const root = await ladderRepo({ tracker: { pagesUrl: PAGES } })
    const key = reportPage(root, '2026-12-01-wi-3-export-dialog', '2026-12-01')
    const wi3 = LADDERS['polish/wi-3-export-dialog']
    await seedLadders(root, {
      'polish/wi-3-export-dialog': { ...wi3, rungs: [{ ...wi3.rungs[0]!, url: key }] },
    })
    writeFileSync(join(root, 'round.json'), JSON.stringify(record()))
    const r = await run(
      ['review', '--record', 'round.json', '--pr', '7', '--base', 'main'],
      onBranch('wi-3-export-dialog').exec,
      root,
    )
    expect(r.code).toBe(0)
    expect(JSON.parse(r.out).review.body).toContain(
      `[Round 1 · 71 ▲](${PAGES}/docs/index.html#quality-2026-12-01-wi-3-export-dialog) → **Round 2 · 74 ▲**`,
    )
  })

  it('takes the base from the quality history of the branch, and the date of today with no ladder', async () => {
    const root = repo()
    mkdirSync(join(root, '.skillsaw'))
    writeFileSync(
      join(root, '.skillsaw/quality-history.json'),
      JSON.stringify(
        history([
          { branch: 'fix-retry', base: 'develop' },
          { branch: 'other', base: 'main' },
        ]),
      ),
    )
    const r = await run(
      ['review', '--record', 'round.json', '--pr', '7'],
      onBranch('fix-retry').exec,
      root,
    )
    const body = JSON.parse(r.out).review.body as string
    expect(body).toContain('| `develop` at `118c42c5b` | 2027-01-15 |')
    expect(body).not.toContain('<sub>[')
    expect(body).not.toContain('History of the branch')
  })

  it('takes the date of the head commit when tree.json has no rung for the round', async () => {
    const g = remote(c =>
      c.cmd === 'git' && c.args.includes('--format=%cs') ? { stdout: '2026-11-30\n' } : undefined,
    )
    const r = await run(['review', '--record', 'round.json', '--pr', '7'], g.exec)
    expect(JSON.parse(r.out).review.body).toContain('| Not known | 2026-11-30 |')
    expect(g.calls.find(c => c.args.includes('--format=%cs'))!.args.slice(-4)).toEqual([
      'show',
      '-s',
      '--format=%cs',
      HEAD,
    ])
  })

  it('says "Not known" with no base, and posts the same body', async () => {
    const r = await run(['review', '--record', 'round.json', '--pr', '7'], remote().exec)
    expect(JSON.parse(r.out).review.body).toContain('| Not known | 2027-01-15 |')
    const g = remote()
    await run(['review', '--record', 'round.json', '--pr', '7', '--post'], g.exec)
    const posted = g.calls.find(
      c =>
        c.args.includes('repos/acme/widget/pulls/7/reviews') &&
        (c.input as { event?: string })?.event,
    )!
    expect((posted.input as { body: string }).body).toContain('| Not known | 2027-01-15 |')
  })
})

describe('polish review', () => {
  it('prints the plan of the review with no --post, from the diff of the pull request', async () => {
    const g = remote()
    const r = await run(['review', '--record', 'round.json', '--pr', '7'], g.exec)
    expect(r.code).toBe(0)
    const plan = JSON.parse(r.out)
    expect(plan.review).toMatchObject({ commit_id: HEAD, event: 'COMMENT' })
    expect(plan.review.comments).toHaveLength(2)
    expect(plan.replies).toHaveLength(2)
    expect(plan.review.body).toContain('https://github.com/acme/widget/commit/3f9c2ab')
    expect(g.calls.find(c => c.args[1] === 'diff')!.args).toEqual([
      'pr',
      'diff',
      '7',
      '--repo',
      'acme/widget',
      '--color=never',
    ])
    expect(g.calls.some(c => c.args.includes('-X'))).toBe(false)
  })

  it('writes the plan to --out, and makes its folder', async () => {
    const r = await run(
      ['review', '--record', 'round.json', '--pr', '7', '--out', '.skillsaw/polish/b/round-2.json'],
      remote().exec,
    )
    expect(r.code).toBe(0)
    const path = join(r.root, '.skillsaw/polish/b/round-2.json')
    expect(JSON.parse(readFileSync(path, 'utf8')).review.comments).toHaveLength(2)
    expect(r.out).toBe('Plan: .skillsaw/polish/b/round-2.json')
  })

  it('uses the diff of --base when there is no pull request, with no links when the repo is not known', async () => {
    const g = remote(c =>
      c.cmd === 'git' && c.args.includes('get-url')
        ? { code: 2 }
        : c.cmd === 'gh'
          ? { code: 1 }
          : undefined,
    )
    const r = await run(['review', '--record', 'round.json', '--base', 'main'], g.exec)
    expect(r.code).toBe(0)
    expect(g.calls.find(c => c.args.includes('diff'))!.args).toEqual([
      '-C',
      r.root,
      '-c',
      'core.quotePath=false',
      'diff',
      '--no-color',
      '--no-ext-diff',
      `main...${HEAD}`,
    ])
    const plan = JSON.parse(r.out)
    expect(plan.review.comments).toHaveLength(2)
    expect(plan.review.body).not.toContain('https://')
  })

  it('posts the review with --post and prints its URL', async () => {
    const g = remote()
    const r = await run(['review', '--record', 'round.json', '--pr', '7', '--post'], g.exec)
    expect(r.code).toBe(0)
    expect(r.out).toContain('Review: https://github.com/acme/widget/pull/7#r900')
    expect(g.calls.filter(c => c.args.some(a => a.endsWith('/replies')))).toHaveLength(2)
  })

  it('exits 1 with the message when GitHub fails', async () => {
    const g = remote(c =>
      c.args.includes('repos/acme/widget/pulls/7/reviews')
        ? { code: 1, stdout: '{"message":"Bad credentials"}', stderr: 'gh: (HTTP 401)' }
        : undefined,
    )
    const r = await run(['review', '--record', 'round.json', '--pr', '7', '--post'], g.exec)
    expect(r.code).toBe(1)
    expect(r.err).toMatch(/\nerror: .*Bad credentials/)
  })

  it('gives a usage error for missing or wrong arguments', async () => {
    const usage = (argv: string[], exec: Exec = remote().exec) => run(argv, exec)
    await expect(usage(['review', '--pr', '7'])).rejects.toThrow(/--record is necessary/)
    await expect(usage(['review', '--record', 'round.json'])).rejects.toThrow(
      /needs --pr NUMBER or --base REF/,
    )
    await expect(usage(['review', '--record', 'round.json', '--pr', 'x'])).rejects.toThrow(
      /--pr must be a pull request number/,
    )
    await expect(
      usage(['review', '--record', 'round.json', '--base', 'main', '--post']),
    ).rejects.toThrow(/--post needs --pr/)
    await expect(usage(['nope'])).rejects.toThrow(UsageError)
    const noRepo = remote(c =>
      c.args.includes('get-url') || c.args[0] === 'repo' ? { code: 1 } : undefined,
    )
    await expect(
      usage(['review', '--record', 'round.json', '--pr', '7', '--post'], noRepo.exec),
    ).rejects.toThrow(/cannot find the GitHub repo: give --repo OWNER\/NAME/)
    const noDiff = remote(c =>
      c.args[1] === 'diff' ? { code: 1, stderr: 'no pull requests found' } : undefined,
    )
    await expect(
      usage(['review', '--record', 'round.json', '--pr', '7'], noDiff.exec),
    ).rejects.toThrow(/cannot get the diff: no pull requests found/)
  })

  it('refuses a record whose text is not STE, and posts nothing', async () => {
    const data = record()
    data.findings[0]!.remediation = 'The fix resets the count, not the timer.'
    const g = remote()
    const r = await run(
      ['review', '--record', 'round.json', '--pr', '7', '--post'],
      g.exec,
      repo(data),
    )
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/^round\.json: 1 problem/)
    expect(r.out).toMatch(/finding 1 \(src\/jobs\/retry\.ts\) remediation: STE-CONTRAST/)
    expect(g.calls.some(c => c.args.includes('repos/acme/widget/pulls/7/reviews'))).toBe(false)
  })

  it('refuses a record that does not list a review guide of the diff, and posts nothing', async () => {
    const root = repo()
    mkdirSync(join(root, 'src/jobs'), { recursive: true })
    mkdirSync(join(root, 'docs'))
    for (const f of ['REVIEW.md', 'src/jobs/Review.md', 'docs/REVIEW.md'])
      writeFileSync(join(root, f), '# Review\n')
    const g = remote()
    const r = await run(['review', '--record', 'round.json', '--pr', '7', '--post'], g.exec, root)
    expect(r.code).toBe(1)
    expect(r.out.split('\n')).toEqual([
      'round.json: 2 problems',
      '  - REVIEW.md: a review guide of the diff. Read it, check the diff against it, then add its path to "guides".',
      '  - src/jobs/Review.md: a review guide of the diff. Read it, check the diff against it, then add its path to "guides".',
    ])
    expect(g.calls.some(c => c.args.includes('repos/acme/widget/pulls/7/reviews'))).toBe(false)

    writeFileSync(
      join(root, 'round.json'),
      JSON.stringify({ ...record(), guides: ['REVIEW.md', './src/jobs/Review.md'] }),
    )
    const ok = await run(['review', '--record', 'round.json', '--pr', '7'], remote().exec, root)
    expect(ok.code).toBe(0)
    expect(JSON.parse(ok.out).review.body).toContain(
      '#### Review guides\n\n`REVIEW.md` · `src/jobs/Review.md`',
    )
  })

  it('refuses a bad record with one message', async () => {
    const root = repo({ ...record(), level: 'max' })
    await expect(
      run(['review', '--record', 'round.json', '--pr', '7'], remote().exec, root),
    ).rejects.toThrow(/round\.json: "level" must be one of low, medium, high/)
    expect(existsSync(join(root, 'plan.json'))).toBe(false)
    await expect(
      run(
        ['review', '--record', 'round.json', '--pr', '7'],
        remote().exec,
        repo({ ...record(), guides: ['../REVIEW.md'] }),
      ),
    ).rejects.toThrow(/round\.json: "guides" must be a list of paths inside the repo/)
  })
})

describe('polish review: a report in the quality folder (FR-4 of the Kiln links PRD)', () => {
  const KEY = 'quality/2026-12-04-feat-row-pinning'
  const PAGE = 'docs/quality/2026-12-04-feat-row-pinning/index.html'
  const BUNDLE = 'https://claude.ai/artifact/abc'

  /** A repo with the report page of KEY, a round record that names it, and the given files. */
  function reportRepo(files: Record<string, unknown> = {}, report = KEY) {
    const root = repo({ ...record(), report })
    mkdirSync(join(root, 'docs/quality/2026-12-04-feat-row-pinning'), { recursive: true })
    writeFileSync(join(root, PAGE), '<!doctype html><title>Report</title>')
    for (const [path, data] of Object.entries(files)) {
      mkdirSync(join(root, path, '..'), { recursive: true })
      writeFileSync(join(root, path), JSON.stringify(data))
    }
    return root
  }
  const planBody = async (root: string) => {
    const r = await run(['review', '--record', 'round.json', '--pr', '7'], remote().exec, root)
    expect(r.code).toBe(0)
    return JSON.parse(r.out).review.body as string
  }
  const tree = (published: unknown) => ({
    title: 'Knowledge base',
    owner: 'skillsaw',
    groups: [],
    place: {},
    published,
  })

  it('links the page in the bundle with the team link, and keeps the table of the findings', async () => {
    const root = reportRepo({
      'docs/tree.json': tree({ tree: { url: BUNDLE, hash: 'x', pages: {} } }),
      '.skillsaw/config.json': { tracker: { pagesUrl: 'https://ember-workbench.dev/skillsaw' } },
    })
    const body = await planBody(root)
    const team = `${BUNDLE}#quality-2026-12-04-feat-row-pinning`
    expect(body).toContain(`[Round 2](${team})`)
    expect(body).toContain(`\n\nThe quality report: ${team}\n\n`)
    expect(body).toContain(`The [quality report](${team}) also has the metrics by file`)
    expect(body).toContain('#### Findings of the round')
    expect(body.split('\n')[0]).toBe(
      '<!-- skillsaw:polish {"round":2,"report":"quality/2026-12-04-feat-row-pinning"} -->',
    )
  })

  it('gives the public link with no bundle link, and the path with neither', async () => {
    const pages = reportRepo({
      '.skillsaw/config.json': { tracker: { pagesUrl: 'https://ember-workbench.dev/skillsaw/' } },
    })
    expect(await planBody(pages)).toContain(
      '[Round 2](https://ember-workbench.dev/skillsaw/docs/index.html#quality-2026-12-04-feat-row-pinning)',
    )
    const neither = await planBody(reportRepo())
    expect(neither).toContain(`| \`${PAGE}\` |`)
    expect(neither).toContain(`\n\nThe quality report: \`${PAGE}\`\n\n`)
    expect(neither).not.toContain('[quality report]')
  })

  it('finds the page in the quality folder of the config', async () => {
    const root = reportRepo({ '.skillsaw/config.json': { docs: { quality: 'reports/quality' } } })
    mkdirSync(join(root, 'reports/quality/2026-12-04-feat-row-pinning'), { recursive: true })
    writeFileSync(
      join(root, 'reports/quality/2026-12-04-feat-row-pinning/index.html'),
      '<title>R</title>',
    )
    expect(await planBody(root)).toContain(
      '| `reports/quality/2026-12-04-feat-row-pinning/index.html` |',
    )
  })

  it('exits 1 and names the folder when the page key names no report, and posts nothing', async () => {
    const root = reportRepo({}, 'quality/2026-12-09-none')
    const g = remote()
    const r = await run(['review', '--record', 'round.json', '--pr', '7', '--post'], g.exec, root)
    expect(r.code).toBe(1)
    expect(r.out.split('\n')).toEqual([
      'round.json: 1 problem',
      '  - docs/quality/2026-12-09-none: "report" names this folder, and it has no report page. Run `quality report` with no --out, or correct "report".',
    ])
    expect(g.calls.some(c => c.args.includes('repos/acme/widget/pulls/7/reviews'))).toBe(false)
  })
})

describe('polish guides', () => {
  it('lists the review guides of the diff, the changes that are not committed and new files', async () => {
    const root = repo()
    for (const d of ['src/jobs', 'lib', 'docs']) mkdirSync(join(root, d), { recursive: true })
    for (const f of ['REVIEW.md', 'src/jobs/REVIEW.md', 'lib/REVIEW.md', 'docs/REVIEW.md'])
      writeFileSync(join(root, f), '# Review\n')
    const g = remote(c => (c.args.includes('ls-files') ? { stdout: 'lib/new.ts\n' } : undefined))
    const r = await run(['guides', '--base', 'main'], g.exec, root)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')).toEqual(['REVIEW.md', 'lib/REVIEW.md', 'src/jobs/REVIEW.md'])
    expect(g.calls.some(c => c.args.includes('main...HEAD'))).toBe(true)
  })

  it('uses the diff of the pull request, and says when no guide applies', async () => {
    const g = remote()
    const r = await run(['guides', '--pr', '7'], g.exec)
    expect(r.out).toBe('No REVIEW.md applies to this diff.')
    expect(g.calls.some(c => c.args[0] === 'pr' && c.args[1] === 'diff')).toBe(true)
    await expect(run(['guides'], g.exec)).rejects.toThrow(UsageError)
  })
})

describe('polish guides --areas', () => {
  const GUIDE = (name: string, glob: string) => `---\nname: ${name}\npaths:\n  - '${glob}'\n---\n`
  function areaRepo() {
    const root = repo()
    const put = (file: string, text: string) => {
      mkdirSync(join(root, file, '..'), { recursive: true })
      writeFileSync(join(root, file), text)
    }
    put('.claude/review-guides/jobs.md', GUIDE('jobs', 'src/jobs/**'))
    put('.claude/review-guides/unused.md', GUIDE('unused', 'nothing/**'))
    put('lib/REVIEW.md', '# Lib\n')
    put('REVIEW.md', '# Root\n')
    put('src/jobs/retry.ts', 'x\n')
    put('lib/new.ts', 'x\n')
    return root
  }
  const withNew = () =>
    remote(c => (c.args.includes('ls-files') ? { stdout: 'lib/new.ts\nlib/gone.ts\n' } : undefined))

  it('prints each review guide that matches the diff, as its pass, with its path and its files', async () => {
    const home = mkdtempSync(join(tmpdir(), 'polish-home-'))
    mkdirSync(join(home, '.claude/review-guides'), { recursive: true })
    writeFileSync(join(home, '.claude/review-guides/mine.md'), GUIDE('mine', '**/*.ts'))
    const plugin = mkdtempSync(join(tmpdir(), 'polish-plugin-'))
    mkdirSync(join(plugin, 'review-guides'))
    writeFileSync(join(plugin, 'review-guides/jobs.md'), GUIDE('jobs', '**'))
    const deps = noApp({ home, env: { CLAUDE_PLUGIN_ROOT: plugin } })
    const r = await run(['guides', '--base', 'main', '--areas'], withNew().exec, areaRepo(), deps)
    expect(r.code).toBe(0)
    expect(r.out.split('\n')).toEqual([
      'Guide: jobs (repo) .claude/review-guides/jobs.md',
      '  src/jobs/retry.ts',
      'Guide: mine (user) ~/.claude/review-guides/mine.md',
      '  lib/new.ts',
      '  src/jobs/retry.ts',
      'Guide: lib (repo) lib/REVIEW.md',
      '  lib/new.ts',
    ])
  })

  it('gives the guides with their sections and files as JSON with --json', async () => {
    const root = areaRepo()
    const text = `${GUIDE('jobs', 'src/jobs/**')}# Jobs\n\n## Retries (Important)\n\nx\n`
    writeFileSync(join(root, '.claude/review-guides/jobs.md'), text)
    const json = async (r: ReturnType<typeof run>) => JSON.parse((await r).out)
    const argv = ['guides', '--base', 'main', '--areas', '--json']
    const deps = noApp({ env: { CLAUDE_PLUGIN_ROOT: '/none' } })
    expect(await json(run(argv, withNew().exec, root, deps))).toEqual({
      schema: 1,
      guides: [
        {
          name: 'jobs',
          level: 'repo',
          path: '.claude/review-guides/jobs.md',
          sections: ['Retries (Important)'],
          files: ['src/jobs/retry.ts'],
        },
        { name: 'lib', level: 'repo', path: 'lib/REVIEW.md', sections: [], files: ['lib/new.ts'] },
      ],
    })
    const none = ['guides', '--pr', '7', '--areas', '--json']
    expect(await json(run(none, remote().exec))).toEqual({ schema: 1, guides: [] })
  })

  it('finds the guides that ship with the CLI when the shell has no CLAUDE_PLUGIN_ROOT', async () => {
    const root = areaRepo()
    writeFileSync(join(root, 'lib/job.py'), 'x = 1\n')
    const g = remote(c => (c.args.includes('ls-files') ? { stdout: 'lib/job.py\n' } : undefined))
    const r = await run(['guides', '--base', 'main', '--areas'], g.exec, root, noApp({ env: {} }))
    expect(r.out).toMatch(
      /^Guide: python \(plugin\) \S+\/review-guides\/python\.md\n  lib\/job\.py$/m,
    )
  })

  it('refuses --json with no --areas: that list is text only', async () => {
    await expect(run(['guides', '--pr', '7', '--json'], remote().exec)).rejects.toThrow(
      new UsageError('--json needs --areas'),
    )
  })

  it('says when no review guide matches, and keeps the list of each REVIEW.md with no --areas', async () => {
    const r = await run(['guides', '--pr', '7', '--areas'], remote().exec)
    expect(r.out).toBe('No review guide matches the diff.')
    const plain = await run(['guides', '--base', 'main'], withNew().exec, areaRepo())
    expect(plain.out.split('\n')).toEqual(['REVIEW.md', 'lib/REVIEW.md'])
  })
})

/** A repo whose config names the app 42. */
function appRepo(app: unknown = { id: 42 }) {
  const root = repo()
  mkdirSync(join(root, '.skillsaw'))
  writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ polish: { app } }))
  return root
}
const POST = ['review', '--record', 'round.json', '--pr', '7', '--post']
const reviewBody = (g: ReturnType<typeof remote>) =>
  (
    g.calls.find(c => c.args.includes('repos/acme/widget/pulls/7/reviews'))!.input as {
      body: string
    }
  ).body

describe('polish review --post: who posts', () => {
  it('posts as the user with the skillsaw line when no app is set, and says so on stderr', async () => {
    const g = remote()
    const r = await run(POST, g.exec)
    expect(r.code).toBe(0)
    expect(r.err).toBe(
      'polish: no GitHub App is set up, so the review posts as you. See "polish app".',
    )
    expect(reviewBody(g)).toMatch(
      /^<!-- skillsaw:polish \{"round":2\} -->\n\n🪚 skillsaw review\n\n### 🪚 Polish round/,
    )
    expect(g.calls.some(c => c.env)).toBe(false)
  })

  it('posts each call as the app when the config names it and the key is there', async () => {
    const g = remote()
    const f = fakeFetch()
    const r = await run(
      POST,
      g.exec,
      appRepo(),
      noApp({ fetch: f.fetch, env: { SKILLSAW_APP_KEY: KEY } }),
    )
    expect(r.code).toBe(0)
    expect(r.err).toBe('')
    expect(reviewBody(g)).toMatch(/^<!-- skillsaw:polish \{"round":2\} -->\n\n### 🪚 Polish round/)
    const posts = g.calls.filter(c => c.cmd === 'gh' && c.args[0] === 'api')
    expect(posts.length).toBeGreaterThan(3)
    expect(posts.every(c => c.env?.GH_TOKEN === 'ghs_secret')).toBe(true)
    expect(r.out).not.toContain('ghs_secret')
  })

  it('takes the id from SKILLSAW_APP_ID with no config', async () => {
    const g = remote()
    const env = { SKILLSAW_APP_ID: '42', SKILLSAW_APP_KEY: KEY }
    await run(POST, g.exec, repo(), noApp({ env }))
    expect(g.calls.find(c => c.args.includes('repos/acme/widget/pulls/7/reviews'))!.env).toEqual({
      GH_TOKEN: 'ghs_secret',
    })
  })

  it('fails, and posts nothing, when the app has no key or is not installed', async () => {
    const g = remote()
    await expect(run(POST, g.exec, appRepo())).rejects.toThrow(
      /cannot find the private key of the GitHub App skillsaw-review: set SKILLSAW_APP_KEY/,
    )
    const none = fakeFetch(u =>
      u.includes('/installation') ? new Response('{}', { status: 404 }) : undefined,
    )
    const deps = noApp({ fetch: none.fetch, env: { SKILLSAW_APP_KEY: KEY } })
    await expect(run(POST, g.exec, appRepo(), deps)).rejects.toThrow(
      /the GitHub App skillsaw-review is not installed on acme\/widget: install it/,
    )
    expect(g.calls.some(c => c.args.includes('-X'))).toBe(false)
  })

  it('exits 1 when GitHub cannot be reached', async () => {
    const down = (async () => {
      throw new TypeError('fetch failed')
    }) as unknown as typeof fetch
    const deps = noApp({ fetch: down, env: { SKILLSAW_APP_KEY: KEY } })
    const r = await run(POST, remote().exec, appRepo(), deps)
    expect(r.code).toBe(1)
    expect(r.err).toBe('error: cannot reach GitHub: fetch failed')
  })
})

describe('polish app', () => {
  it('says that the review posts as you, and gives the steps to make the app', async () => {
    const r = await run(['app'], remote().exec)
    expect(r.code).toBe(0)
    expect(r.out).toMatch(/^Posts as: you \(no app is set up\)\n/)
    expect(r.out).toContain('https://github.com/settings/apps/new')
    expect(r.out).toContain('Pull requests: Read and write')
    expect(r.out).toContain('~/.config/skillsaw/skillsaw-review.pem')
    expect(r.out).toContain('npx @skillsaw/cli polish app set --id <APP ID>')
    expect(r.out).toMatch(/\n5\. /)
  })

  it('names the app and the repo it is installed on', async () => {
    const deps = noApp({ env: { SKILLSAW_APP_KEY: KEY } })
    const r = await run(['app', '--repo', 'acme/widget'], remote().exec, appRepo(), deps)
    expect(r.out).toBe('Posts as: app skillsaw-review (id 42), installed on acme/widget')
    const other = await run(['app'], remote().exec, appRepo(), deps)
    expect(other.out).toContain('installed on acme/widget')
    await expect(
      run(['app', '--repo', 'acme/gadget'], remote().exec, appRepo(), deps),
    ).rejects.toThrow(/not installed on acme\/gadget/)
  })

  it('writes the id and the slug with `app set`, and keeps the old slug with no --slug', async () => {
    const root = repo()
    const config = () => JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8'))
    const r = await run(['app', 'set', '--id', '42', '--slug', 'saw-bot'], remote().exec, root)
    expect(r.code).toBe(0)
    expect(r.out).toBe('Wrote polish.app into .skillsaw/config.json: id 42, slug saw-bot.')
    expect(config().polish.app).toEqual({ id: 42, slug: 'saw-bot' })
    await run(['app', 'set', '--id', '43'], remote().exec, root)
    expect(config().polish.app).toEqual({ id: 43, slug: 'saw-bot' })
    await expect(run(['app', 'set', '--id', 'x'], remote().exec, root)).rejects.toThrow(
      /--id must be the app ID/,
    )
    await expect(
      run(['app', 'set', '--id', '1', '--slug', '../k'], remote().exec, root),
    ).rejects.toThrow(/slug must be/)
  })
})

describe('polish review: --post with --out', () => {
  it('refuses the two flags together, and posts nothing', async () => {
    const g = remote()
    await expect(
      run(
        ['review', '--record', 'round.json', '--pr', '7', '--post', '--out', 'plan.json'],
        g.exec,
      ),
    ).rejects.toThrow(/--out has no effect with --post/)
    expect(g.calls.filter(c => c.args.includes('POST'))).toEqual([])
  })
})

describe('polish: the --repo flag', () => {
  it.each(['acme/widget/../../other/repo', 'acme', '../widget', 'acme/..'])(
    'refuses %s before a gh call',
    async repo => {
      const g = remote()
      await expect(run(['guides', '--pr', '7', '--repo', repo], g.exec)).rejects.toThrow(
        /--repo must be OWNER\/NAME/,
      )
      expect(g.calls).toEqual([])
    },
  )

  it('takes a repo with a dot, a dash and an underscore', async () => {
    const r = await run(['guides', '--pr', '7', '--repo', 'acme-co/widget_2.js'], remote().exec)
    expect(r.code).toBe(0)
  })
})
