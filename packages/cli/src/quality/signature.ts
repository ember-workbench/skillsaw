// Reads the parameter list of a function from its source text. lizard gives only the count of
// the parameters. The names are necessary to find a receiver (`self`), a star parameter and the
// signature that a framework sets.

/** One parameter. `star` is 1 for `*name` and `...name`, and 2 for `**name`. */
export interface Param {
  name: string
  star: 0 | 1 | 2
}

const OPEN = '([{<'
const CLOSE = ')]}>'
const QUOTES = '\'"`'
/** The most lines that a parameter list can have. A longer list is not read. */
const MAX_LINES = 60
const MODIFIERS = /^(?:(?:public|private|protected|readonly|override|final|val|var|mut)\s+)+/

/** The text after the first `(` that follows the name of the function, or after the first `(`. */
function listStart(line: string, name: string): string | undefined {
  const named = /^[\w$]+$/.test(name)
    ? new RegExp(`(?<![\\w$])${name.replace(/\$/g, '\\$')}(?![\\w$])`).exec(line)
    : null
  const from = named ? named.index + name.length : 0
  const open = line.indexOf('(', from)
  return open < 0 ? undefined : line.slice(open + 1)
}

/** Splits the text of a parameter list at each comma of its top level. `undefined` with no end. */
function split(text: string): string[] | undefined {
  const parts: string[] = []
  let depth = 0
  let quote = ''
  let part = ''
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!
    if (quote) {
      if (c === '\\') part += c + (text[++i] ?? '')
      else {
        if (c === quote) quote = ''
        part += c
      }
      continue
    }
    if (QUOTES.includes(c)) quote = c
    else if (OPEN.includes(c)) depth++
    else if (c === '>' && text[i - 1] === '=') {
      // An arrow, not the end of a type argument list.
    } else if (CLOSE.includes(c)) {
      if (depth === 0) return c === ')' ? [...parts, part] : undefined
      depth--
    } else if (c === ',' && depth === 0) {
      parts.push(part)
      part = ''
      continue
    }
    part += c
  }
  return undefined
}

/** The parameter of one part of the list, or `undefined` for a part that is not a parameter. */
function paramOf(raw: string): Param | undefined {
  let text = raw.replace(/^\s*(?:@[\w$.]+(?:\([^)]*\))?\s*)*/, '').trim()
  if (!text || text === '*' || text === '/') return undefined
  const stars = /^(\*\*|\*|\.\.\.)/.exec(text)?.[1]
  if (stars) text = text.slice(stars.length).trim()
  text = text.replace(MODIFIERS, '')
  const star = stars === '**' ? 2 : stars ? 1 : 0
  if (text.startsWith('{')) return { name: '{}', star }
  if (text.startsWith('[')) return { name: '[]', star }
  const name = /^[\w$]+/.exec(text)?.[0]
  return name ? { name, star } : undefined
}

/**
 * The parameters of the function that starts at `fn.line` (1 is the first line). `undefined`
 * when the text has no parameter list that this reader can read.
 */
export function paramsOf(lines: string[], fn: { name: string; line: number }): Param[] | undefined {
  const first = lines[fn.line - 1]
  if (first === undefined) return undefined
  const start = listStart(first, fn.name)
  if (start === undefined) return undefined
  const text = [start, ...lines.slice(fn.line, fn.line - 1 + MAX_LINES)].join('\n')
  return split(text)?.flatMap(part => paramOf(part) ?? [])
}
