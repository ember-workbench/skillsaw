// The data of the viewer: `tree.json` of the bundle, and the same JSON in the viewer page.
import { posix } from 'node:path'
import { TREE_KEY } from '../tree/core'

/** A page of the bundle, in the tree of the viewer. */
export interface ViewerDoc {
  key: string
  kind: string
  /** The short name of the kind, such as `PRD`. */
  label: string
  title: string
  status: string
  /** The date of the last change, or the date of the page. */
  date: string
  lead: string
  /** The path of the page in the bundle, such as `adr/0003-scaled-scroll/index.html`. */
  path: string
  /** The path of its Markdown. A quality report has none: a browser draws its text. */
  md?: string
  /** The page link, such as `adr-0003-scaled-scroll`. */
  link: string
  /** The depth of the page under its project: 0 for the project. */
  depth: number
  sections: { id: string; text: string }[]
}

/** A pull request with a polish ladder. The link opens the quality report of its last round. */
export interface ViewerPr {
  key: string
  /** `#<number> <title>`, or the title when the ladder has no pull request number. */
  title: string
  state: string
  /** The claude.ai link of the report, or `#` and the page link of a report page in the bundle. */
  href: string
  /** The page keys of the report pages of the rounds in the bundle. The viewer shows them under the branch. */
  reports?: string[]
}

export interface ViewerIndex {
  key: string
  kind: string
  title: string
  path: string
  md?: string
  link: string
}

export interface ViewerData {
  title: string
  owner: string
  lead: string
  up?: { title: string; url: string }
  /** The version of the CLI that wrote the bundle, and where its runtime comes from. */
  cli: string
  mode: string
  /** The claude.ai link of the bundle (the team link), from `published.tree` of tree.json. */
  team?: string
  /** The address of the viewer under `tracker.pagesUrl` (the public link). */
  public?: string
  /** tracker.pagesUrl: the share control puts the public link first on the public site. */
  publicBase?: string
  /** The knowledge base page, which the viewer shows as its overview. */
  overview: string
  groups: {
    id: string
    title: string
    projects: {
      key: string
      title: string
      pane: string
      docs: ViewerDoc[]
      /** The pull requests of the ladders of the pages of the project. */
      prs?: ViewerPr[]
      /**
       * In the group of the Maintenance pane (the id of `maintenance.pane`): the key of the ladder
       * of the report page. The viewer and the map put the page next to its pull request.
       */
      ladder?: string
    }[]
  }[]
  /**
   * The pull requests with no plan: the Maintenance group, with its pane of the overview. Their
   * report pages are in the group of `groups` with the id `pane`.
   */
  maintenance?: { title: string; project: string; pane: string; prs: ViewerPr[] }
  /** The overview has a tech tree pane (`#tech-tree`). */
  techTree?: true
  indexes: ViewerIndex[]
}

/** The root files of the bundle: the viewer, its data and the Markdown map. */
export const ROOT_FILES = ['index.html', 'tree.json', 'index.md', 'llms.txt']

export const ASSET_OWNER = '#asset'
export const ROOT_OWNER = '#root'

export const docsOf = (data: ViewerData): ViewerDoc[] =>
  data.groups.flatMap(g => g.projects.flatMap(p => p.docs))

/**
 * The owner of each file of a bundle: an asset, a root file, the overview (`tree`), a kind index or
 * the page whose folder has the file.
 */
export function ownerOf(data: ViewerData): (as: string) => string {
  const indexes = new Map(
    data.indexes.flatMap(i => [
      [i.path, i.key],
      [posix.join(posix.dirname(i.path), 'index.md'), i.key],
    ]),
  )
  const dirs = docsOf(data)
    .map(d => [`${posix.dirname(d.path)}/`, d.key] as const)
    .sort((a, b) => b[0].length - a[0].length)
  return as => {
    if (as.startsWith('assets/')) return ASSET_OWNER
    if (ROOT_FILES.includes(as)) return ROOT_OWNER
    if (as === data.overview) return TREE_KEY
    const index = indexes.get(as)
    if (index) return index
    return dirs.find(([dir]) => as.startsWith(dir))?.[1] ?? ROOT_OWNER
  }
}
