import { UsageError } from '../core/command'
import { loadConfig } from '../core/config'
import { originRepo } from '../core/tracker'
import { keyOf, readRepo } from '../tree/tree'

/** What a check of Lumberyard found: `ok` is false with a problem in `message`. */
export interface LumberyardStatus {
  ok: boolean
  /** The count of the pages of the repo in the index, when the index has the repo. */
  pages?: number
  message: string
}

/** The part of `fetch` that the check uses. Tests give their own. */
export type Fetch = (
  url: string,
) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>

interface Index {
  projects?: { slug?: string; repo?: string; problem?: string }[]
  pages?: { id?: string; project?: string }[]
}

/** The project slug of a repo in Lumberyard: the repo name in lower case. */
const project = (repo: string) => repo.split('/')[1]!.toLowerCase()

/** The Lumberyard link of a page: `<place>/p/<project>/<key>`. The place ends with the team slug. */
export function lumberyardLink(place: string, repo: string, key: string): string {
  return `${place.replace(/\/+$/, '')}/p/${project(repo)}/${key}`
}

/** The place and the GitHub repo of a repo with the target `lumberyard`. Throws when one is absent. */
export function lumberyardOf(root: string): { place: string; repo: string } {
  const { target, place } = loadConfig(root)
  if (target !== 'lumberyard')
    throw new UsageError('the doc target is not lumberyard: run `docs set --target lumberyard`')
  if (!place)
    throw new UsageError(
      'no Lumberyard place: run `docs set --place https://<lumberyard host>/<team>`',
    )
  const repo = originRepo(root)
  if (!repo) throw new UsageError('Lumberyard reads a GitHub repo: add a GitHub remote origin')
  return { place, repo }
}

/** The Lumberyard link of the page at `path`. */
export function lumberyardUrl(root: string, path: string): string {
  const { place, repo } = lumberyardOf(root)
  return lumberyardLink(place, repo, keyOf(readRepo(root), path))
}

/**
 * Reads the index of the team and says if Lumberyard has the repo, and the page `key` when given.
 * Lumberyard reads the default branch after each push, so nothing is sent here.
 */
export async function lumberyardStatus(
  place: string,
  repo: string,
  key: string | undefined,
  get: Fetch = url => fetch(url),
): Promise<LumberyardStatus> {
  const at = new URL(place)
  const slug = at.pathname.split('/').filter(Boolean)[0] ?? ''
  let index: Index
  try {
    const res = await get(`${at.origin}/api/orgs/${slug}/index`)
    if (res.status === 404)
      return { ok: false, message: `Lumberyard has no team ${slug}, or the team is private` }
    if (!res.ok) return { ok: false, message: `Lumberyard answered ${res.status}` }
    index = (await res.json()) as Index
  } catch (e) {
    return { ok: false, message: `Lumberyard did not answer: ${(e as Error).message}` }
  }
  // By the slug, not by `repo`: the index can keep the old owner of a repo that moved.
  const found = index.projects?.find(p => p.slug === project(repo))
  if (!found)
    return {
      ok: false,
      message: `Lumberyard does not have ${repo}: install the Lumberyard GitHub App on the repo`,
    }
  if (found.problem) return { ok: false, message: found.problem }
  const ids = (index.pages ?? []).filter(p => p.project === found.slug).map(p => p.id)
  if (key !== undefined && !ids.includes(`${found.slug}/${key}`))
    return {
      ok: false,
      pages: ids.length,
      message: `Lumberyard does not have ${key}: merge it into the default branch, then push`,
    }
  return {
    ok: true,
    pages: ids.length,
    message: `Lumberyard has ${ids.length} ${ids.length === 1 ? 'page' : 'pages'} of ${repo}`,
  }
}
