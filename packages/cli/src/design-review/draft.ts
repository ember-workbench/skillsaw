// Drafts the steps of a design review from the open choices of a PRD and of a one-pager.
// The agent then edits review.json, and the owner approves the step list.
import { readFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { parse, type Node } from '../core/html'
import { inside } from '../prd/diagrams'
import type { Evidence, Step, Variant } from './core'

const KEYS = ['A', 'B', 'C', 'D']
const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')
const rel = (from: string, to: string) => relative(from, to).split(sep).join('/')

/** The text of a node without the text of its child elements with one of the `labels` classes. */
const textWithout = (node: Node, labels: string[]) =>
  flat(
    node.children
      .map(c => (typeof c === 'string' ? c : labels.some(l => c.classes().has(l)) ? '' : c.text()))
      .join(' '),
  )

/** The text of the `h3` of a card without its id label. */
function heading(card: Node): string {
  const h3 = card.findAll('h3')[0]
  return h3 ? textWithout(h3, ['decision-id']) : ''
}

/** The text of a cell without its links: the link of the verdict cell points into the PRD. */
const cellText = (td: Node) =>
  flat(td.children.map(c => (typeof c === 'string' ? c : c.tag === 'a' ? '' : c.text())).join(' '))

function optionVariants(id: string, rows: Node[]): Variant[] {
  if (rows.length < 2 || rows.length > 4) {
    throw new UsageError(
      `${id} has ${rows.length} options; a review step shows 2 to 4. Edit review.json by hand for this card.`,
    )
  }
  return rows.map((tr, i) => {
    // The verdict cell says which option the PRD chose: it stays out (the anchor risk).
    const [name = '', cost = ''] = tr.findAll('td').map(cellText)
    const text = `${name}\n\nCost: ${cost}`
    return { key: KEYS[i]!, label: name, stage: { kind: 'text' as const, text } }
  })
}

/**
 * One compare step for each decision card, with the options as A to D. The reason has no pick of
 * the PRD: a reviewer who sees the pick first agrees with it (the anchor risk).
 */
export function prdSteps(root: string, prdDir: string, ids: string[], reviewDir: string): Step[] {
  const file = resolve(root, prdDir, 'index.html')
  const doc = parse(readFileSync(file, 'utf8'))
  const href = rel(reviewDir, file)
  return ids.map(id => {
    const card = doc.findAll('article', 'decision').find(c => c.attrs.id === id)
    if (!card) throw new UsageError(`the PRD ${prdDir} has no decision card ${id}`)
    const rows = card
      .findAll('table', 'options')
      .flatMap(t => t.findAll('tr'))
      .filter(tr => tr.findAll('td').length)
    const variants = optionVariants(id, rows)
    const why = card.elements().find(n => n.tag === 'p' && !n.attrs.class)
    const reqs = (card.attrs['data-reqs'] ?? '').split(/\s+/).filter(Boolean)
    const evidence: Evidence[] = [
      { ref: id, href: `${href}#${id}` },
      ...reqs.map(r => ({ ref: r, href: `${href}#${r}` })),
    ]
    return {
      id: id.toLowerCase(),
      section: 'Decisions',
      type: 'compare',
      title: heading(card) || id,
      prompt: 'Which option do you choose?',
      reason: flat(why ? why.text() : ''),
      evidence,
      variants,
      source: { prd: id },
    }
  })
}

/** The link from the review folder to a mock-up of the one-pager, with its `#state`. */
function frameSrc(root: string, reviewDir: string, opDir: string, src: string): string {
  const [path = '', hash] = src.split('#')
  const file = join(opDir, path)
  if (!inside(file, root)) throw new UsageError(`the mock-up ${src} is outside the repo`)
  return rel(reviewDir, file) + (hash ? `#${hash}` : '')
}

/** One compare step for each screen of the one-pager with two mock-ups or more (one `.tab-panel`). */
export function onePagerSteps(root: string, opDir: string, reviewDir: string): Step[] {
  const dir = resolve(root, opDir)
  const file = join(dir, 'index.html')
  const doc = parse(readFileSync(file, 'utf8'))
  const tabs = doc.findAll('button').filter(b => b.attrs['data-tab'])
  return doc
    .findAll('div', 'tab-panel')
    .filter(p => p.findAll('iframe').length >= 2)
    .map(panel => {
      const name = panel.attrs['data-tab'] ?? ''
      const frames = panel.findAll('iframe')
      if (frames.length > 4)
        throw new UsageError(
          `the screen ${name} has ${frames.length} mock-ups; a review step shows 4 or fewer`,
        )
      const button = tabs.find(b => b.attrs['data-tab'] === name)
      const say = flat(panel.findAll(undefined, 'viewer-say')[0]?.text() ?? '')
      return {
        id: `screen-${name}`,
        section: 'Screens',
        type: 'compare' as const,
        title: (button && textWithout(button, ['id', 'pr'])) || name,
        prompt: 'Which design do you choose for this screen?',
        reason: say || 'TODO: say why the screen has more than one design.',
        evidence: [{ ref: `One-pager: ${name}`, href: `${rel(reviewDir, file)}#examples` }],
        variants: frames.map((f, i) => ({
          key: KEYS[i]!,
          label: frameLabel(f) || KEYS[i]!,
          stage: {
            kind: 'mockup' as const,
            src: frameSrc(root, reviewDir, dir, f.attrs.src ?? ''),
          },
        })),
        source: { onePager: name },
      }
    })
}

/** The title of a mock-up with no key such as "A: ", or its source. */
const frameLabel = (f: Node): string =>
  (f.attrs.title ?? '').replace(/^[A-D]:\s*/, '') || f.attrs.src || ''
