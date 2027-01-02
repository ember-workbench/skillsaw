import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, isAbsolute, join, posix } from 'node:path'
import { flag, parseArgs, required, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { CONFIG_PATH, loadConfig, saveConfig } from '../core/config'
import { today } from '../core/repo'
import {
  configToken,
  installation,
  noApp,
  readApp,
  readKey,
  realAppDeps,
  type AppDeps,
} from '../polish/app'
import { diffLines } from '../polish/diff'
import {
  type GuideHomes,
  type GuideMatch,
  guideSections,
  guidesFor,
  pluginHome,
  reviewGuides,
} from '@skillsaw/analysis'
import { ladderAdd, ladderOpen, ladderSync } from '../polish/ladder'
import { realExec, type Exec } from '../polish/exec'
import { changedFiles, missingGuides } from '../polish/guides'
import { checkRepo, postReview, resolveRepo, type PostInput } from '../polish/post'
import {
  NO_REPORT_PAGE,
  readRecord,
  recordBlocks,
  reportKey,
  type RoundFinding,
  type RoundRecord,
} from '../polish/record'
import { missingProofs } from '../polish/proof'
import { moveFinding, type Move } from '../polish/remap'
import { buildPlan, type ReviewFacts } from '../polish/review'
import {
  stackCheck,
  stackInit,
  stackLine,
  stackOf,
  stackOwner,
  stackRestore,
  stackSave,
  stackStatus,
  stackSummaryCommand,
} from '../polish/wave'
import { stackReportCommand } from '../polish/stack-report-run'
import { polishTime } from '../polish/time'
import { formatProblem, lintBlocks } from '../prose/prose'
import { readHistory } from '../quality/report'
import { reportPage, reviewPlace } from '../tree/tree'

const USAGE = `skillsaw polish <action>

  review --record FILE (--pr NUMBER | --base REF) [--repo OWNER/NAME] [--post] [--out FILE]
                       Build the GitHub review of one polish round from its round record: the round
                       table in the body, one inline comment for each finding on a line of the diff,
                       and one reply to each comment with the state and the remediation. The body
                       starts with the polish marker: an HTML comment with the round and the page key
                       of the report, <!-- skillsaw:polish {"round":2,"report":"quality/<folder>"} -->.
                       "report" can be the page key of a report in the quality folder: the review
                       links it in the bundle (tree.json), else under tracker.pagesUrl, else gives
                       its path, also in a line after the round table. Exit code 1: the text of the
                       record is not STE (\`prose check\`), "guides" does not list a review guide of
                       the diff (\`polish guides\`), a Critical or Important finding of a review has
                       no "proof", or the page key names no report page; nothing posts.

  --record FILE        The round record, as JSON (polish-once/reference/round-comment.md).
  --pr NUMBER          The pull request. The diff comes from \`gh pr diff\`.
  --base REF           With no pull request: the diff is \`git diff REF...<head>\`.
  --repo OWNER/NAME    The GitHub repo. Default: the origin remote, else \`gh repo view\`.
  --post               Post the review and the replies. No thread is resolved, so each finding stays
                       open and expanded. Prints the review URL. Needs --pr. Posts as the GitHub
                       App of \`polish app\`; with no app, posts as you with a skillsaw line.
  --out FILE           With no --post: write the plan (the review and the replies) as JSON to FILE.
                       Default: print it.

  guides (--pr NUMBER | --base REF) [--repo OWNER/NAME]
                       Print the review guides of the diff, one path on each line: each REVIEW.md, in
                       any case, in the root of the repo and in each folder above a changed file. The
                       changed files include the changes that are not committed and the new files.

  guides (--pr NUMBER | --base REF) --areas [--json] [--repo OWNER/NAME]
                       Print each review guide that matches a changed file: a guide of the chain
                       (.claude/review-guides, .agents/review-guides, ~/.claude/review-guides, the
                       guides of skillsaw) and each nested REVIEW.md. Each guide is one line, "Guide: <name>
                       (<level>) <path>", then its matched files. \`hints\` names the same guides.
                       --json also gives the section headings of each guide.

  time <step>          Start the clock of one step of the round: simplify, quality, review, areas,
                       security, gates or verify. The step before it ends. simplify starts a round.
  time --record FILE   End the last step, and write the seconds of each step into "times" of the
                       round record. The review and the quality report show them. The clock is in
                       the git folder. The time includes each wait, for example for a permission.

  remap --record FILE (--pr NUMBER | --head REF) [--repo OWNER/NAME] [--write]
                       After a rebase: find the line of each finding at the new head by its anchor
                       (the snippet, else the symbol), and set the new head. A finding with no
                       anchor, or with an anchor that is not there, loses its line: it goes to the
                       body only. With no --write, print the changes only.

  app [--repo OWNER/NAME]
                       Print who posts the review: the GitHub App and the repo it is installed on,
                       or you. With no app, print the steps to make one. The app ID comes from
                       polish.app.id, or SKILLSAW_APP_ID. The private key comes from
                       SKILLSAW_APP_KEY (the PEM text or a .pem file), else from
                       ~/.config/skillsaw/<slug>.pem. A key never goes in the config.

  app set --id NUMBER [--slug NAME]
                       Write polish.app (the app ID, and the name in its URL; default
                       skillsaw-review) into .skillsaw/config.json.

  stack [--pr NUMBER | --branch NAME] [--top NAME] [--json] [--repo OWNER/NAME]
                       List the pull requests of a stack, bottom up, with the base of each one. With
                       no --pr and no --branch: the stack of the current branch, from
                       \`gh stack view --json\`, else from the base branch of each open pull
                       request. With one of them, the stack goes down to the default branch and up
                       to the top, also from a pull request in the middle. A stack with a fork
                       needs --top: the top branch of one arm.

  stack init [--pr NUMBER | --branch NAME] [--top NAME] [--rounds N] [--repo OWNER/NAME]
                       Write the ledger of the stack, .skillsaw/polish/stack-<top>/ledger.json: the
                       branches, the round (0) and the empty lists "contracts", "messages" and
                       "decisions" (polish-stack/reference/ledger.md). A ledger that is there stays.

  stack check [--ledger FILE]
                       Check the ledger: the chain of the branches, each contract entry, each
                       message and each decision, and that their text is STE. A closed finding or
                       contract change needs an approved decision. Exit code 1 with a problem.
                       With no --ledger, each stack action uses the ledger of the current branch.

  stack save [--finish] [--ledger FILE]
                       Start the next round: save the head of each branch in the ledger. With
                       --finish, save the heads for the report pass, and keep the round. Prints
                       which loop reviews in the round. Refuses a working tree with a change.

  stack restore [--ledger FILE]
                       Put each branch back to its last saved head. It stops a rebase that did not
                       complete. The changes of tracked files that are not committed go too.

  stack status [--json] [--ledger FILE]
                       Print the state of the round: for each branch, if it changed, its open
                       messages and if its loop reviews again. A branch that only got a new head from
                       the restack does not review again, except when a file of its diff or a contract
                       entry that it uses changed below it. Then one "Restack:" line for each
                       branch that is not on the head of its parent, if the stack is stable, and
                       the one push command of the stack (--force-with-lease for a rebased branch
                       only). It pushes nothing.

  stack owner PATH:LINE [--at BRANCH] [--ledger FILE]
                       Print the owner of a line: the pull request whose commit range last changed
                       it (git blame). The line is a line of the file at the saved head of --at.
                       Default: the top branch.

  stack summary [--out FILE] [--post] [--repo OWNER/NAME] [--ledger FILE]
                       Build the stack summary for the top pull request: the stack, the rounds, each
                       message with where it was raised and fixed, the contract entries that
                       changed and the decisions. Its first line is the stack marker, an HTML
                       comment with the ledger of the round as JSON:
                       <!-- skillsaw:polish-stack {"round":2,"stack":[…],"messages":[…]} -->.
                       With "report" in the ledger, the summary links the stack report, and the
                       marker has that link or page key. --post posts it as one comment, only when
                       the pull request has the local head of the top branch.

  stack report [--out DIR] [--link URL] [--repo OWNER/NAME] [--ledger FILE]
                       Write the stack report: one page for the whole stack, from the ledger and
                       the round records of each pull request (.skillsaw/polish/<branch-slug>/).
                       It has the stack, bottom first, with the size, the health, the findings and
                       the quality report of each pull request, the contract map, the messages with
                       the decisions, the rounds, the reviews, the end state and the push command.
                       With no --out, the page goes into the quality folder, as
                       <date>-stack-<top>, and "report" of the ledger gets its page key. With
                       --out, the page is DIR/index.html, for a claude.ai artifact. --link writes
                       the link of the published page into "report" of the ledger, and builds no
                       page.

  ladder open [--parent DIR[#WI-n]] [--pr NUMBER] [--stack] [--repo OWNER/NAME]
                       Record the pull request of the current branch as a ladder with no round, then
                       build the tree. Run it when the pull request opens: \`skillsaw next\` then
                       knows that the layer is built. It finds the parent as \`ladder add\` does.
                       --stack records each pull request of the stack of the current branch, in
                       one write. The parent of each one then comes from its body or its ticket.

  ladder add --record FILE [--parent DIR[#WI-n]] [--pr NUMBER] [--repo OWNER/NAME]
                       Record the round as one rung of the ladder of the current branch, in
                       "artifacts" of tree.json, then build the tree. "report" of the record must be
                       the claude.ai URL of the published report, or the page key of its report page
                       in the quality folder (report=repo): the tree then places that page under the
                       page of the parent. At the first rung, the parent is --parent, else the first
                       link of the PR body to a page of the repo, else the work item whose
                       data-issue is the ticket of the PR. No parent: the Maintenance group. A later
                       rung keeps the parent, unless it gives --parent.
                       Prints each file that it wrote: the commit of the round stages them.

  ladder sync [--repo OWNER/NAME]
                       Read the state of the pull request of each open ladder with gh, and write
                       it: open, merged or closed, with the date. Exit code 1 with no gh.`

interface DiffSource {
  cwd: string
  pr: string | undefined
  base: string | undefined
  head: string
  repo: string | undefined
}

type Result = ReturnType<Exec>

/** The output of a program that worked, or undefined when it failed or is not installed. */
const outputOf = (r: Result): string | undefined => (r?.code === 0 ? r.stdout : undefined)

/** Why a program did not work. */
const reasonOf = (r: Result, cmd: string) => r?.stderr.trim() || `${cmd} is not installed`

const repoOf = (exec: Exec, args: Args, cwd: string) => flag(args, 'repo') ?? resolveRepo(exec, cwd)

/** The GitHub repo of `--repo` or of the remote. @throws UsageError when there is none. */
function needRepo(exec: Exec, args: Args, cwd: string): string {
  const repo = repoOf(exec, args, cwd)
  if (!repo) throw new UsageError(NO_REPO)
  return repo
}
const NO_REPO = 'cannot find the GitHub repo: give --repo OWNER/NAME'

/** The absolute path of a path that the user gave from the repo root. */
const pathOf = (io: IO, path: string) => (isAbsolute(path) ? path : join(io.cwd, path))

/** The command that prints the diff of the round: of the pull request, else of the base and the head. */
function diffCommand(s: DiffSource): [string, string[]] {
  if (s.pr)
    return ['gh', ['pr', 'diff', s.pr, ...(s.repo ? ['--repo', s.repo] : []), '--color=never']]
  if (!s.base) throw new UsageError('polish review needs --pr NUMBER or --base REF')
  const git = ['-C', s.cwd, '-c', 'core.quotePath=false', 'diff', '--no-color', '--no-ext-diff']
  return ['git', [...git, `${s.base}...${s.head}`]]
}

/** The diff of the round. */
function diff(exec: Exec, s: DiffSource): string {
  const [cmd, args] = diffCommand(s)
  const res = exec(cmd, args)
  const text = outputOf(res)
  if (text === undefined) throw new UsageError(`cannot get the diff: ${reasonOf(res, cmd)}`)
  return text
}

const NO_APP = noApp('polish', 'the review')
const GUIDE_PROBLEM =
  'a review guide of the diff. Read it, check the diff against it, then add its path to "guides".'

const checkPr = (pr: string | undefined) => {
  if (pr !== undefined && !/^[1-9]\d*$/.test(pr))
    throw new UsageError('--pr must be a pull request number')
}

/** The output of a git command in the repo, or '' when it fails. */
const git = (exec: Exec, cwd: string, args: string[]): string =>
  outputOf(exec('git', ['-C', cwd, '-c', 'core.quotePath=false', ...args])) ?? ''

/** The review guides that match a file, each with the files of its area. A deleted file has no review. */
function areasOf(cwd: string, files: string[], homes: GuideHomes): GuideMatch[] {
  const here = [...new Set(files)].filter(f => existsSync(join(cwd, f))).sort()
  return guidesFor(cwd, here, homes)
}

const areaLines = (found: GuideMatch[]) =>
  found.length
    ? found.flatMap(m => [
        `Guide: ${m.guide.name} (${m.guide.level}) ${m.guide.path}`,
        ...m.files.map(f => `  ${f}`),
      ])
    : ['No review guide matches the diff.']

const areaJson = (found: GuideMatch[]) => ({
  schema: 1,
  guides: found.map(({ guide, files }) => ({
    name: guide.name,
    level: guide.level,
    path: guide.path,
    sections: guideSections(guide),
    files,
  })),
})

/** The files of the diff, of the changes that are not committed, and the new files. */
const filesOf = (exec: Exec, of: Parameters<typeof diff>[1]): string[] => [
  ...changedFiles(diff(exec, of)),
  ...changedFiles(git(exec, of.cwd, ['diff', '--no-color', '--no-ext-diff', 'HEAD'])),
  ...git(exec, of.cwd, ['ls-files', '--others', '--exclude-standard']).split('\n').filter(Boolean),
]

/** Prints the review guides of the diff, of the changes that are not committed and of new files. */
function guides(exec: Exec, args: Args, io: IO, deps: AppDeps): number {
  const pr = flag(args, 'pr')
  checkPr(pr)
  const base = flag(args, 'base')
  if (!pr && !base) throw new UsageError('polish guides needs --pr NUMBER or --base REF')
  if (args.flags.json && !args.flags.areas) throw new UsageError('--json needs --areas')
  const repo = pr ? repoOf(exec, args, io.cwd) : undefined
  const files = filesOf(exec, { cwd: io.cwd, pr, base, head: 'HEAD', repo })
  if (args.flags.areas) {
    const found = areasOf(io.cwd, files, { home: deps.home, plugin: pluginHome() })
    io.out(args.flags.json ? JSON.stringify(areaJson(found), null, 2) : areaLines(found).join('\n'))
    return 0
  }
  const found = reviewGuides(io.cwd, files)
  io.out(found.length ? found.join('\n') : 'No REVIEW.md applies to this diff.')
  return 0
}

/** The installation token of the app of the config, or undefined when there is no app. */
const token = (deps: AppDeps, io: IO, repo: string) => configToken(deps, io, repo, NO_APP)

/** Posts the review. Returns the exit code: 1 when GitHub or gh fails. */
async function post(
  exec: Exec,
  deps: AppDeps,
  io: IO,
  input: Omit<PostInput, 'exec' | 'out' | 'token'>,
): Promise<number> {
  try {
    const t = await token(deps, io, input.repo)
    postReview({ ...input, exec, out: io.out, ...(t ? { token: t } : {}) })
    return 0
  } catch (e) {
    return failed(io, e)
  }
}

/** Prints an error of GitHub or of gh. Returns the exit code 1. An error of the user goes to the caller. */
function failed(io: IO, e: unknown): number {
  if (e instanceof UsageError) throw e
  io.err(`error: ${(e as Error).message}`)
  return 1
}

/** Prints the plan, or writes it to `out`. */
function writePlan(io: IO, json: string, out: string | undefined): number {
  if (!out) {
    io.out(json)
    return 0
  }
  const path = pathOf(io, out)
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, `${json}\n`)
  io.out(`Plan: ${out}`)
  return 0
}

/** The base of the last quality report of a branch. */
const lastBase = (cwd: string, branch: string): string | undefined =>
  readHistory(cwd)
    .runs.filter(r => r.branch === branch)
    .at(-1)?.base

/** The date of the head commit, else today. */
function dayOf(exec: Exec, cwd: string, head: string, now: () => number): string {
  const day = git(exec, cwd, ['show', '-s', '--format=%cs', head]).trim()
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : today(new Date(now()))
}

/** The base of the round, and the short SHA of where the branch leaves it. */
function baseFacts(exec: Exec, cwd: string, ref: string, head: string): ReviewFacts['base'] {
  const sha = git(exec, cwd, ['merge-base', ref, head]).trim().slice(0, 9)
  return { ref, ...(sha ? { sha } : {}) }
}

/**
 * The facts of the round that the record does not have: the base (of --base, else of the last
 * quality report of the branch) and where the branch leaves it, the date (of the rung of the
 * round, else of the head commit, else today), and the place of the round in the knowledge base.
 */
function reviewFacts(
  exec: Exec,
  cwd: string,
  { record, base, now }: { record: RoundRecord; base: string | undefined; now: () => number },
): ReviewFacts {
  const branch = git(exec, cwd, ['branch', '--show-current']).trim()
  const place = branch ? reviewPlace(cwd, branch, record.round) : undefined
  const ref = base ?? (branch ? lastBase(cwd, branch) : undefined)
  const baseOf = ref ? { base: baseFacts(exec, cwd, ref, record.head) } : {}
  const day = dayOf(exec, cwd, record.head, now)
  return { date: place?.date ?? day, ...baseOf, ...(place ? { place } : {}) }
}

/** The report page that the page key of the record names, or undefined with no page key. */
function pageOf(cwd: string, record: RoundRecord): ReviewFacts['report'] {
  const key = reportKey(record)
  return key ? reportPage(cwd, key) : undefined
}

function review(exec: Exec, args: Args, io: IO, deps: AppDeps): Promise<number> | number {
  const pr = flag(args, 'pr')
  checkPr(pr)
  if (args.flags.post && !pr) throw new UsageError('--post needs --pr NUMBER')
  if (args.flags.post && flag(args, 'out') !== undefined)
    throw new UsageError('--out has no effect with --post: give one of the two')
  const file = required(args, 'record')
  const record = readRecord(pathOf(io, file))
  // People read this text on the pull request: it must be STE before the plan or the post.
  const prose = lintBlocks(recordBlocks(record)).map(formatProblem)
  if (prose.length) return refuse(io, file, prose)
  const unproven = missingProofs(record.findings)
  if (unproven.length) return refuse(io, file, unproven)
  // A page key must name a report page of the quality folder, so the link of the review opens.
  const page = pageOf(io.cwd, record)
  if (page && !existsSync(join(io.cwd, page.path)))
    return refuse(io, file, [`${posix.dirname(page.path)}: ${NO_REPORT_PAGE}`])
  return reviewDiff(exec, { args, io, deps }, { file, record, page })
}

/** Prints the problems of a file. Returns the exit code 1. */
function refuse(io: IO, file: string, problems: string[]): number {
  printCheck(io, file, problems)
  return 1
}

/** The second half of `review`, for a record that is good: the diff, the guides, then the plan or the post. */
function reviewDiff(
  exec: Exec,
  { args, io, deps }: { args: Args; io: IO; deps: AppDeps },
  { file, record, page }: { file: string; record: RoundRecord; page: ReviewFacts['report'] },
): Promise<number> | number {
  const pr = flag(args, 'pr')
  const base = flag(args, 'base')
  const repo = repoOf(exec, args, io.cwd)
  if (args.flags.post && !repo) throw new UsageError(NO_REPO)
  const text = diff(exec, { cwd: io.cwd, pr, base, head: record.head, repo })
  // The code review must read each review guide of the diff before the review posts.
  const missing = missingGuides(reviewGuides(io.cwd, changedFiles(text)), record.guides)
  if (missing.length)
    return refuse(
      io,
      file,
      missing.map(g => `${g}: ${GUIDE_PROBLEM}`),
    )
  const lines = diffLines(text)
  const facts = {
    ...reviewFacts(exec, io.cwd, { record, base, now: deps.now }),
    ...(page ? { report: page } : {}),
  }
  if (args.flags.post)
    return post(exec, deps, io, { record, lines, repo: repo!, pr: Number(pr), facts })
  const plan = JSON.stringify(buildPlan(record, { repo, lines, facts }), null, 2)
  return writePlan(io, plan, flag(args, 'out'))
}

/** The full SHA of the head of a pull request. */
function headOfPr(exec: Exec, repo: string, pr: string): string {
  const r = exec('gh', ['api', `repos/${repo}/pulls/${pr}`, '--jq', '.head.sha'])
  const head = outputOf(r)
  if (head === undefined)
    throw new UsageError(`cannot read pull request ${pr}: ${reasonOf(r, 'gh')}`)
  return head.trim()
}

/** The full SHA of the new head: of the pull request, else of the ref. */
function newHead(exec: Exec, args: Args, cwd: string): string {
  const pr = flag(args, 'pr')
  checkPr(pr)
  if (pr !== undefined) return headOfPr(exec, needRepo(exec, args, cwd), pr)
  const ref = flag(args, 'head')
  if (ref === undefined) throw new UsageError('polish remap needs --pr NUMBER or --head REF')
  const commit = ['rev-parse', '--verify', '--quiet', `${ref}^{commit}`]
  const head = outputOf(exec('git', ['-C', cwd, ...commit]))
  if (head === undefined) throw new UsageError(`cannot find the commit ${ref}`)
  return head.trim()
}

function moveLine(f: RoundFinding, m: Move): string {
  if (m.to === undefined) return `${f.file}:${m.line} -> body (${m.why})`
  return `${f.file}:${m.line} -> ${m.to}${m.how === 'symbol' ? ` (symbol ${f.anchor!.symbol})` : ''}`
}

/** Moves the line of each finding to the new head by its anchor, and sets the new head. */
function remap(exec: Exec, args: Args, io: IO): number {
  const file = required(args, 'record')
  const path = pathOf(io, file)
  const record = readRecord(path)
  const head = newHead(exec, args, io.cwd)
  if (head === record.head) {
    io.out(`The record head is ${head} already. Nothing to change.`)
    return 0
  }
  // Change the raw JSON, so that each field that the validator does not know stays.
  const raw = JSON.parse(readFileSync(path, 'utf8')) as {
    head: string
    findings: { line?: number }[]
  }
  const show = (name: string) => outputOf(exec('git', ['-C', io.cwd, 'show', `${head}:${name}`]))
  io.out(`head ${record.head} -> ${head}`)
  let lost = 0
  record.findings.forEach((f, i) => {
    if (!f.line) return
    const m = moveFinding({ ...f, line: f.line }, show(f.file))
    io.out(moveLine(f, m))
    if (m.to === undefined) {
      lost++
      delete raw.findings[i]!.line
    } else raw.findings[i]!.line = m.to
  })
  raw.head = head
  const count = `${lost} finding${lost === 1 ? ' goes' : 's go'} to the body.`
  if (!args.flags.write) {
    io.out(`${count} Give --write to change ${file}.`)
    return 0
  }
  writeFileSync(path, `${JSON.stringify(raw, null, 2)}\n`)
  io.out(`${count} Wrote ${file}.`)
  return 0
}

/** Posts one comment on a pull request, as the app or as the user. Returns its URL. */
async function comment(
  exec: Exec,
  { io, deps }: { io: IO; deps: AppDeps },
  { repo, pr }: { repo: string; pr: number },
  body: (byUser: boolean) => string,
): Promise<string> {
  const t = await token(deps, io, repo)
  const input = JSON.stringify({ body: body(!t) })
  const args = ['api', '-X', 'POST', `repos/${repo}/issues/${pr}/comments`, '--input', '-']
  const r = exec('gh', args, input, t ? { GH_TOKEN: t } : undefined)
  const text = outputOf(r)
  if (text === undefined) throw new UsageError(`cannot post the summary: ${reasonOf(r, 'gh')}`)
  return (JSON.parse(text) as { html_url: string }).html_url
}

/** The actions of a stack run that need only git, gh and the ledger. */
const STACK_ACTIONS = new Map<string, (exec: Exec, args: Args, io: IO) => number>([
  ['init', stackInit],
  ['check', stackCheck],
  ['save', stackSave],
  ['restore', stackRestore],
  ['status', stackStatus],
  ['owner', stackOwner],
])

/** Prints the stack, with no action. */
function printStack(exec: Exec, args: Args, io: IO): number {
  const list = stackOf(exec, args, io.cwd)
  if (args.flags.json) io.out(JSON.stringify(list, null, 2))
  else list.forEach((p, i) => io.out(stackLine(p, i)))
  return 0
}

/** `polish stack`: lists a stack, or one action of a stack run (`polish-stack`). */
function stack(exec: Exec, args: Args, io: IO, deps: AppDeps): Promise<number> | number {
  checkPr(flag(args, 'pr'))
  const action = args.positionals[1]
  if (action === undefined) return printStack(exec, args, io)
  if (action === 'summary')
    return stackSummaryCommand(
      exec,
      args,
      io,
      (repo, pr, body) => comment(exec, { io, deps }, { repo, pr }, body),
      repoOf(exec, args, io.cwd),
    )
  if (action === 'report')
    return stackReportCommand(exec, args, io, deps.now, repoOf(exec, args, io.cwd))
  const run = STACK_ACTIONS.get(action)
  if (run) return run(exec, args, io)
  throw new UsageError(
    `use \`polish stack\` with no action, or with ${[...STACK_ACTIONS.keys()].join(', ')}, summary or report`,
  )
}

const SETUP = `To post the review as the app skillsaw-review, do these steps one time:

1. Create a GitHub App at https://github.com/settings/apps/new. Give it the name skillsaw-review.
   Clear "Active" under Webhook. Give it these repository permissions:
   Pull requests: Read and write; Contents: Read-only; Metadata: Read-only.
2. In the settings of the app, generate a private key. Save it at
   ~/.config/skillsaw/skillsaw-review.pem.
3. Install the app on the repo, or on the org of the repo.
4. Run \`npx @skillsaw/cli polish app set --id <APP ID>\`. This writes polish.app.id into
   .skillsaw/config.json. The settings page of the app shows the app ID.
5. Run \`npx @skillsaw/cli polish app\` again. It must show the app.`

/** Prints who posts the review, or the steps to make the app. */
async function app(exec: Exec, args: Args, io: IO, deps: AppDeps): Promise<number> {
  if (args.positionals[1] === 'set') return appSet(args, io)
  const a = readApp(loadConfig(io.cwd).raw, deps.env)
  if (!a) {
    io.out(`Posts as: you (no app is set up)\n\n${SETUP}`)
    return 0
  }
  const repo = needRepo(exec, args, io.cwd)
  try {
    await installation(a, readKey(a, deps, io.cwd), repo, deps)
  } catch (e) {
    return failed(io, e)
  }
  io.out(`Posts as: app ${a.slug} (id ${a.id}), installed on ${repo}`)
  return 0
}

/** The slug of polish.app in the config. */
const configSlug = (cwd: string): unknown =>
  ((loadConfig(cwd).raw.polish ?? {}) as { app?: { slug?: unknown } }).app?.slug

/** Writes polish.app into the config. With no --slug, an earlier slug stays. */
function appSet(args: Args, io: IO): number {
  const id = required(args, 'id')
  if (!/^[1-9]\d*$/.test(id)) throw new UsageError('--id must be the app ID, a positive integer')
  const slug = flag(args, 'slug') ?? configSlug(io.cwd)
  const given = { id: Number(id), ...(slug === undefined ? {} : { slug }) }
  const checked = readApp({ polish: { app: given } }, {})!
  const polish = (loadConfig(io.cwd).raw.polish ?? {}) as Record<string, unknown>
  saveConfig(io.cwd, { polish: { ...polish, app: given } })
  io.out(`Wrote polish.app into ${CONFIG_PATH}: id ${checked.id}, slug ${checked.slug}.`)
  return 0
}

/** `polish ladder open`, `polish ladder add` or `polish ladder sync`. */
function ladder(exec: Exec, args: Args, io: IO, deps: AppDeps): number {
  const action = args.positionals[1]
  if (action === 'open') return ladderOpen(exec, args, io)
  if (action === 'add') return ladderAdd(exec, args, io, deps.now)
  if (action === 'sync') return ladderSync(exec, args, io)
  throw new UsageError('use `polish ladder open`, `polish ladder add` or `polish ladder sync`')
}

type Action = (exec: Exec, args: Args, io: IO, deps: AppDeps) => Promise<number> | number
const ACTIONS = new Map<string | undefined, Action>([
  ['review', review],
  ['guides', guides],
  ['time', (exec, args, io, deps) => polishTime(exec, args, io, deps.now)],
  ['remap', remap],
  ['stack', stack],
  ['app', app],
  ['ladder', ladder],
])

/** The `polish` command with a given runner of git and gh, and of the app. Tests give fakes. */
export function polishCommand(exec: Exec, deps: AppDeps = realAppDeps()): Command {
  return {
    name: 'polish',
    usage: USAGE,
    summary:
      'Post the findings of a polish round as a GitHub review, list the review guides of a diff, measure the time of each step of a round, remap the findings after a rebase, list a stack and keep the ledger of its rounds, show who posts, record the rounds in the knowledge base',
    run(argv, io) {
      const args = parseArgs(argv, {
        booleans: ['post', 'write', 'json', 'finish', 'areas', 'stack'],
      })
      const action = ACTIONS.get(args.positionals[0])
      checkRepo(args)
      if (action) return action(exec, args, io, deps)
      throw new UsageError(
        'use `polish review`, `polish guides`, `polish time`, `polish remap`, `polish stack`, `polish app` or `polish ladder`; run `skillsaw polish --help` for the arguments',
      )
    },
  }
}

export const command: Command = polishCommand(realExec)
