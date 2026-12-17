// Reads the decorators of a function from its source text: a decorator of TypeScript or Python, an
// annotation of Java or Kotlin, and an attribute of C# or Rust.

/** The most lines above a function that this reader looks at. */
const MAX_LINES = 60

/** True for a line that starts a decorator in the language. */
export function isDecorator(line: string, language: string): boolean {
  if (language === 'rust') return /^\s*#\[/.test(line)
  if (language === 'csharp') return /^\s*\[\s*\w/.test(line)
  return /^\s*@[\w$.]/.test(line)
}

const isNote = (line: string) => /^\s*(?:\/\/|\/\*|\*|#(?!\[))/.test(line)
const BLOCK_END = /^\s*\}[^)]*$/
const OPEN = '([{'
const CLOSE = ')]}'
const count = (line: string, chars: string) => [...line].filter(c => chars.includes(c)).length

/** The names in one line that starts a decorator: `@app.get("/")` gives `app.get`. */
function namesIn(line: string, language: string): string[] {
  if (language === 'rust') return [/#\[\s*([\w:]+)/.exec(line)?.[1] ?? '']
  // One attribute list of C# can have more than one attribute: `[Authorize, HttpGet("{id}")]`.
  const text = line.replace(/"(?:\\.|[^"\\])*"/g, '').replace(/\([^()]*\)/g, '')
  if (language === 'csharp')
    return [...text.matchAll(/(?:\[|,)\s*([\w.]+)/g)].map(m => m[1]!.replace(/Attribute$/, ''))
  return [...text.matchAll(/@([\w$.]+)/g)].map(m => m[1]!)
}

/** The lines directly above a function that start a decorator, the nearest first. */
function decoratorLines(above: string[], language: string): string[] {
  const out: string[] = []
  let open = 0
  for (const line of above) {
    const endsBlock = open === 0 && BLOCK_END.test(line) // the end of the function above
    // From the bottom to the top, a close bracket comes before its open bracket.
    open = Math.max(0, open + count(line, CLOSE) - count(line, OPEN))
    const starts = isDecorator(line, language)
    if (endsBlock || (open === 0 && !starts && !isNote(line))) return out
    if (open === 0 && starts) out.push(line)
  }
  return out
}

/**
 * The names of the decorators directly above the function at `line` (1 is the first line), and
 * before its name on that line. A decorator can have its arguments on more than one line.
 */
export function decoratorsOf(lines: string[], line: number, language: string): string[] {
  const own = (lines[line - 1] ?? '').split(/\b(?:fun|fn)\b/)[0]!
  const above = lines.slice(Math.max(0, line - 1 - MAX_LINES), line - 1).reverse()
  return [...(isDecorator(own, language) ? [own] : []), ...decoratorLines(above, language)].flatMap(
    text => namesIn(text, language),
  )
}
