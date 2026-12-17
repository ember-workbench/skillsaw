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

/** The paths of a Rust file. The code of a `#[cfg(test)]` module gives none: a test is not product code. */
export function rustPaths(source: string): RustPath[] {
  const code = source.replace(NOT_CODE, ' ').replace(/\br#(?=\w)/g, '')
  const out: RustPath[] = []
  const inline: { name: string; depth: number; test: boolean }[] = []
  let depth = 0
  for (const m of code.matchAll(TOKEN)) {
    const g = m.groups!
    if (g.mod) {
      const test = /\bcfg\(\s*(?:all\(\s*)?test\b/.test(g.attrs!)
      inline.push({ name: g.mod, depth: depth++, test })
    } else if (m[0] === '{') depth++
    else if (m[0] === '}') {
      depth--
      if (inline.at(-1)?.depth === depth) inline.pop()
    } else if (!inline.some(i => i.test)) {
      const inside = inline.map(i => i.name)
      const paths = g.use ? useTree(g.use) : useTree(g.path!)
      out.push(...paths.map(segments => ({ inside, segments })))
    }
  }
  return out
}
