// `polish stack report`: reads the ledger, the round records and git, and writes the stack report
// page. The text of the page is in `stack-report.ts`.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import { flag, type Args } from '../core/args'
import { UsageError, type IO } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { updateIndex } from '../core/index-page'
import { assetDir } from '../core/paths'
import { today } from '../core/repo'
import { buildText } from '../core/runtime'
import { pageKey, runFolder } from '../quality/report'
import { reportPage } from '../tree/tree'
import type { Exec } from './exec'
import type { Ledger, StackBranch } from './ledger'
import { readRecord, reportKey, type RoundRecord } from './record'
import { stackReportFill, type PullFacts } from './stack-report'
import { git, heads, open, printCheckProblems, stackState, write, type Opened } from './wave'

const asset = (area: string, name: string) => readFileSync(assetDir(area, name), 'utf8')

/** The round records of a branch in `.skillsaw/polish/<branch-slug>/`, in the order of the rounds. */
function records(cwd: string, branch: string, round: number): RoundRecord[] {
  const dir = join(cwd, '.skillsaw/polish', branch.replace(/[^A-Za-z0-9._-]/g, '-'))
  return (existsSync(dir) ? readdirSync(dir) : [])
    .filter(n => /^round-\d+\.record\.json$/.test(n))
    .map(n => readRecord(join(dir, n)))
    .filter(r => r.round <= round)
    .sort((a, b) => a.round - b.round)
}

/** What the diff of a branch starts from: the branch below it, or the trunk. */
function baseOf(exec: Exec, cwd: string, ledger: Ledger, b: StackBranch): string {
  // The base of the bottom branch is the trunk of the remote, else the local one.
  const remote = `refs/remotes/origin/${b.base}`
  const onRemote = git(exec, cwd, ['rev-parse', '--verify', '--quiet', remote]) !== undefined
  return b.base === ledger.trunk && onRemote ? remote : b.base
}

/** The size of the diff of a branch against the branch below it. */
function size(exec: Exec, cwd: string, ledger: Ledger, b: StackBranch): PullFacts['size'] {
  const range = `${baseOf(exec, cwd, ledger, b)}...${b.branch}`
  const stat = git(exec, cwd, ['diff', '--shortstat', range])
  if (stat === undefined) return undefined
  if (stat === '') return { files: 0, added: 0, removed: 0 }
  const files = /(\d+) files? changed/.exec(stat)?.[1]
  if (files === undefined) return undefined
  const count = (word: string) => Number(new RegExp(`(\\d+) ${word}`).exec(stat)?.[1] ?? 0)
  return { files: Number(files), added: count('insertion'), removed: count('deletion') }
}

/** The title of a pull request from GitHub, for a ledger that does not have it. */
function title(exec: Exec, repo: string | undefined, b: StackBranch): string | undefined {
  if (b.title || b.pr === undefined || !repo) return undefined
  const r = exec('gh', ['api', `repos/${repo}/pulls/${b.pr}`, '--jq', '.title'])
  return r?.code === 0 ? r.stdout.trim() || undefined : undefined
}

/**
 * The link of the quality report of a pull request: of its last round record with a report. A page
 * key links the page next to a stack report in the quality folder, else its link in the bundle.
 */
function reportOf(cwd: string, list: RoundRecord[], inRepo: boolean): PullFacts['report'] {
  const r = list.findLast(x => x.report !== undefined)
  if (!r?.report) return undefined
  const text = `Report of round ${r.round}`
  if (/^https:\/\//.test(r.report)) return { href: r.report, text }
  const key = reportKey(r)
  if (!key) return { text: r.report }
  const page = reportPage(cwd, key)
  const href = inRepo ? besideLink(key) : page.url
  return href ? { href, text } : { text: page.path }
}

/** The link of a page of the quality folder from a page next to it. */
const besideLink = (key: string) => `../${key.slice(key.indexOf('/') + 1)}/index.html`

/** The facts of each pull request, by branch. A fact that is not known has no key. */
function pullsOf(
  exec: Exec,
  cwd: string,
  { ledger, repo, inRepo }: { ledger: Ledger; repo: string | undefined; inRepo: boolean },
): Record<string, PullFacts> {
  return Object.fromEntries(
    ledger.branches.map((b): [string, PullFacts] => {
      const list = records(cwd, b.branch, ledger.round)
      const facts = {
        title: title(exec, repo, b),
        size: size(exec, cwd, ledger, b),
        report: reportOf(cwd, list, inRepo),
      }
      const given = Object.entries(facts).filter(([, v]) => v !== undefined)
      return [b.branch, { records: list, ...Object.fromEntries(given) }]
    }),
  )
}

/** What the template tokens of the page become, from the ledger, the round records and git. */
function fillOf(
  exec: Exec,
  cwd: string,
  { date, ...from }: { ledger: Ledger; repo: string | undefined; inRepo: boolean; date: string },
): Record<string, string> {
  const { ledger } = from
  const pulls = pullsOf(exec, cwd, from)
  const push = stackState(exec, cwd, ledger).push
  return stackReportFill({
    ledger,
    heads: heads(exec, cwd, ledger),
    pulls,
    ...(push ? { push } : {}),
    owner: git(exec, cwd, ['config', 'user.name']) || 'unknown',
    date,
  })
}

/** The page of the stack report, with its styles and its script in it. */
function pageOf(cwd: string, fill: Record<string, string>): string {
  // One pass over the template: the text of a message cannot become a token.
  const page = asset('polish', 'stack-report.html').replace(
    /__([A-Z_]+)__/g,
    (all, key: string) => fill[key] ?? all,
  )
  const css = [asset('quality', 'report.css'), asset('polish', 'stack-report.css')]
  return buildText(page, { root: cwd, css })
}

/** The new folder of the page in the quality folder. */
function newFolder(cwd: string, docs: string, date: string, top: string): string {
  const slug = `stack-${top}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/-+$/, '')
  return runFolder(join(cwd, docs), `${date}-${slug}`)
}

/** Writes the page into a folder and prints its path. */
function writePage(io: IO, dir: string, fill: Record<string, string>): void {
  const abs = isAbsolute(dir) ? dir : join(io.cwd, dir)
  mkdirSync(abs, { recursive: true })
  writeFileSync(join(abs, 'index.html'), pageOf(io.cwd, fill))
  io.out(`Stack report: ${join(dir, 'index.html').split('\\').join('/')}`)
}

/** Writes the link of a published page into the ledger. */
function saveLink(o: Opened, io: IO, link: string): number {
  if (!/^https:\/\/\S+$/.test(link)) throw new UsageError('--link must be an https URL')
  write(o.path, { ...(o.raw as Ledger), report: link })
  io.out(`Stack report: ${link}`)
  return 0
}

/**
 * `polish stack report`: writes the stack report, one page for the whole stack. With `--out`, the
 * page goes to that folder, for a link. With no `--out`, it goes into the quality folder, and the
 * ledger gets its page key. `--link` writes the link of a published page into the ledger.
 */
// skillsaw-exempt CQ-PARAM: a public function; a change of its parameters breaks each caller
export function stackReportCommand(
  exec: Exec,
  args: Args,
  io: IO,
  now: () => number,
  repo: string | undefined,
): number {
  const o = open(exec, args, io.cwd)
  if (printCheckProblems(io, o)) return 1
  const link = flag(args, 'link')
  if (link !== undefined) return saveLink(o, io, link)
  const ledger = o.raw as Ledger
  const out = flag(args, 'out')
  const date = today(new Date(now()))
  const docs = docsDir(loadConfig(io.cwd), 'quality')
  const folder = newFolder(io.cwd, docs, date, ledger.branches.at(-1)!.branch)
  const fill = fillOf(exec, io.cwd, { ledger, repo, inRepo: out === undefined, date })
  writePage(io, out ?? join(docs, folder), fill)
  if (out !== undefined) return 0
  updateIndex(io.cwd, 'quality')
  // The page key goes into the ledger: the stack summary links the page with it.
  write(o.path, { ...ledger, report: pageKey(folder) })
  io.out(`Page key: ${pageKey(folder)}`)
  return 0
}
