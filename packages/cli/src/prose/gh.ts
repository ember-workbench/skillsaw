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
const API_FIELDS = new Set(['-f', '--raw-field', '-F', '--field'])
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

/** The quoted part of a word that starts at `i`, and the index after it. */
function quoted(text: string, i: number): [string, number] {
  const q = text[i]!
  let out = ''
  let j = i + 1
  for (; j < text.length && text[j] !== q; j++) {
    if (q === '"' && text[j] === '\\' && '"\\$`'.includes(text[j + 1] ?? '')) j++
    out += text[j]
  }
  return [out, j + 1]
}

/** Splits a command into words. `&&`, `||`, `|`, `;` and a new line become END. */
function words(text: string): string[] {
  const out: string[] = []
  let cur: string | null = null
  const push = () => {
    if (cur !== null) out.push(cur)
    cur = null
  }
  for (let i = 0; i < text.length;) {
    const c = text[i]!
    if (c === '\\' && text[i + 1] === '\n') i += 2
    else if (/[ \t]/.test(c)) (push(), i++)
    else if (/[;&|\n]/.test(c)) (push(), out.push(END), (i += text[i + 1] === c ? 2 : 1))
    else if (c === '"' || c === "'") {
      const [part, next] = quoted(text, i)
      cur = (cur ?? '') + part
      i = next
    } else {
      if (c === '\\') i++
      cur = (cur ?? '') + (text[i] ?? '')
      i++
    }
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

/** The text of the flags of one gh command, from the word after its action to the end of the command. */
function flagTexts(tokens: string[], from: number, read: Reader): string[] {
  const out: string[] = []
  const review = tokens[from - 1] === 'review'
  for (let i = from; i < tokens.length && tokens[i] !== END; i++) {
    const [flag, inline] = tokens[i]!.startsWith('--') ? tokens[i]!.split(/=(.*)/s) : [tokens[i]!]
    if (!TEXT_FLAGS.has(flag!) && !FILE_FLAGS.has(flag!)) continue
    if (review && REVIEW_KINDS.has(flag!)) continue
    const value = inline ?? tokens[++i]
    if (value === undefined || value === END) break
    const text = FILE_FLAGS.has(flag!) ? read(value) : value
    if (text) out.push(text)
  }
  return out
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
function fieldText(flag: string, field: string | undefined, read: Reader): string | undefined {
  const eq = field?.indexOf('=') ?? -1
  if (!field || eq < 1 || !API_TEXT_KEY.test(field.slice(0, eq))) return undefined
  const value = field.slice(eq + 1)
  return API_TYPED.has(flag) && value.startsWith('@') ? read(value.slice(1)) : value
}

/** The text that one `gh api` call writes to a pull request or an issue. A GET call writes none. */
function apiTexts(tokens: string[], from: number, read: Reader): string[] {
  let endpoint: string | undefined
  let method: string | undefined
  const out: string[] = []
  for (let i = from; i < tokens.length && tokens[i] !== END; i++) {
    const token = tokens[i]!
    const [flag, inline] = token.startsWith('--') ? token.split(/=(.*)/s) : [token]
    const value = () => {
      if (inline !== undefined) return inline
      if (tokens[i + 1] === undefined || tokens[i + 1] === END) return undefined
      return tokens[++i]
    }
    if (flag === '-X' || flag === '--method') method = value()?.toUpperCase()
    else if (flag === '--input') {
      const json = read(value() ?? '')
      if (json) out.push(...jsonTexts(json))
    } else if (API_FIELDS.has(flag!)) {
      const text = fieldText(flag!, value(), read)
      if (text) out.push(text)
    } else if (API_VALUE_FLAGS.has(flag!)) value()
    else if (!token.startsWith('-')) endpoint ??= token
  }
  return endpoint && API_ENDPOINT.test(endpoint) && method !== 'GET' ? out : []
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
