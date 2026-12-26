// Writes assets/design-review/core.js, the browser copy of src/design-review/core.ts.
// The page of a design review and the CLI then use the same logic. `pnpm build` runs this file,
// and tests/design-review/core-asset.test.ts fails when the copy is not current.
import { readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'

const pkg = join(dirname(fileURLToPath(import.meta.url)), '..')
export const SOURCE = join(pkg, 'src', 'design-review', 'core.ts')
export const TARGET = join(pkg, 'assets', 'design-review', 'core.js')

/** The JavaScript of a TypeScript module. */
const javaScript = (source, removeComments) =>
  ts.transpileModule(source, {
    compilerOptions: {
      target: ts.ScriptTarget.ES2020,
      module: ts.ModuleKind.ESNext,
      removeComments,
    },
  }).outputText

/**
 * The text with no indents and no blank lines. A template literal over two lines would change,
 * but the sources of a compact copy have none.
 */
const squeezed = js =>
  js
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)
    .join('\n')

/**
 * The browser script for a TypeScript module with no import: one global with each export.
 * `from` is the source and `by` is the script that writes the copy, for the first line.
 * `compact` makes a smaller copy, with no comments, no indents and no blank lines, for a script
 * that goes into each page.
 */
// skillsaw-exempt CQ-PARAM: a public function; a change of its parameters breaks each caller
export function browserCopy(source, global, from, by, { compact = false } = {}) {
  const out = javaScript(source, compact)
  const js = compact ? squeezed(out) : out
  const names = [...js.matchAll(/^export (?:function|const) (\w+)/gm)].map(m => m[1])
  const body = js.replace(/^export (?=function|const)/gm, '').replace(/^export \{\};?\n?/m, '')
  return (
    `// Generated from ${from} by ${by}. Do not edit.\n` +
    `window.${global} = (() => {\n${body.trim()}\nreturn { ${names.join(', ')} };\n})();\n`
  )
}

/** The browser script for the TypeScript source: one global, `ReviewCore`, with each export. */
export function coreJs(source) {
  return browserCopy(source, 'ReviewCore', 'src/design-review/core.ts', 'scripts/review-core.mjs')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  writeFileSync(TARGET, coreJs(readFileSync(SOURCE, 'utf8')))
}
