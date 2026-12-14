import { isAbsolute, join, relative } from 'node:path'
import { flag, parseArgs, required, type Args } from '../core/args'
import { printCheck } from '../core/check'
import { UsageError, type Command, type IO } from '../core/command'
import { configToken, noApp, realAppDeps, type AppDeps } from '../polish/app'
import { realExec, type Exec } from '../polish/exec'
import { checkRepo, resolveRepo } from '../polish/post'
import { FROM, type From, type Queue, type QueueItem } from '../remediate/queue'
import { postReplies, readReplies, replyProblems, writeReplies } from '../remediate/reply'
import { fetchQueue, fileQueue } from '../remediate/threads'

const USAGE = `skillsaw remediate <action>

  threads (--pr NUMBER | --from-file FILE) [--from people|bots|all] [--repo OWNER/NAME] [--json]
                       Print the queue of a pull request: each review thread, review body and
                       top-level comment that needs an answer. Not in the queue: a resolved thread,
                       a thread whose last comment is a reply of the remediate-comments skill or of
                       the author of the pull request, and a finding of a polish round whose state
                       is Fixed or Accepted. A polish finding with the state Not fixed is in the
                       queue. A hidden marker counts only from a bot, from the author of the pull
                       request or from a person with write access. The threads come from the
                       GraphQL API of GitHub. With no GraphQL,
                       they come from the REST comments: the resolved state is then not known
                       (null), and a warning says so. It changes nothing on GitHub.

  --pr NUMBER          The pull request.
  --from-file FILE     With no GitHub: the comments of a JSON file
                       (remediate-comments/reference/comments-file.md).
  --from WHO           people, bots (with the polish findings) or all. Default: all.
  --repo OWNER/NAME    The GitHub repo. Default: the origin remote, else \`gh repo view\`.
  --json               Print the queue as JSON: "threads" (id, type, from, author, path, line,
                       resolved, outdated, comments with the association of each author), "skipped" (the counts by reason) and
                       "warnings". Default: one line for each thread.

  reply --record FILE (--pr NUMBER [--thread ID] [--resolve] | --out DIR) [--repo OWNER/NAME]
                       Post the replies of a reply record (remediate-comments/reference/reply.md):
                       each one in its thread, or as a comment of the pull request for a review
                       body or a top-level comment. A reply has the state (Fixed with the commit,
                       Declined, Ticket with the link, or Answered), the text, the author line and
                       a hidden marker, <!-- skillsaw:review {…} -->. A thread whose last comment
                       is a reply of the skill gets no second reply. Posts as the GitHub App of \`polish app\`;
                       with no app, posts as you. Exit code 1: the text of the record is not STE
                       (\`prose check\`), and nothing posts.

  --record FILE        The reply record, as JSON.
  --pr NUMBER          The pull request.
  --thread ID          Post only the reply of this thread.
  --resolve            Also resolve the thread of each Fixed reply. Default: resolve no thread.
  --out DIR            With no GitHub: write round-<n>.json and round-<n>.md to DIR, and post
                       nothing.`

const pullNumber = (pr: string) => {
  if (!/^[1-9]\d*$/.test(pr)) throw new UsageError('--pr must be a pull request number')
  return Number(pr)
}

const needRepo = (exec: Exec, args: Args, io: IO) => {
  const repo = flag(args, 'repo') ?? resolveRepo(exec, io.cwd)
  if (!repo) throw new UsageError('cannot find the GitHub repo: give --repo OWNER/NAME')
  return repo
}

const inRepo = (io: IO, path: string) => (isAbsolute(path) ? path : join(io.cwd, path))

/** One line for a thread: its id, who asks, the author, the place and the start of the comment. */
function threadLine(t: QueueItem): string {
  const place = t.path ? `${t.path}${t.line ? `:${t.line}` : ''}` : t.type
  const start = t.comments[0]!.body.replace(/\s+/g, ' ').trim()
  const marks = t.outdated ? ' (outdated)' : ''
  return [t.id, t.from, t.author, `${place}${marks}`, start.slice(0, 80)].join('  ')
}

function countLine(q: Queue): string {
  const s = q.skipped
  const n = q.threads.length
  return `${n} thread${n === 1 ? '' : 's'} in the queue. Not in the queue: ${s.resolved} resolved, ${s.answered} answered, ${s.closed} closed polish findings, ${s.filtered} from a different source.`
}

function threads(exec: Exec, args: Args, io: IO): number {
  const pr = flag(args, 'pr')
  const file = flag(args, 'from-file')
  const from = (flag(args, 'from') ?? 'all') as From
  if (!FROM.includes(from)) throw new UsageError('--from must be people, bots or all')
  if (!pr && !file) throw new UsageError('remediate threads needs --pr NUMBER or --from-file FILE')
  const queue = file
    ? fileQueue(inRepo(io, file), from)
    : fetchQueue(exec, { repo: needRepo(exec, args, io), pr: pullNumber(pr!), from })
  queue.warnings.forEach(w => io.err(`warning: ${w}`))
  if (args.flags.json) io.out(JSON.stringify(queue, null, 2))
  else {
    queue.threads.forEach(t => io.out(threadLine(t)))
    io.out(countLine(queue))
  }
  return 0
}

async function reply(exec: Exec, args: Args, io: IO, deps: AppDeps): Promise<number> {
  const file = required(args, 'record')
  const record = readReplies(inRepo(io, file))
  const pr = flag(args, 'pr')
  const out = flag(args, 'out')
  if (!pr && !out) throw new UsageError('remediate reply needs --pr NUMBER or --out DIR')
  if (out && args.flags.resolve) throw new UsageError('--resolve needs --pr NUMBER, with no --out')
  if (out && flag(args, 'thread')) throw new UsageError('--thread needs --pr NUMBER, with no --out')
  // People read this text on the pull request: it must be STE before the post.
  const prose = replyProblems(record)
  if (prose.length) return printCheck(io, file, prose) ? 1 : 0
  if (out) {
    writeReplies(record, inRepo(io, out)).forEach(p => io.out(`Wrote ${relative(io.cwd, p)}`))
    return 0
  }
  const repo = needRepo(exec, args, io)
  const thread = flag(args, 'thread')
  try {
    const token = await configToken(deps, io, repo, noApp('remediate', 'each reply'))
    return postReplies({
      exec,
      repo,
      pr: pullNumber(pr!),
      record,
      out: io.out,
      resolve: args.flags.resolve === true,
      ...(thread ? { thread } : {}),
      ...(token ? { token } : {}),
    })
  } catch (e) {
    if (e instanceof UsageError) throw e
    io.err(`error: ${(e as Error).message}`)
    return 1
  }
}

/** The `remediate` command with a given runner of git and gh, and of the app. Tests give fakes. */
export function remediateCommand(exec: Exec, deps: AppDeps = realAppDeps()): Command {
  return {
    name: 'remediate',
    usage: USAGE,
    summary:
      'List the review comments of a pull request that need an answer, and post the reply to each one',
    run(argv, io) {
      const args = parseArgs(argv, { booleans: ['json', 'resolve'] })
      const action = args.positionals[0]
      checkRepo(args)
      if (action === 'threads') return threads(exec, args, io)
      if (action === 'reply') return reply(exec, args, io, deps)
      throw new UsageError(
        'use `remediate threads` or `remediate reply`; run `skillsaw remediate --help` for the arguments',
      )
    },
  }
}

export const command: Command = remediateCommand(realExec)
