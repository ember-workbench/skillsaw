import { fakeExec, type Call } from '../polish/helpers'

export const REPO = 'acme/widget'
export const PULL = `repos/${REPO}/pulls/7`
export const ISSUE = `repos/${REPO}/issues/7`

/** The endpoint of a gh call: the REST path or `graphql`. */
export const endpoint = (c: Call) => c.args.find(a => a.startsWith('repos/') || a === 'graphql')
export const method = (c: Call) =>
  c.args.includes('-X') ? c.args[c.args.indexOf('-X') + 1] : 'GET'

const user = (login: string, bot = false) => ({ login, type: bot ? 'Bot' : 'User' })

/** One review comment of the REST API. */
export const restComment = (
  id: number,
  login: string,
  body: string,
  over: Record<string, unknown> = {},
) => ({
  id,
  user: user(login, login.endsWith('[bot]')),
  body,
  path: 'src/jobs/retry.ts',
  line: 42,
  html_url: `https://github.com/${REPO}/pull/7#discussion_r${id}`,
  created_at: '2026-12-01T10:00:00Z',
  ...over,
})

/** One review thread of the GraphQL API. */
export const node = (
  id: string,
  comments: [number, string, string, string?][],
  over: Record<string, unknown> = {},
) => ({
  id,
  isResolved: false,
  isOutdated: false,
  path: 'src/jobs/retry.ts',
  line: 42,
  comments: {
    nodes: comments.map(([databaseId, login, body, authorAssociation = 'NONE']) => ({
      databaseId,
      body,
      authorAssociation,
      url: `https://github.com/${REPO}/pull/7#discussion_r${databaseId}`,
      createdAt: '2026-12-01T10:00:00Z',
      author: { login, __typename: login.endsWith('[bot]') ? 'Bot' : 'User' },
    })),
  },
  ...over,
})

export interface Remote {
  /** The GraphQL threads. Absent: GraphQL fails, and the REST comments give the threads. */
  nodes?: unknown[]
  /** The count of threads on one GraphQL page. Default: 100. */
  pageSize?: number
  comments?: unknown[]
  reviews?: unknown[]
  issue?: unknown[]
  over?: (c: Call) => ReturnType<Parameters<typeof fakeExec>[0]>
}

/** A fake GitHub: pull request 7 of acme/widget, by the author `ana`. */
export function github(r: Remote = {}) {
  return fakeExec(c => {
    const o = r.over?.(c)
    if (o) return o
    if (c.cmd === 'git' && c.args.includes('get-url'))
      return { stdout: 'git@github.com:acme/widget.git\n' }
    if (c.cmd !== 'gh') return undefined
    const path = endpoint(c)
    if (path === 'graphql') {
      if (!r.nodes) return { code: 1, stderr: 'gh: GraphQL is not available (HTTP 403)' }
      // Two threads on each page, so a test can show the paging.
      const size = r.pageSize ?? 100
      const after = Number((c.input as { variables?: { after?: string } }).variables?.after ?? 0)
      const hasNextPage = after + size < r.nodes.length
      return {
        stdout: JSON.stringify({
          data: {
            repository: {
              pullRequest: {
                reviewThreads: {
                  pageInfo: { hasNextPage, endCursor: String(after + size) },
                  nodes: r.nodes.slice(after, after + size),
                },
              },
            },
          },
        }),
      }
    }
    if (method(c) !== 'GET') return undefined
    if (path === PULL)
      return {
        stdout: JSON.stringify({
          user: user('ana'),
          head: { sha: 'a'.repeat(40), ref: 'feat/retry' },
          base: { ref: 'main' },
        }),
      }
    if (path?.startsWith(`${PULL}/comments?`))
      return { stdout: JSON.stringify(path.endsWith('page=1') ? (r.comments ?? []) : []) }
    if (path?.startsWith(`${PULL}/reviews?`))
      return { stdout: JSON.stringify(path.endsWith('page=1') ? (r.reviews ?? []) : []) }
    if (path?.startsWith(`${ISSUE}/comments?`))
      return { stdout: JSON.stringify(path.endsWith('page=1') ? (r.issue ?? []) : []) }
    return undefined
  })
}
