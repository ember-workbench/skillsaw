// Reads the text that a `gh pr`, `gh issue` or `gh api` command writes to GitHub: the title, the
// body, the body file and the fields of a review. This is a small shell reader for the hook. It
// knows quotes, escapes and heredocs.
import { existsSync, readFileSync } from 'node:fs'
import { resolve } from 'node:path'

const WRITES: Record<string, string[]> = {
  pr: ['create', 'comment', 'edit', 'review', 'close'],
  issue: ['create', 'comment', 'edit', 'close'],
}
const TEXT_FLAGS = new Set(['--title', '-t', '--body', '-b', '--comment', '-c'])
const FILE_FLAGS = new Set(['--body-file', '-F'])
// `gh pr review --comment` is the kind of the review: the flag has no value. The text is in --body.
const REVIEW_KINDS = new Set(['--comment', '-c'])
// A token that ends one command: the next command can use the same flags.
const END = ';'
const HOLE = '\u0000'

// gh api: the flags that take a value, the field flags, and the endpoints of pull requests and issues.
const API_VALUE_FLAGS = new Set([
  '-H',
  '--header',
  '-q',
  '--jq',
  '-t',
  '--template',
  '--hostname',
  '--cache',
  '-p',
  '--preview',
])
const API_METHOD = new Set(['-X', '--method'])
const API_TEXT_FLAGS = new Set(['--input', '-f', '--raw-field', '-F', '--field'])
const API_TYPED = new Set(['-F', '--field'])
const API_ENDPOINT = /^\/?repos\/[^/]+\/[^/]+\/(?:pulls|issues)(?:\/|$)/
/** A field key that holds text: `body`, `title`, or the last part of `comments[][body]`. */
const API_TEXT_KEY = /(?:^|\[)(?:body|title)\]?$/
const JSON_TEXT_KEYS = new Set(['body', 'title'])

type Reader = (file: string) => string | undefined

/** `$(cat <<'EOF' … EOF)`: a body in a command substitution. */
const SUBSTITUTION =
  /\$\(\s*cat\s+<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1[ \t]*\n([\s\S]*?)\n[ \t]*\2[ \t]*\n?\s*\)/g
/** `<<'EOF' … EOF`: a body on the standard input. */
const HEREDOC = /<<-?\s*(['"]?)([A-Za-z_][\w-]*)\1[^\n]*\n([\s\S]*?)\n[ \t]*\2[ \t]*(?=\n|$)/g

interface Parsed {
  tokens: string[]
  stdin?: string
}

/** Replaces each heredoc with a hole, and keeps its body. */
function heredocs(command: string): { text: string; bodies: string[]; stdin?: string } {
  const bodies: string[] = []
  const hole = (body: string) => `${HOLE}${bodies.push(body) - 1}${HOLE}`
  let text = command.replace(SUBSTITUTION, (_all, _q, _tag, body: string) => hole(body))
  let stdin: string | undefined
  text = text.replace(HEREDOC, (_all, _q, _tag, body: string) => {
    stdin = body
    return ''
  })
  return { text, bodies, stdin }
}

/** What the reader finds at one place of a command, and the place of the next step. */
interface Step {
  next: number
  /** Text of the current word. */
  part?: string
  /** The current word ends here. A separator of two commands gives END. */
  after?: string[]
}

/** The quoted part of a word that starts at `i`, and the index after it. */
function quoted(text: string, i: number): Step {
  const q = text[i]!
  // In double quotes, a backslash before one of these characters goes away.
  const escapes = (j: number) =>
    q === '"' && text[j] === '\\' && '"\\$`'.includes(text[j + 1] ?? '')
  let part = ''
  let j = i + 1
  for (; j < text.length && text[j] !== q; j++) {
    if (escapes(j)) j++
    part += text[j]
  }
  return { part, next: j + 1 }
}

/** A backslash: a line that goes on, or the next character as it is. */
const escaped = (text: string, i: number): Step =>
  text[i + 1] === '\n' ? { next: i + 2 } : { part: text[i + 1] ?? '', next: i + 2 }

function step(text: string, i: number): Step {
  const c = text[i]!
  if (c === '\\') return escaped(text, i)
  if (/[ \t]/.test(c)) return { after: [], next: i + 1 }
  if (/[;&|\n]/.test(c)) return { after: [END], next: text[i + 1] === c ? i + 2 : i + 1 }
  if (/["']/.test(c)) return quoted(text, i)
  return { part: c, next: i + 1 }
}

/** Splits a command into words. `&&`, `||`, `|`, `;` and a new line become END. */
function words(text: string): string[] {
  const out: string[] = []
  let cur: string | undefined
  const push = () => {
    if (cur !== undefined) out.push(cur)
    cur = undefined
  }
  for (let i = 0; i < text.length;) {
    const { part, after, next } = step(text, i)
    if (part !== undefined) cur = (cur ?? '') + part
    if (after) {
      push()
      out.push(...after)
    }
    i = next
  }
  push()
  return out
}

function parse(command: string): Parsed {
  const { text, bodies, stdin } = heredocs(command)
  const fill = (w: string) =>
    w.replace(new RegExp(`${HOLE}(\\d+)${HOLE}`, 'g'), (_m, n: string) => bodies[Number(n)]!)
  return { tokens: words(text).map(fill), stdin }
}

/** One word of a gh command, from the word after its action to the end of the command. */
interface Word {
  /** The word, as it is in the command. */
  token: string
  /** The word with no `=value`. */
  flag: string
  /** Takes the value of the flag: the text after `=`, else the next word. */
  value(): string | undefined
}

function eachWord(tokens: string[], from: number, visit: (word: Word) => void): void {
  for (let i = from; i < tokens.length && tokens[i] !== END; i++) {
    const token = tokens[i]!
    const [flag, inline] = token.startsWith('--') ? token.split(/=(.*)/s) : [token]
    const value = () => {
      if (inline !== undefined) return inline
      if (tokens[i + 1] === undefined || tokens[i + 1] === END) return undefined
      return tokens[++i]
    }
    visit({ token, flag: flag!, value })
  }
}

/** The text of the flags of one gh command. */
function flagTexts(tokens: string[], from: number, read: Reader): string[] {
  const out: (string | undefined)[] = []
  const review = tokens[from - 1] === 'review'
  eachWord(tokens, from, ({ flag, value }) => {
    if (review && REVIEW_KINDS.has(flag)) return
    const file = FILE_FLAGS.has(flag)
    if (!file && !TEXT_FLAGS.has(flag)) return
    const text = value()
    out.push(file && text ? read(text) : text)
  })
  return out.filter((text): text is string => Boolean(text))
}

/** Each `body` and `title` in a JSON text, at any depth. Text that is not JSON gives none. */
function jsonTexts(json: string): string[] {
  const walk = (value: unknown, key = ''): string[] => {
    if (typeof value === 'string') return JSON_TEXT_KEYS.has(key) ? [value] : []
    if (Array.isArray(value)) return value.flatMap(v => walk(v, key))
    if (typeof value !== 'object' || value === null) return []
    return Object.entries(value).flatMap(([k, v]) => walk(v, k))
  }
  try {
    return walk(JSON.parse(json))
  } catch {
    return []
  }
}

/** The text of one field flag of gh api (`body=…`, `-F body=@file`), or undefined. */
function fieldText(flag: string, field: string, read: Reader): string | undefined {
  const eq = field.indexOf('=')
  if (eq < 1 || !API_TEXT_KEY.test(field.slice(0, eq))) return undefined
  const value = field.slice(eq + 1)
  return API_TYPED.has(flag) && value.startsWith('@') ? read(value.slice(1)) : value
}

/** What the reader knows of one `gh api` call. */
interface ApiCall {
  endpoint?: string
  method?: string
  texts: string[]
}

/** The text of the flag `--input` or of a field flag. */
function apiText({ flag, value }: Word, read: Reader): string[] {
  if (flag === '--input') return jsonTexts(read(value() ?? '') ?? '')
  return [fieldText(flag, value() ?? '', read) ?? '']
}

function readApiWord(word: Word, call: ApiCall, read: Reader): void {
  const { token, flag, value } = word
  if (API_METHOD.has(flag)) call.method = value()?.toUpperCase()
  else if (API_TEXT_FLAGS.has(flag)) call.texts.push(...apiText(word, read))
  else if (API_VALUE_FLAGS.has(flag)) value()
  else if (!token.startsWith('-')) call.endpoint ??= token
}

/** The text that one `gh api` call writes to a pull request or an issue. A GET call writes none. */
function apiTexts(tokens: string[], from: number, read: Reader): string[] {
  const call: ApiCall = { texts: [] }
  eachWord(tokens, from, word => readApiWord(word, call, read))
  const writes = API_ENDPOINT.test(call.endpoint ?? '') && call.method !== 'GET'
  return writes ? call.texts.filter(Boolean) : []
}

/**
 * The texts that each `gh pr`, `gh issue` or `gh api` command of a shell command writes: titles,
 * bodies, comments, body files and review fields. A file is relative to `cwd`; `-` is a heredoc on
 * the standard input. A `gh api` call counts only when it writes to a pull request or an issue.
 */
export function ghTexts(command: string, cwd: string): string[] {
  const { tokens, stdin } = parse(command)
  const read: Reader = file => {
    if (!file) return undefined
    if (file === '-') return stdin
    const path = resolve(cwd, file)
    return existsSync(path) ? readFileSync(path, 'utf8') : undefined
  }
  const out: string[] = []
  tokens.forEach((t, i) => {
    if (t !== 'gh' && !t.endsWith('/gh')) return
    if (tokens[i + 1] === 'api') out.push(...apiTexts(tokens, i + 2, read))
    else if (WRITES[tokens[i + 1] ?? '']?.includes(tokens[i + 2] ?? ''))
      out.push(...flagTexts(tokens, i + 3, read))
  })
  return out
}
