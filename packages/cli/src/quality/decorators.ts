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
const count = (line: string, chars: RegExp) => line.match(chars)?.length ?? 0

/** The names in one line that starts a decorator: `@app.get("/")` gives `app.get`. */
function namesIn(line: string, language: string): string[] {
  if (language === 'rust') return [/#\[\s*([\w:]+)/.exec(line)?.[1] ?? '']
  // One attribute list of C# can have more than one attribute: `[Authorize, HttpGet("{id}")]`.
  const text = line.replace(/"(?:\\.|[^"\\])*"/g, '').replace(/\([^()]*\)/g, '')
  if (language === 'csharp')
    return [...text.matchAll(/(?:\[|,)\s*([\w.]+)/g)].map(m => m[1]!.replace(/Attribute$/, ''))
  return [...text.matchAll(/@([\w$.]+)/g)].map(m => m[1]!)
}

/**
 * The names of the decorators directly above the function at `line` (1 is the first line), and
 * before its name on that line. A decorator can have its arguments on more than one line.
 */
export function decoratorsOf(lines: string[], line: number, language: string): string[] {
  const own = lines[line - 1] ?? ''
  const out = isDecorator(own, language) ? namesIn(own.split(/\b(?:fun|fn)\b/)[0]!, language) : []
  let open = 0
  for (let at = line - 2; at >= Math.max(0, line - 1 - MAX_LINES); at--) {
    const text = lines[at] ?? ''
    // The end of the function above.
    if (open === 0 && /^\s*\}[^)]*$/.test(text)) break
    // From the bottom to the top, a close bracket comes before its open bracket.
    open += count(text, /[)\]}]/g) - count(text, /[([{]/g)
    if (open > 0) continue
    if (isDecorator(text, language)) out.push(...namesIn(text, language))
    else if (!isNote(text)) break
    open = 0
  }
  return out
}
