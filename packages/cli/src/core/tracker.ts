// The epic or project of the issue tracker that a page belongs to, and the tracker config.
import { execFileSync } from 'node:child_process'
import { relative, resolve } from 'node:path'
import type { Args } from './args'
import { flag } from './args'
import { UsageError } from './command'
import { escapeHtml, type Node } from './html'

export const TRACKER_KINDS = ['epic', 'project'] as const
export type TrackerKind = (typeof TRACKER_KINDS)[number]
export interface TrackerTarget {
  kind: TrackerKind
  url: string
}

/** The trackers that `tracker set --kind` accepts. `other` is any tracker with web links. */
export const TRACKERS = ['linear', 'github', 'jira', 'kiln', 'other'] as const

const HTTP = /^https?:\/\/[^\s"<>]+$/

/** The target of `--epic URL` or `--project URL`, or undefined when the user gave neither. */
export function trackerTarget(args: Args): TrackerTarget | undefined {
  const epic = flag(args, 'epic')
  const project = flag(args, 'project')
  if (epic !== undefined && project !== undefined)
    throw new UsageError('use --epic or --project, not both')
  const kind = epic !== undefined ? 'epic' : 'project'
  const url = epic ?? project
  if (url === undefined) return undefined
  if (!HTTP.test(url)) throw new UsageError(`--${kind} must be an http(s) URL`)
  return { kind, url }
}

/** Adds the header cell of the target before the first `</dl>` of the page: the header list. */
export function addTrackerCell(text: string, target: TrackerTarget | undefined): string {
  if (!target) return text
  const label = target.kind === 'epic' ? 'Epic' : 'Project'
  const url = escapeHtml(target.url)
  const cell = `  <div><dt>${label}</dt><dd data-meta="tracker" data-tracker="${target.kind}"><a href="${url}">${url}</a></dd></div>\n  `
  return text.replace('</dl>', () => `${cell}</dl>`)
}

/** The problems of the optional tracker cells. A page with no cell has none. */
export function trackerErrors(doc: Node): string[] {
  return doc
    .findAll('dd')
    .filter(dd => dd.attrs['data-meta'] === 'tracker')
    .flatMap(dd => {
      const errors: string[] = []
      if (!(TRACKER_KINDS as readonly string[]).includes(dd.attrs['data-tracker'] ?? ''))
        errors.push('dd[data-meta="tracker"] needs data-tracker: epic or project')
      const hrefs = dd.findAll('a').map(a => a.attrs.href ?? '')
      if (!hrefs.length) errors.push('dd[data-meta="tracker"] needs a link to the epic or project')
      for (const href of hrefs)
        if (!HTTP.test(href)) errors.push(`the tracker link ${href} must be an http(s) URL`)
      return errors
    })
}

/** `owner/name` of a github.com remote URL, with the HTTPS, SSH and SSH host alias forms. */
export function githubRepo(url: string): string | undefined {
  const m = /github\.com[^:/]*[:/](?:\d+\/)?([\w.-]+)\/([\w.-]+?)(?:\.git)?\/?$/.exec(url.trim())
  return m ? `${m[1]}/${m[2]}` : undefined
}

/** The https URL of a GitHub remote `origin`, or undefined. */
function originUrl(root: string): string | undefined {
  try {
    const remote = execFileSync('git', ['-C', root, 'remote', 'get-url', 'origin'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    })
    const repo = githubRepo(remote)
    return repo && `https://github.com/${repo}`
  } catch {
    return undefined
  }
}

/**
 * The URL that opens a page from a ticket: under `pagesUrl`, or else the blob URL of a GitHub remote.
 * A folder gets its `index.html`.
 */
export function pageUrl(root: string, path: string, pagesUrl: string | undefined): string {
  let rel = relative(root, resolve(root, path)).split('\\').join('/')
  if (rel.startsWith('..')) throw new UsageError(`${path} is not in the repo`)
  if (!rel.endsWith('.html')) rel = `${rel.replace(/\/$/, '')}/index.html`
  if (pagesUrl) return `${pagesUrl.replace(/\/$/, '')}/${rel}`
  const repo = originUrl(root)
  if (!repo)
    throw new UsageError(
      'no pages URL: run `tracker set --pages-url https://…`, or add a GitHub remote origin',
    )
  return `${repo}/blob/HEAD/${rel}`
}
