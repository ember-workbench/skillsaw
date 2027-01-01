// The tree of a page is read one time for the text of the page and of each of its work items.
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Css from '../../src/markdown/css'

const styled = vi.hoisted(() => ({ calls: 0 }))
vi.mock('../../src/markdown/css', async original => {
  const css = await original<typeof Css>()
  return {
    ...css,
    styledTree: (...args: Parameters<typeof css.styledTree>) => {
      styled.calls++
      return css.styledTree(...args)
    },
  }
})
const { itemMarkdown, pageMarkdown } = await import('../../src/markdown/page')

const PRDS = resolve(import.meta.dirname, '../../../../docs/prd')
const pages = readdirSync(PRDS)
  .map(d => join(PRDS, d, 'index.html'))
  .filter(f => existsSync(f))
  .map(f => readFileSync(f, 'utf8'))
const itemsOf = (html: string) => [
  ...new Set([...html.matchAll(/<article[^>]*\bid="(WI-\d+)"/g)].map(m => m[1]!)),
]

let n = 0
/** The same page with a new comment at its end, so no earlier tree is of this text. */
const fresh = (html: string) => `${html}<!-- ${++n} -->`

beforeEach(() => void (styled.calls = 0))

describe('the tree of a page', () => {
  it('is read one time for the page and all its items', () => {
    const html = fresh(pages[0]!)
    const items = itemsOf(html)
    expect(items.length).toBeGreaterThan(1)
    pageMarkdown(html)
    for (const id of items) itemMarkdown(html, id)
    expect(styled.calls).toBe(1)
  })

  it('is read again for a page with a different text', () => {
    pageMarkdown(fresh(pages[0]!))
    pageMarkdown(fresh(pages[0]!))
    expect(styled.calls).toBe(2)
  })

  it('gives the same text as a tree that nothing read before', () => {
    for (const html of pages) {
      const alone = itemsOf(html).map(id => itemMarkdown(fresh(html), id))
      const shared = fresh(html)
      const page = pageMarkdown(shared)
      expect(itemsOf(html).map(id => itemMarkdown(shared, id))).toEqual(alone)
      expect(pageMarkdown(shared)).toBe(page)
    }
  })
})
