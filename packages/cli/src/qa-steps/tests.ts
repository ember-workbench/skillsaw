// The tests of the checks of a Q/A steps page. A check names its test with
// `data-test="<path>#<test name>"` (or `data-test="manual"`). A test that is not in the repo yet
// keeps its suggested code in `<script type="text/x-suggested-test">` in the card. The build puts
// a status pill in the h3, the GIF of the run and a fold with the test into each card, and the
// summary into `section#tests`, each between `sk-test` markers, so a second build gives the same page.
import {
  attrOf,
  element,
  GENERATED,
  hasTestBlock,
  isPlaceholder,
  onlyUsage,
  openTag,
  SUGGESTED,
  SUMMARY,
  wrap,
} from '../tests/markup'
import { parseRef } from '../tests/ref'
import {
  readRun,
  renderFold,
  renderPill,
  renderShot,
  renderSummary,
  resolveTest,
  type TestCache,
  type TestView,
} from '../tests/render'
import type { RunItem } from '../tests/run'

const CARD = element('article', '\\bclass="check\\b')

interface Card {
  html: string
  id: string
  ref: string | undefined
  suggested: string | undefined
}

function cardsOf(text: string): Card[] {
  return [...text.matchAll(CARD)].map(m => {
    const open = openTag(m[0])
    return {
      html: m[0],
      id: attrOf(open, 'id') ?? '',
      ref: attrOf(open, 'data-test'),
      suggested: SUGGESTED.exec(m[0])?.[1],
    }
  })
}

/** True when the page uses tests: a check has data-test, or the page has a Tests section. */
const usesTests = (text: string, cards: Card[]) =>
  cards.some(c => c.ref !== undefined) || /<section id="tests">/.test(text)

/** The tests that `--run` runs: each check with a ref. */
export function qaRunItems(text: string): RunItem[] {
  return cardsOf(text).flatMap(c => (c.ref === undefined ? [] : [{ id: c.id, ref: c.ref }]))
}

/** One card with no generated part. */
const cleanCard = (html: string) =>
  html.replace(GENERATED, '').replace(/(<article\b[^>]*\bclass="check)( has-shot)?/, '$1')

/** One card with its generated parts made again from `v`. */
function buildCard(card: Card, v: TestView): string {
  let html = cleanCard(card.html)
  if (v.gif) html = html.replace(/(<article\b[^>]*\bclass="check)/, '$1 has-shot')
  html = html.replace('</h3>', () => `${wrap(renderPill(v))}</h3>`)
  const body = wrap(renderShot(v) + renderFold(v))
  const at = html.indexOf('<div class="result"')
  return at < 0
    ? html.replace(/<\/article>$/, () => `${body}</article>`)
    : html.slice(0, at) + body + html.slice(at)
}

/** The view of the test of a card, or undefined for no test or a bad ref (`check` reports it). */
function viewOf(
  root: string,
  c: Card,
  run: ReturnType<typeof readRun>,
  cache: TestCache,
): TestView | undefined {
  if (c.ref === undefined || isPlaceholder(c.ref)) return undefined
  try {
    return resolveTest(root, c.id, c.ref, c.suggested, run, cache)
  } catch (e) {
    onlyUsage(e)
    return undefined
  }
}

/**
 * The page with the tests of its checks and its Tests section made again. A card with no test now
 * loses its old test block. A page with no data-test and no Tests section does not change.
 */
export function applyQaTests(text: string, root: string, dir: string): string {
  const cards = cardsOf(text)
  if (!usesTests(text, cards) && !hasTestBlock(text)) return text
  const run = readRun(dir)
  const cache: TestCache = {}
  const views: TestView[] = []
  let out = text
  for (const card of cards) {
    const v = viewOf(root, card, run, cache)
    if (v) views.push(v)
    out = out.replace(card.html, () => (v ? buildCard(card, v) : cleanCard(card.html)))
  }
  const summary = renderSummary(views, run, 'checks', cards.length, root)
  if (SUMMARY.test(out)) return out.replace(SUMMARY, () => summary)
  return out.replace(/(<section id="tests">\s*<h2>[^<]*<\/h2>)/, (_, h) => `${h}\n${summary}`)
}

/** The problems of the tests of the checks: a bad ref, or a test that is not found. */
export function qaTestErrors(text: string, root: string): string[] {
  const errors: string[] = []
  const cache: TestCache = {}
  for (const c of cardsOf(text)) {
    if (c.ref === undefined || isPlaceholder(c.ref)) continue
    let v: TestView
    try {
      v = resolveTest(root, c.id, c.ref, c.suggested, undefined, cache)
    } catch (e) {
      onlyUsage(e)
      errors.push(`${c.id}: ${(e as Error).message}`)
      continue
    }
    if (v.status === 'missing') {
      const ref = parseRef(c.ref) as { path: string; name: string }
      errors.push(
        `${c.id}: ${ref.path} has no test "${ref.name}"; write the test, or put a suggested test in <script type="text/x-suggested-test">`,
      )
    }
  }
  return errors
}

/** The warnings: each check with no test, when the page uses tests. */
export function qaTestWarnings(text: string): string[] {
  const cards = cardsOf(text)
  if (!usesTests(text, cards)) return []
  return cards
    .filter(c => c.ref === undefined)
    .map(c => `${c.id} has no test: add data-test="<path>#<test name>", or data-test="manual"`)
}
