// What each document of the knowledge base holds, from its own markup: a short line of counts that
// tells one document from the others of its project, where the lead of each page often repeats.
import type { Node } from '../core/html'

const count = (n: number, one: string, many = `${one}s`) =>
  n ? `${n} ${n === 1 ? one : many}` : ''

const ids = (doc: Node, prefix: string) =>
  doc.findAll().filter(n => new RegExp(`^${prefix}-\\d+$`).test(n.attrs.id ?? '')).length

const join = (parts: string[]) => parts.filter(Boolean).join(' · ')

function onePager(doc: Node): string {
  return join([
    count(doc.byId('change')?.findAll(undefined, 'card').length ?? 0, 'change'),
    count(doc.byId('release')?.findAll('h3').length ?? 0, 'release step'),
    count(doc.byId('risks')?.findAll('tbody')[0]?.findAll('tr').length ?? 0, 'risk'),
  ])
}

function prd(doc: Node): string {
  return join([
    count(ids(doc, 'FR'), 'FR'),
    count(ids(doc, 'NFR'), 'NFR'),
    count(ids(doc, 'WI'), 'work item'),
    count(ids(doc, 'FW'), 'future-work item'),
  ])
}

function adr(doc: Node): string {
  const options = doc.byId('options')?.findAll('article', 'option') ?? []
  const pick = doc.byId('decision')?.findAll('p', 'chosen')[0]?.attrs['data-option']
  const chosen = options.find(o => o.attrs.id === pick)?.findAll('h3')[0]
  const name = chosen
    ?.text()
    .replace(/^\s*OPT-\d+\s*/, '')
    .trim()
  return join([count(options.length, 'option'), name ? `chose ${name}` : ''])
}

function walkthrough(doc: Node): string {
  const steps = new Set(doc.findAll('article', 'wt-step').map(a => a.attrs['data-step']))
  const tabs = new Set(doc.findAll().map(n => n.attrs['data-tab']))
  const parts = [tabs.has('test') && 'QA script', tabs.has('help') && 'help guide'].filter(Boolean)
  return join([count(steps.size, 'step'), parts.join(' and ')])
}

/** A note has no fixed parts: its facts are the count of its sections, with no changelog. */
function note(doc: Node): string {
  return count(
    doc.findAll('section').filter(s => s.attrs.id && s.attrs.id !== 'changelog').length,
    'section',
  )
}

const BY_KIND: Record<string, (doc: Node) => string> = {
  'one-pager': onePager,
  prd,
  adr,
  walkthrough,
  note,
}

/** A line such as "12 FRs · 5 NFRs · 1 work item", or '' for a kind or a page with no facts. */
export function factsOf(kind: string, doc: Node): string {
  return BY_KIND[kind]?.(doc) ?? ''
}
