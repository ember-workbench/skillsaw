// The lines of a unified diff where GitHub accepts a review comment.

/** A path of a `+++` header: with no `b/`, the tab that git adds after a path with a space, or the C quotes of git. */
function newPath(header: string): string | undefined {
  let p = header.slice(4).replace(/\t$/, '')
  if (p.startsWith('"')) p = unquote(p.slice(1, -1))
  return p === '/dev/null' ? undefined : p.replace(/^b\//, '')
}

/** The byte of each escape of git that is not an octal number, as in C. */
const ESCAPES = new Map(
  Object.entries({ a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13, '"': 34, '\\': 92 }),
)

/** Decodes a path that git quotes: `\303\251` is the UTF-8 bytes of "é". */
export function unquote(s: string): string {
  const parts = [...s.matchAll(/\\([0-7][\s\S]{0,2})|\\([\s\S]?)|[^\\]+/g)].map(m => {
    if (m[1] !== undefined) return Buffer.from([parseInt(m[1], 8)])
    if (m[2] !== undefined) return Buffer.from([ESCAPES.get(m[2]) ?? m[2].charCodeAt(0)])
    return Buffer.from(m[0])
  })
  return Buffer.concat(parts).toString('utf8')
}

interface Hunk {
  /** The next line number of the new side. */
  line: number
  oldLeft: number
  newLeft: number
}

/** Counts one line of a hunk. Returns the new-side line number when the line is on the new side. */
function hunkLine(h: Hunk, mark: string | undefined): number | undefined {
  if (mark === '\\') return undefined
  if (mark !== '+') h.oldLeft--
  if (mark === '-') return undefined
  h.newLeft--
  return h.line++
}

/** True when the hunk has more lines, by the counts of its header. */
const isOpen = (h: Hunk) => h.oldLeft > 0 || h.newLeft > 0

/** The hunk that a header starts, or undefined. */
function hunkHeader(text: string): Hunk | undefined {
  const m = /^@@ -\d+(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(text)
  return m
    ? { oldLeft: Number(m[1] ?? 1), line: Number(m[2]), newLeft: Number(m[3] ?? 1) }
    : undefined
}

/** The line set of a file of the diff, new or from an earlier header. A deleted file has none. */
function fileLines(out: Map<string, Set<number>>, file: string | undefined) {
  if (!file) return undefined
  if (!out.has(file)) out.set(file, new Set())
  return out.get(file)
}

/**
 * For each file of the diff, the line numbers of the new side that are in a hunk: the added lines
 * and the context lines. A renamed file has its new path. A deleted file, or a rename or a binary
 * file with no hunk, has no entry.
 */
export function diffLines(diff: string): Map<string, Set<number>> {
  const out = new Map<string, Set<number>>()
  let lines: Set<number> | undefined
  let hunk: Hunk | undefined
  for (const text of diff.split('\n')) {
    // The counts of the hunk header end the hunk, so an added line "++x" is not a "+++" header.
    if (hunk && isOpen(hunk)) {
      const n = hunkLine(hunk, text[0])
      if (n !== undefined) lines?.add(n)
    } else if (text.startsWith('+++ ')) {
      lines = fileLines(out, newPath(text))
    } else {
      hunk = hunkHeader(text) ?? hunk
    }
  }
  return new Map([...out].filter(([, found]) => found.size))
}
