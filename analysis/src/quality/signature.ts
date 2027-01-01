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
    ? new RegExp(`(?<![\\w$])${name.replace(/[\\$]/g, '\\$&')}(?![\\w$])`).exec(line)
    : null
  const from = named ? named.index + name.length : 0
  const open = line.indexOf('(', from)
  return open < 0 ? undefined : line.slice(open + 1)
}

/** The index after the string that starts at `from`. A string with no end goes to the end of the text. */
function stringEnd(text: string, from: number): number {
  for (let i = from + 1; i < text.length; i++) {
    if (text[i] === '\\') i++
    else if (text[i] === text[from]) return i + 1
  }
  return text.length
}

/** What a character adds to the depth of the brackets. The `>` of an arrow closes nothing. */
function depthOf(c: string, before: string | undefined): number {
  if (OPEN.includes(c)) return 1
  const arrow = c === '>' && before === '='
  return CLOSE.includes(c) && !arrow ? -1 : 0
}

/** Splits the text of a parameter list at each comma of its top level. `undefined` with no end. */
function split(text: string): string[] | undefined {
  const parts = ['']
  let depth = 0
  for (let i = 0, end: number; i < text.length; i = end) {
    const c = text[i]!
    end = QUOTES.includes(c) ? stringEnd(text, i) : i + 1
    depth += depthOf(c, text[i - 1])
    if (depth < 0) return c === ')' ? parts : undefined
    if (c === ',' && depth === 0) parts.push('')
    else parts[parts.length - 1] += text.slice(i, end)
  }
  return undefined
}

/** The name of a parameter: `{}` and `[]` for a pattern. */
function nameOf(text: string): string | undefined {
  if (text.startsWith('{')) return '{}'
  if (text.startsWith('[')) return '[]'
  return /^[\w$]+/.exec(text)?.[0]
}

/** The parameter of one part of the list, or `undefined` for a part that is not a parameter. */
function paramOf(raw: string): Param | undefined {
  const text = raw.replace(/^\s*(?:@[\w$.]+(?:\([^)]*\))?\s*)*/, '').trim()
  if (['', '*', '/'].includes(text)) return undefined
  const stars = /^(?:\*\*?|\.\.\.|)/.exec(text)![0]
  const name = nameOf(text.slice(stars.length).trim().replace(MODIFIERS, ''))
  if (!name) return undefined
  return { name, star: stars === '**' ? 2 : stars ? 1 : 0 }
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
