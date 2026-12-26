// Moves the line of each finding of a round record to a new head, by its anchor. No I/O here.
import type { Anchor, RoundFinding } from './record'

export type Move =
  | { line: number; to: number; how: 'snippet' | 'symbol' }
  | { line: number; to: undefined; why: string }

/** The line of `lines` (1-based) nearest to `near` that `test` accepts. A tie gives the lower line. */
function nearest(lines: string[], near: number, test: (l: string) => boolean): number | undefined {
  let best: number | undefined
  lines.forEach((l, i) => {
    if (test(l) && (best === undefined || Math.abs(i + 1 - near) < Math.abs(best - near)))
      best = i + 1
  })
  return best
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/**
 * A line that defines `symbol`: after a keyword (`function`, `class`, `def` and others), or at the
 * start of a line before `(`, `<`, `=` or `:` (a method or a field).
 * shortcut: a regex, not a parser. Upgrade to the language server when a symbol is often not found.
 */
function defines(symbol: string): (l: string) => boolean {
  const s = escape(symbol)
  const keyword = new RegExp(
    `\\b(?:function\\*?|class|def|const|let|var|interface|type|enum|fn|func|struct|trait|module)\\s+${s}\\b`,
  )
  const member = new RegExp(
    `^\\s*(?:(?:export|public|private|protected|static|async|readonly|get|set|override)\\s+)*${s}\\s*[(<=:]`,
  )
  return l => keyword.test(l) || member.test(l)
}

/** The new line of a finding in `text` (the file at the new head, or undefined when it is not there). */
export function moveFinding(f: RoundFinding & { line: number }, text: string | undefined): Move {
  const { line, anchor } = f
  const lost = (why: string): Move => ({ line, to: undefined, why })
  if (!anchor) return lost('no anchor')
  if (text === undefined) return lost('the file is not at the new head')
  const lines = text.split('\n')
  return moveTo(lines, line, anchor) ?? lost('the anchor is not at the new head')
}

/** The line of the snippet of the anchor, else the line that defines its symbol. */
function moveTo(lines: string[], line: number, { snippet, symbol }: Anchor): Move | undefined {
  const bySnippet = snippet && nearest(lines, line, l => l.includes(snippet.trim()))
  if (bySnippet) return { line, to: bySnippet, how: 'snippet' }
  const bySymbol = symbol && nearest(lines, line, defines(symbol))
  return bySymbol ? { line, to: bySymbol, how: 'symbol' } : undefined
}
