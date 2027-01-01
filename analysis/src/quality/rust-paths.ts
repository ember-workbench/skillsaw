// Reads the module paths of one Rust file: the `use` trees, and the paths that start with
// `crate`, `self` or `super`. There is no I/O here.

/** A path, with the inline modules of the file that it is in. */
export interface RustPath {
  inside: string[]
  segments: string[]
}

const NOT_CODE =
  /\/\/[^\n]*|\/\*[\s\S]*?\*\/|\bb?r(#*)"[\s\S]*?"\1|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[^\n']+|[^'\\])'/g
const TOKEN =
  /(?<attrs>(?:#\[[^\]]*\]\s*)*)(?:pub(?:\([^)]*\))?\s+)?\bmod\s+(?<mod>\w+)\s*\{|\buse\s+(?<use>[^;]+);|(?<path>\b(?:crate|self|super)(?:\s*::\s*\w+)+)|[{}]/g

/** Splits a text at each comma that is in no braces. */
function atCommas(text: string): string[] {
  const parts = ['']
  let depth = 0
  for (const c of text) {
    if (c === '{') depth++
    if (c === '}') depth--
    if (c === ',' && depth === 0) parts.push('')
    else parts[parts.length - 1] += c
  }
  return parts.filter(p => p.trim())
}

/** Each path of a `use` tree: `a::{b, c::d}` gives `a::b` and `a::c::d`. */
export function useTree(text: string): string[][] {
  const open = text.indexOf('{')
  const names = (open < 0 ? text : text.slice(0, open))
    .replace(/\s+as\s+\w+\s*$/, '')
    .split('::')
    .map(s => s.trim())
    .filter(Boolean)
  if (open < 0) return [names]
  return atCommas(text.slice(open + 1, text.lastIndexOf('}')))
    .flatMap(useTree)
    .map(rest => [...names, ...rest])
}

/** The inline modules around one place of a file. */
class Inline {
  private depth = 0
  private readonly open: { name: string; depth: number; test: boolean }[] = []

  enter(name: string, attrs: string): void {
    const test = /\bcfg\(\s*(?:all\(\s*)?test\b/.test(attrs)
    this.open.push({ name, depth: this.depth++, test })
  }

  brace(text: string): void {
    this.depth += text === '{' ? 1 : -1
    if (text === '}' && this.open.at(-1)?.depth === this.depth) this.open.pop()
  }

  /** The names of the modules, or `undefined` in a test module. */
  names(): string[] | undefined {
    return this.open.some(m => m.test) ? undefined : this.open.map(m => m.name)
  }
}

/** The paths of a Rust file. The code of a `#[cfg(test)]` module gives none: a test is not product code. */
export function rustPaths(source: string): RustPath[] {
  const code = source.replace(NOT_CODE, ' ').replace(/\br#(?=\w)/g, '')
  const inline = new Inline()
  return [...code.matchAll(TOKEN)].flatMap(m => {
    const { mod, attrs, use, path } = m.groups!
    const tree = use ?? path
    const inside = inline.names()
    if (mod) inline.enter(mod, attrs!)
    else if (!tree) inline.brace(m[0])
    return tree && inside ? useTree(tree).map(segments => ({ inside, segments })) : []
  })
}
