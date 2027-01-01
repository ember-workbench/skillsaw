// The markup that the tests put on a page, and the reads of the authored markup that they need.
import { commentBlock } from '../core/comment-block'
import { UsageError } from '../core/command'
import { decodeEntities } from '../core/html'

/** The block that the build writes for the test of one item. */
export const GENERATED = commentBlock('sk-test')
/** The summary of the Tests section. */
export const SUMMARY = commentBlock('sk-tests')
/** The code of a suggested test, in the item. */
export const SUGGESTED = /<script type="text\/x-suggested-test">([\s\S]*?)<\/script>/

/** An attribute value in double or single quotes: a `>` in it does not end the tag. */
const ATTRS = `(?:[^>"']|"[^"]*"|'[^']*')*`

/** A regex for an element `tag` whose open tag has `attr` (a regex), to its first close tag. */
export const element = (tag: string, attr: string) =>
  new RegExp(`<${tag}\\b(?=[^>]*${attr})${ATTRS}>[\\s\\S]*?<\\/${tag}>`, 'g')

/** True when the page has a block that the build wrote for a test. */
export const hasTestBlock = (text: string) => text.includes('<!-- sk-test -->')

/** The open tag at the start of `html`. */
export const openTag = (html: string) => new RegExp(`^<\\w+\\b${ATTRS}>`).exec(html)?.[0] ?? ''

/** The value of an attribute of an open tag, in double or single quotes. */
export function attrOf(tag: string, name: string): string | undefined {
  const m = new RegExp(`\\s${name}=(?:"([^"]*)"|'([^']*)')`).exec(tag)
  return m ? decodeEntities(m[1] ?? m[2] ?? '') : undefined
}

/** The html between the markers of one item. */
export const wrap = (html: string) => (html ? `<!-- sk-test -->${html}<!-- /sk-test -->` : '')

/** The page with no block that the build writes for the tests: the checks read only what an author wrote. */
export const withoutTests = (text: string) => SUMMARY.replace(GENERATED.removeAll(text), '')

/** A ref that is still a placeholder of a template: the placeholder check reports it. */
export const isPlaceholder = (ref: string) => ref.includes('{{')

/**
 * The top-level `li` items of the inside of a list, with each nested list in its item. An item
 * ends at its own `</li>`, not at the `</li>` of a nested item.
 */
export function topLevelItems(list: string): string[] {
  const items: string[] = []
  const tag = /<(\/?)(li|ul|ol)\b[^>]*>/g
  let depth = 0
  let start = -1
  for (let m = tag.exec(list); m; m = tag.exec(list)) {
    const close = m[1] === '/'
    if (m[2] === 'li' && !close && depth === 0) start = m.index
    if (close) depth--
    else depth++
    if (m[2] === 'li' && close && depth === 0 && start >= 0) {
      items.push(list.slice(start, m.index + m[0].length))
      start = -1
    }
  }
  return items
}

/** The inside of the first list (`ul` or `ol`) whose open tag matches `open`, with its nested lists. */
export function listInner(html: string, open: RegExp): string | undefined {
  const m = open.exec(html)
  if (!m) return undefined
  const from = m.index + m[0].length
  const tag = /<(\/?)(ul|ol)\b[^>]*>/g
  tag.lastIndex = from
  let depth = 1
  for (let t = tag.exec(html); t; t = tag.exec(html)) {
    depth += t[1] === '/' ? -1 : 1
    if (depth === 0) return html.slice(from, t.index)
  }
  return html.slice(from)
}

/** Throws again each error that is not a UsageError: a bad ref is left for `check`, a bug is not. */
export function onlyUsage(e: unknown): void {
  if (!(e instanceof UsageError)) throw e
}
