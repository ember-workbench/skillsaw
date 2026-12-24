// The Markdown map of the bundle, for an agent: `index.md` and `llms.txt` (the llms.txt form).
// Each page has one line: its title, its kind, its status, the date of its last change, the path of
// its Markdown and its link.
import type { ViewerData, ViewerDoc, ViewerIndex, ViewerPr } from './data'

type ViewerGroup = ViewerData['groups'][number]
type Project = ViewerGroup['projects'][number]

/** Markdown link text: a bracket in a title must not end the link. */
const label = (text: string) => text.replace(/([[\]\\])/g, '\\$1')

/**
 * One line for each pull request of a polish ladder, with the link of its last report: a claude.ai
 * link, or the full link of a report page in the bundle (`report=repo`).
 */
const prLines = (prs: ViewerPr[] | undefined, indent: string, link: (pageLink: string) => string) =>
  (prs ?? []).map(pr => {
    const href = pr.href.startsWith('#') ? link(pr.href.slice(1)) : pr.href
    return `${indent}- Pull request ${pr.title}: ${pr.state} · last polish report ${href}`
  })

/** Gives the full link of a page link, such as `adr-0003-slug`. */
type Link = (pageLink: string) => string

/** One line for each page, with its Markdown when it has one. */
const docLines = (docs: ViewerDoc[], indent: string, link: Link): string[] =>
  docs.map(d => {
    const facts = [d.label, d.status, d.date && `changed ${d.date}`, link(d.link)]
      .filter(Boolean)
      .join(' · ')
    const name = label(d.title)
    const item = d.md ? `[${name}](${d.md})` : `${name} (no Markdown: a browser draws its text)`
    return `${indent}${'  '.repeat(d.depth)}- ${item}: ${facts}`
  })

/** A section of the map: a heading, then its lines. */
const section = (title: string, lines: string[]): string[] => ['', `## ${title}`, '', ...lines]

const groupSection = (g: ViewerGroup, link: Link): string[] =>
  section(
    g.title || 'Not placed',
    g.projects.flatMap(p => [...docLines(p.docs, '', link), ...prLines(p.prs, '  ', link)]),
  )

/**
 * The Maintenance section: each pull request with no plan, with its report pages under it, then the
 * report pages with no pull request.
 */
function maintenanceSection(data: ViewerData, projects: Project[], link: Link): string[] {
  const { prs = [], title = '' } = data.maintenance ?? {}
  if (!prs.length && !projects.length) return []
  const docs = (own: (p: Project) => boolean) => projects.filter(own).flatMap(p => p.docs)
  return section(title, [
    ...prs.flatMap(pr => [
      ...prLines([pr], '', link),
      ...docLines(
        docs(p => p.ladder === pr.key),
        '  ',
        link,
      ),
    ]),
    ...docLines(
      docs(p => !prs.some(pr => pr.key === p.ladder)),
      '',
      link,
    ),
  ])
}

function indexSection({ indexes }: ViewerData, link: Link): string[] {
  if (!indexes.length) return []
  const name = (i: ViewerIndex) => (i.md ? `[${label(i.title)}](${i.md})` : label(i.title))
  return section(
    'Indexes',
    indexes.map(i => `- ${name(i)}: ${link(i.link)}`),
  )
}

const count = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The map. `link` gives the full link of a page link (`adr-0003-slug`): the team link, the public
 * link or the address in the bundle.
 */
export function mapText(data: ViewerData, link: (pageLink: string) => string): string {
  const groups = data.groups.filter(g => g.projects.length)
  const pages = groups.flatMap(g => g.projects.flatMap(p => p.docs)).length
  // The report pages of the Maintenance group go next to their pull request, in its section.
  const isPane = (g: ViewerGroup) => g.id === data.maintenance?.pane
  return (
    [
      `# ${data.title}`,
      '',
      `> ${count(pages, 'page')} in ${count(groups.length, 'group')}. Each link opens the Markdown of a page. A PRD also has items/<id>.md, the context of one work item. To open a page in the viewer, use its link. Add --<id> to the link to open a section or a card.`,
      ...groups.filter(g => !isPane(g)).flatMap(g => groupSection(g, link)),
      ...maintenanceSection(data, groups.find(isPane)?.projects ?? [], link),
      ...indexSection(data, link),
    ].join('\n') + '\n'
  )
}
