// Reads the review comments of a pull request with `gh api`, or of a comments file, and gives the
// queue of `remediate threads`.
import { readFileSync } from 'node:fs'
import { UsageError } from '../core/command'
import type { Exec } from '../polish/exec'
import { api } from '../polish/post'
import { buildQueue, type Comment, type From, type Queue, type RawThread } from './queue'

const THREADS = `query($owner: String!, $name: String!, $pr: Int!, $after: String) {
  repository(owner: $owner, name: $name) {
    pullRequest(number: $pr) {
      reviewThreads(first: 100, after: $after) {
        pageInfo { hasNextPage endCursor }
        nodes {
          id isResolved isOutdated path line
          comments(first: 100) {
            nodes { databaseId body url createdAt authorAssociation author { login __typename } }
          }
        }
      }
    }
  }
}`

const NO_GRAPHQL =
  'GraphQL is not available, so the resolved state of each thread is not known. A resolved thread can be in the queue.'

interface User {
  login: string
  type?: string
}
export interface RestComment {
  id: number
  user: User | null
  body: string
  author_association?: string
  path?: string
  line?: number | null
  in_reply_to_id?: number
  html_url?: string
  created_at?: string
  submitted_at?: string
}
interface Node {
  id: string
  isResolved: boolean
  isOutdated: boolean
  path: string
  line: number | null
  comments: {
    nodes: {
      databaseId: number
      body: string
      url: string
      createdAt: string
      authorAssociation?: string
      author: { login: string; __typename: string } | null
    }[]
  }
}
interface ThreadsData {
  data?: {
    repository?: {
      pullRequest?: {
        reviewThreads: { pageInfo: { hasNextPage: boolean; endCursor?: string }; nodes: Node[] }
      }
    }
  }
}

const GHOST = 'ghost'
const isBot = (u: User | null) => u?.type === 'Bot' || !!u?.login.endsWith('[bot]')

export const comment = (c: RestComment): Comment => ({
  id: c.id,
  author: c.user?.login ?? GHOST,
  bot: isBot(c.user),
  body: c.body ?? '',
  ...(c.author_association ? { association: c.author_association } : {}),
  ...((c.created_at ?? c.submitted_at) ? { at: c.created_at ?? c.submitted_at } : {}),
  ...(c.html_url ? { url: c.html_url } : {}),
})

/** Each page of a REST list. */
export function pages<T>(exec: Exec, path: string): T[] {
  const all: T[] = []
  for (let page = 1; ; page++) {
    const part = (api(exec, 'GET', `${path}?per_page=100&page=${page}`) ?? []) as T[]
    all.push(...part)
    if (part.length < 100) return all
  }
}

const place = (path: string | undefined, line: number | null | undefined) => ({
  ...(path ? { path } : {}),
  ...(typeof line === 'number' ? { line } : {}),
})

/**
 * Each review thread of the pull request from GraphQL, page by page.
 *
 * @throws Error when GraphQL is not available or gives no threads.
 */
export function threadNodes(exec: Exec, repo: string, pr: number): Node[] {
  const [owner, name] = repo.split('/')
  const nodes: Node[] = []
  for (let after: string | undefined; ;) {
    const variables = { owner, name, pr, ...(after ? { after } : {}) }
    const data = api(exec, 'POST', 'graphql', { query: THREADS, variables }) as ThreadsData
    const threads = data?.data?.repository?.pullRequest?.reviewThreads
    if (!threads) throw new Error('GitHub gave no review threads')
    nodes.push(...threads.nodes)
    if (!threads.pageInfo?.hasNextPage || !threads.pageInfo.endCursor) return nodes
    after = threads.pageInfo.endCursor
  }
}

/** The review threads from GraphQL, or undefined when GraphQL is not available. */
function graphThreads(exec: Exec, repo: string, pr: number): RawThread[] | undefined {
  let nodes: Node[]
  try {
    nodes = threadNodes(exec, repo, pr)
  } catch {
    return undefined
  }
  return nodes
    .filter(n => n.comments.nodes.length)
    .map((n): RawThread => {
      const comments = n.comments.nodes.map(c =>
        comment({
          id: c.databaseId,
          user: c.author ? { login: c.author.login, type: c.author.__typename } : null,
          body: c.body,
          html_url: c.url,
          created_at: c.createdAt,
          ...(c.authorAssociation ? { author_association: c.authorAssociation } : {}),
        }),
      )
      return {
        id: String(comments[0]!.id),
        type: 'thread',
        ...place(n.path, n.line),
        resolved: n.isResolved,
        outdated: n.isOutdated,
        node: n.id,
        ...(comments[0]!.url ? { url: comments[0]!.url } : {}),
        comments,
      }
    })
}

/** The review threads from the REST comments: each first comment with its replies, by id. */
export function restThreads(list: RestComment[]): RawThread[] {
  const sorted = [...list].sort((a, b) => a.id - b.id)
  return sorted
    .filter(c => c.in_reply_to_id === undefined || c.in_reply_to_id === null)
    .map(first => ({
      id: String(first.id),
      type: 'thread' as const,
      ...place(first.path, first.line),
      resolved: null,
      // GitHub gives no line for a comment on code that a later commit changed.
      outdated: typeof first.line !== 'number',
      ...(first.html_url ? { url: first.html_url } : {}),
      comments: [first, ...sorted.filter(c => c.in_reply_to_id === first.id)].map(comment),
    }))
}

/** A review body or a top-level comment as a thread of one comment. */
const single = (type: 'review' | 'comment', c: RestComment): RawThread => ({
  id: `${type}-${c.id}`,
  type,
  resolved: null,
  outdated: false,
  ...(c.html_url ? { url: c.html_url } : {}),
  comments: [comment(c)],
})

export interface FetchInput {
  repo: string
  pr: number
  from: From
}

/**
 * The queue of a pull request: its review threads (GraphQL, else the REST comments), its review
 * bodies and its top-level comments.
 *
 * @throws UsageError when gh cannot read the pull request.
 */
export function fetchQueue(exec: Exec, { repo, pr, from }: FetchInput): Queue {
  const base = `repos/${repo}/pulls/${pr}`
  let pull: { user: User | null; head: { sha: string }; base: { ref: string } }
  try {
    pull = api(exec, 'GET', base) as typeof pull
  } catch (e) {
    throw new UsageError(`cannot read pull request ${pr} of ${repo}: ${(e as Error).message}`)
  }
  const graph = graphThreads(exec, repo, pr)
  const threads = graph ?? restThreads(pages<RestComment>(exec, `${base}/comments`))
  const reviews = pages<RestComment>(exec, `${base}/reviews`).map(r => single('review', r))
  const issue = pages<RestComment>(exec, `repos/${repo}/issues/${pr}/comments`)
  const author = pull.user?.login
  const raw = [...threads, ...reviews, ...issue.map(c => single('comment', c))]
  return {
    pr,
    repo,
    source: graph ? 'graphql' : 'rest',
    ...(author ? { author } : {}),
    head: pull.head.sha,
    base: pull.base.ref,
    ...buildQueue(raw, { author, from }),
    warnings: graph ? [] : [NO_GRAPHQL],
  }
}

interface FileComment {
  id: unknown
  author: unknown
  body: unknown
  path?: unknown
  line?: unknown
  bot?: unknown
  resolved?: unknown
  outdated?: unknown
  replies?: unknown
}

const text = (v: unknown): v is string => typeof v === 'string' && v.trim() !== ''

/** One comment of a comments file as a thread. */
function fileThread(c: FileComment, n: number): RawThread {
  const at = `comments[${n}]`
  const bad = (field: string, want: string) =>
    new UsageError(`the comments file: ${at}.${field} must be ${want}`)
  if (!text(c.id) && typeof c.id !== 'number') throw bad('id', 'a string or a number')
  if (!text(c.author)) throw bad('author', 'a name')
  if (!text(c.body)) throw bad('body', 'the text of the comment')
  if (c.path !== undefined && !text(c.path)) throw bad('path', 'a file path')
  if (c.line !== undefined && !(Number.isInteger(c.line) && (c.line as number) > 0))
    throw bad('line', 'a line number')
  const replies = c.replies ?? []
  if (!Array.isArray(replies)) throw bad('replies', 'a list')
  const more = replies.map((r: { author?: unknown; body?: unknown; bot?: unknown }, i): Comment => {
    if (!text(r?.author) || !text(r?.body))
      throw bad(`replies[${i}]`, 'an object with "author" and "body"')
    return { id: `${String(c.id)}.${i + 1}`, author: r.author, bot: r.bot === true, body: r.body }
  })
  const first: Comment = { id: c.id, author: c.author, bot: c.bot === true, body: c.body }
  return {
    id: String(c.id),
    type: c.path ? 'thread' : 'comment',
    ...place(c.path as string | undefined, c.line as number | undefined),
    resolved: c.resolved === true,
    outdated: c.outdated === true,
    comments: [first, ...more],
  }
}

/**
 * The queue of a comments file (`remediate-comments/reference/comments-file.md`): the review
 * comments of a host that is not GitHub, which the user wrote or exported.
 *
 * @throws UsageError for a file that is not in the format.
 */
export function fileQueue(path: string, from: From): Queue {
  let data: { author?: unknown; comments?: unknown }
  try {
    data = JSON.parse(readFileSync(path, 'utf8')) as typeof data
  } catch (e) {
    throw new UsageError(`cannot read the comments file ${path}: ${(e as Error).message}`)
  }
  if (!Array.isArray(data?.comments))
    throw new UsageError('the comments file: "comments" must be a list')
  if (data.author !== undefined && !text(data.author))
    throw new UsageError('the comments file: "author" must be a name')
  const raw = (data.comments as FileComment[]).map(fileThread)
  const twice = raw.find((t, i) => raw.findIndex(o => o.id === t.id) !== i)
  if (twice) throw new UsageError(`the comments file: the id ${twice.id} is there two times`)
  const author = data.author as string | undefined
  return {
    source: 'file',
    ...(author ? { author } : {}),
    ...buildQueue(raw, { author, from }),
    warnings: [],
  }
}
