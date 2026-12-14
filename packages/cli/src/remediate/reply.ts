// The replies of one round of `remediate-comments`: the reply record, the text of each reply, the
// post with `gh api` and the files of a round with no GitHub.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from '../core/command'
import type { Exec } from '../polish/exec'
import { Refused, api } from '../polish/post'
import { EMOJI } from '../polish/review'
import { fieldErrors } from '../prose/prose'
import { STATES, isReply, markerOf, replyMarker, type State } from './queue'
import { comment, pages, threadNodes, type RestComment } from './threads'

export interface Reply {
  /** The id of the thread in the queue of `remediate threads`. */
  thread: string
  state: State
  /** What changed, or the reason, in the words of the agent. */
  text: string
  /** The commit of the fix. Necessary for `fixed`. */
  sha?: string
  /** The link of the ticket. Necessary for `ticket`. */
  ticket?: string
  /** The author of the comment, and its place. The files of a round and a moved reply show them. */
  to?: string
  path?: string
  line?: number
}

export interface ReplyRecord {
  round: number
  /** The agent that made the fixes, for example "Claude Code". */
  agent: string
  /** The author labs (`cross-lab-review.md`). */
  authors: string[]
  reviewer?: string
  replies: Reply[]
}

const LABELS: Record<State, string> = {
  fixed: `${EMOJI.state.fixed} **Fixed**`,
  declined: `${EMOJI.state['not-fixed']} **Declined**`,
  ticket: `${EMOJI.fixable} **Ticket**`,
  answered: '💬 **Answered**',
}

const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''
const SHA = /^[0-9a-f]{7,40}$/
const LINK = /^https?:\/\/\S+$/

/** The problem of one reply of the record, or undefined. */
function replyProblem(r: Reply): string | undefined {
  if (!text(r?.thread)) return '"thread" must be the id of a thread of the queue'
  if (!STATES.includes(r.state)) return `"state" must be one of ${STATES.join(', ')}`
  if (!text(r.text) || /^none\.?$/i.test(r.text.trim()))
    return '"text" must say what changed, or give the reason'
  if (r.state === 'fixed' && !(text(r.sha) && SHA.test(r.sha)))
    return '"sha" must be the commit of the fix'
  if (r.state === 'ticket' && !(text(r.ticket) && LINK.test(r.ticket)))
    return '"ticket" must be the link of the ticket'
  if (r.line !== undefined && !(Number.isInteger(r.line) && r.line > 0))
    return '"line" must be a line number'
  return undefined
}

/**
 * Reads and validates a reply record (`remediate-comments/reference/reply.md`).
 *
 * @throws UsageError for a file that is not a record.
 */
export function readReplies(path: string): ReplyRecord {
  let r: ReplyRecord
  try {
    r = JSON.parse(readFileSync(path, 'utf8')) as ReplyRecord
  } catch (e) {
    throw new UsageError(`cannot read the reply record ${path}: ${(e as Error).message}`)
  }
  const bad = (message: string) => new UsageError(`the reply record: ${message}`)
  if (!Number.isInteger(r?.round) || r.round < 1) throw bad('"round" must be a number, 1 or more')
  if (!text(r.agent)) throw bad('"agent" must be the name of the agent that made the fixes')
  if (!Array.isArray(r.authors) || !r.authors.length || !r.authors.every(text))
    throw bad('"authors" must list the author labs')
  if (r.reviewer !== undefined && !text(r.reviewer)) throw bad('"reviewer" must be a lab')
  if (!Array.isArray(r.replies)) throw bad('"replies" must be a list')
  r.replies.forEach((reply, i) => {
    const problem = replyProblem(reply)
    if (problem) throw bad(`replies[${i}]: ${problem}`)
    if (r.replies.findIndex(o => o.thread === reply.thread) !== i)
      throw bad(`replies[${i}]: the thread ${reply.thread} has two replies`)
  })
  return r
}

/** The prose problems of the text of each reply. People read it on the pull request. */
export const replyProblems = (r: ReplyRecord): string[] =>
  fieldErrors(r.replies.map((reply, i) => [`replies[${i}].text`, reply.text]))

export interface Where {
  repo?: string
  pr?: number
}

/** The state line: the label, with the commit of a fix or the link of a ticket. */
function stateLine(r: Reply, { repo }: Where): string {
  const label = LABELS[r.state]
  if (r.state === 'fixed') {
    const sha = `\`${r.sha!.slice(0, 7)}\``
    return `${label} in ${repo ? `[${sha}](https://github.com/${repo}/commit/${r.sha})` : sha}`
  }
  if (r.state === 'ticket') {
    const name =
      r
        .ticket!.replace(/[/#?]+$/, '')
        .split('/')
        .at(-1) || 'ticket'
    return `${label} [${name}](${r.ticket})`
  }
  return label
}

const location = (r: Reply) => (r.path ? `\`${r.path}${r.line ? `:${r.line}` : ''}\`` : '')

/** The comment that a reply answers, for a reply that is not in a thread. */
function answerLine(r: Reply, { repo, pr }: Where, moved = false): string | undefined {
  const top = /^(comment|review)-(\d+)$/.exec(r.thread)
  if (!top && !moved) return undefined
  const what = `the ${top?.[1] === 'review' ? 'review' : 'comment'}${r.to ? ` of ${r.to}` : ''}`
  const anchor = top?.[1] === 'review' ? 'pullrequestreview' : 'issuecomment'
  const link =
    top && repo && pr
      ? `[${what}](https://github.com/${repo}/pull/${pr}#${anchor}-${top[2]})`
      : what
  const on = moved && location(r) ? ` on ${location(r)}` : ''
  return `In answer to ${link}${on}.`
}

/** The author line: the agent and its lab, and the reviewer of a cross-lab review. */
const authorLine = (r: ReplyRecord) =>
  `— Authored by ${r.agent} (${r.authors.join(', ')}) 🤖${r.reviewer ? `, reviewed by ${r.reviewer}` : ''}`

/**
 * The text of one reply: the state, the text, the author line and the hidden marker. With
 * `moved`, the reply is a pull request comment in place of a thread reply, and names the place.
 */
export function replyBody(record: ReplyRecord, r: Reply, where: Where, moved = false): string {
  const marker = replyMarker({
    round: record.round,
    thread: r.thread,
    state: r.state,
    authors: record.authors,
    ...(record.reviewer ? { reviewer: record.reviewer } : {}),
  })
  const answer = answerLine(r, where, moved)
  return [
    ...(answer ? [answer] : []),
    stateLine(r, where),
    r.text.trim(),
    `${authorLine(record)}\n${marker}`,
  ].join('\n\n')
}

export interface PostInput {
  exec: Exec
  repo: string
  pr: number
  record: ReplyRecord
  out(line: string): void
  /** Only the reply of this thread. */
  thread?: string
  /** Resolve the thread of each fixed reply. */
  resolve?: boolean
  /** The installation token of the GitHub App. Absent: each reply posts as the user of gh. */
  token?: string
}

interface Posted {
  html_url: string
}

const RESOLVE = `mutation($id: ID!) { resolveReviewThread(input: { threadId: $id }) { thread { id } } }`

/** Resolves the review thread whose first comment is `thread`. Returns the problem, or undefined. */
function resolveThread(exec: Exec, repo: string, pr: number, thread: string): string | undefined {
  try {
    const node = threadNodes(exec, repo, pr).find(
      n => String(n.comments.nodes[0]?.databaseId) === thread,
    )
    if (!node) return 'GitHub lists no thread with that first comment'
    api(exec, 'POST', 'graphql', { query: RESOLVE, variables: { id: node.id } })
    return undefined
  } catch (e) {
    return (e as Error).message
  }
}

/**
 * The round of a reply of this skill that is there already, or undefined. In a thread: its last
 * comment is a reply of the skill, so the reviewer wrote nothing after it. For a review body or a
 * top-level comment: a comment of the pull request names it in this round.
 */
function there(
  r: Reply,
  round: number,
  inThreads: RestComment[],
  onPull: RestComment[],
  author: string | undefined,
): number | undefined {
  if (/^\d+$/.test(r.thread)) {
    const id = Number(r.thread)
    const last = inThreads
      .filter(c => c.id === id || c.in_reply_to_id === id)
      .sort((a, b) => a.id - b.id)
      .at(-1)
    return last && isReply(comment(last), author) ? markerOf(last.body)?.round : undefined
  }
  const named = onPull.some(c => {
    const m = markerOf(c.body ?? '')
    return isReply(comment(c), author) && m?.thread === r.thread && m.round === round
  })
  return named ? round : undefined
}

/** Posts one reply: in its thread, else as a comment of the pull request. Returns its URL. */
function postOne(input: PostInput, exec: Exec, r: Reply): string {
  const { repo, pr, record } = input
  const issue = `repos/${repo}/issues/${pr}/comments`
  const where = { repo, pr }
  if (!/^\d+$/.test(r.thread))
    return (api(exec, 'POST', issue, { body: replyBody(record, r, where) }) as Posted).html_url
  try {
    const path = `repos/${repo}/pulls/${pr}/comments/${r.thread}/replies`
    return (api(exec, 'POST', path, { body: replyBody(record, r, where) }) as Posted).html_url
  } catch (e) {
    if (!(e instanceof Refused)) throw e
    input.out(
      `GitHub refused the reply in thread ${r.thread}: ${e.message}. It is a comment of the pull request.`,
    )
    return (api(exec, 'POST', issue, { body: replyBody(record, r, where, true) }) as Posted)
      .html_url
  }
}

/**
 * Posts the replies of the record, each one time for a round. With `resolve`, resolves the thread
 * of each fixed reply. Returns the exit code: 1 when a thread did not resolve.
 *
 * @throws UsageError when `thread` is not in the record.
 */
export function postReplies(input: PostInput): number {
  const { token, repo, pr, record } = input
  const exec: Exec = token
    ? (cmd, args, stdin) => input.exec(cmd, args, stdin, { GH_TOKEN: token })
    : input.exec
  const replies = record.replies.filter(r => !input.thread || r.thread === input.thread)
  if (input.thread && !replies.length)
    throw new UsageError(`the reply record has no reply for the thread ${input.thread}`)
  const author = (
    api(exec, 'GET', `repos/${repo}/pulls/${pr}`) as { user: { login: string } | null }
  ).user?.login
  const inThreads = pages<RestComment>(exec, `repos/${repo}/pulls/${pr}/comments`)
  const onPull = pages<RestComment>(exec, `repos/${repo}/issues/${pr}/comments`)
  let code = 0
  for (const r of replies) {
    const round = there(r, record.round, inThreads, onPull, author)
    if (round !== undefined) {
      input.out(`${r.thread}: the reply of round ${round} is there already. Not posted.`)
      continue
    }
    input.out(`Reply: ${postOne(input, exec, r)}`)
    if (!input.resolve || r.state !== 'fixed' || !/^\d+$/.test(r.thread)) continue
    const problem = resolveThread(exec, repo, pr, r.thread)
    if (problem) code = 1
    input.out(problem ? `cannot resolve thread ${r.thread}: ${problem}` : `Resolved: ${r.thread}`)
  }
  return code
}

/** The heading of a reply in the Markdown file: the author of the comment and its place. */
const heading = (r: Reply) =>
  [r.to, location(r) || r.thread].filter(Boolean).join(' · ') || r.thread

/**
 * Writes the replies of the round to `dir`, for a host with no GitHub: `round-<n>.json` (each
 * thread with the text of its reply) and `round-<n>.md` for the user to read and paste. Returns
 * the two paths.
 */
export function writeReplies(record: ReplyRecord, dir: string): string[] {
  mkdirSync(dir, { recursive: true })
  const replies = record.replies.map(r => ({
    thread: r.thread,
    state: r.state,
    body: replyBody(record, r, {}),
  }))
  const json = join(dir, `round-${record.round}.json`)
  const md = join(dir, `round-${record.round}.md`)
  writeFileSync(json, `${JSON.stringify({ round: record.round, replies }, null, 2)}\n`)
  const parts = record.replies.map((r, i) => `## ${heading(r)}\n\n${replies[i]!.body}`)
  writeFileSync(md, `${[`# Replies of round ${record.round}`, ...parts].join('\n\n')}\n`)
  return [json, md]
}
