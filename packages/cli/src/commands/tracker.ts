import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { flag, parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import { loadConfig, saveConfig } from '../core/config'
import { parse } from '../core/html'
import { pageUrl, TRACKERS } from '../core/tracker'
import { pageLink, withPart } from '../share/links'
import { LINEAR_URL, TREE_KEY } from '../tree/core'
import { kbPath, keyOf, readRepo, readTree } from '../tree/tree'

const USAGE = `skillsaw tracker <action>

  show   Print the tracker config as JSON. Exit code 1: the repo has no tracker config.
  set [--kind ${TRACKERS.join('|')}] [--space NAME] [--pages-url URL] [--issue-url URL]
      [--docs linear|none] [--docs-project URL]
         Write the tracker config into .skillsaw/config.json. One flag or more is necessary.
  url <file> [--part ID] [--team]
         Print the URL that opens a page from a ticket.

  --kind       The issue tracker of the repo.
  --space      The team, the repo (owner/name) or the project key where tickets go.
  --pages-url  The https URL where the pages of the repo are served. A ticket links a page under it.
               With no pages URL, url gives the blob URL of a GitHub remote origin.
  --issue-url  The https URL of an issue, with {id} for the issue ID, for example
               https://linear.app/team/issue/{id}. tree build copies it into links.json.
  --docs       linear: the skills also publish each page as a Linear document
               (\`publish <page> --to linear\`). none: they do not.
  --docs-project
               The https://linear.app/ URL of the project where a page goes as a Linear document
               when the page has no project of its own (\`publish <page> --to linear\`).
  --part       The id of a section or a card of the page, such as FR-2 or rollout. The page must have it.
  --team       Print the claude.ai link of the page (tree publish-record writes it), not the public link.
               A page in the published bundle gets the link of the bundle with its page link.
  <file>       A page or its folder, relative to the repo root.`

/** The tracker section of the config, with string values only. */
function section(raw: Record<string, unknown>): Record<string, string> | undefined {
  const t = raw.tracker
  if (typeof t !== 'object' || t === null) return undefined
  return Object.fromEntries(
    Object.entries(t).filter((e): e is [string, string] => typeof e[1] === 'string'),
  )
}

/** Throws when the page has no element with the id `part`: a ticket must not get a broken link. */
function checkPart(root: string, path: string, part: string): void {
  const full = resolve(root, path)
  const file = existsSync(full) && statSync(full).isDirectory() ? join(full, 'index.html') : full
  if (!existsSync(file)) throw new UsageError(`${path} is not there, so --part cannot be checked`)
  if (!parse(readFileSync(file, 'utf8')).byId(part))
    throw new UsageError(`${path} has no part with the id ${part}`)
}

/**
 * The link of a page in the published bundle, with its page link: the claude.ai link of the bundle
 * (`team`), or the viewer under `tracker.pagesUrl`, as the Share panel of the viewer gives them.
 * Undefined when the record of the bundle does not have the page, or there is no pages URL.
 */
function bundleUrl(
  root: string,
  path: string,
  team: boolean,
  pagesUrl: string | undefined,
): string | undefined {
  const repo = readRepo(root)
  const record = readTree(root, repo.dir).published[TREE_KEY]
  if (!record?.pages) return undefined
  let key: string
  try {
    key = keyOf(repo, path)
  } catch {
    return undefined // not a page of the knowledge base: its address, as before
  }
  if (!(key in record.pages)) return undefined
  const base = team
    ? record.url
    : pagesUrl
      ? `${pagesUrl.replace(/\/+$/, '')}/${kbPath(repo.dir)}`
      : ''
  return base ? withPart(base, pageLink(key)) : undefined
}

/** The own claude.ai link of a page, from `published` of tree.json. */
function teamUrl(root: string, path: string): string {
  const repo = readRepo(root)
  const key = keyOf(repo, path)
  const url = readTree(root, repo.dir).published[key]?.url
  if (!url)
    throw new UsageError(
      `${path} has no claude.ai link: publish it, then run \`tree publish-record ${path} --url <link>\``,
    )
  return url
}

export const command: Command = {
  name: 'tracker',
  usage: USAGE,
  summary:
    'Show or set the issue tracker, or print the URL of a page for a ticket: tracker show | tracker set --kind K --space S --pages-url URL | tracker url <file> [--part ID] [--team]',
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['team'] })
    const [action, path] = args.positionals
    const config = loadConfig(io.cwd)
    const tracker = section(config.raw)
    if (action === 'show') {
      io.out(JSON.stringify(tracker ?? {}, null, 2))
      // Exit code 1 tells a skill that the repo has no tracker config, so the skill asks for it.
      return tracker ? 0 : 1
    }
    if (action === 'set') {
      const kind = flag(args, 'kind')
      const space = flag(args, 'space')
      const pagesUrl = flag(args, 'pages-url')
      const issueUrl = flag(args, 'issue-url')
      const docs = flag(args, 'docs')
      if (docs !== undefined && docs !== 'linear' && docs !== 'none')
        throw new UsageError('--docs must be linear or none')
      const docsProject = flag(args, 'docs-project')
      if (docsProject !== undefined && !LINEAR_URL.test(docsProject))
        throw new UsageError('--docs-project must be an https://linear.app/ URL')
      if (kind !== undefined && !(TRACKERS as readonly string[]).includes(kind))
        throw new UsageError(`--kind must be one of: ${TRACKERS.join(', ')}`)
      if (pagesUrl !== undefined && !/^https:\/\/[^\s"<>]+$/.test(pagesUrl))
        throw new UsageError('--pages-url must be an https URL')
      if (
        issueUrl !== undefined &&
        !(/^https:\/\/[^\s"<>]+$/.test(issueUrl) && issueUrl.includes('{id}'))
      )
        throw new UsageError('--issue-url must be an https URL with {id} in it')
      const patch = Object.fromEntries(
        Object.entries({ kind, space, pagesUrl, issueUrl, docs, docsProject }).filter(
          e => e[1] !== undefined,
        ),
      )
      if (!Object.keys(patch).length)
        throw new UsageError('tracker set needs one flag or more, for example --kind')
      saveConfig(io.cwd, { tracker: patch })
      io.out(JSON.stringify(section(loadConfig(io.cwd).raw), null, 2))
      return 0
    }
    if (action === 'url') {
      if (!path) throw new UsageError('use `tracker url <file>`')
      const part = flag(args, 'part')
      if (part !== undefined) checkPart(io.cwd, path, part)
      const team = args.flags.team === true
      const url =
        bundleUrl(io.cwd, path, team, tracker?.pagesUrl) ??
        (team ? teamUrl(io.cwd, path) : pageUrl(io.cwd, path, tracker?.pagesUrl))
      io.out(withPart(url, part ?? ''))
      return 0
    }
    throw new UsageError('use `tracker show`, `tracker set` or `tracker url`')
  },
}
