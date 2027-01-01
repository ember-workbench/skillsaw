// The CLI bundles @skillsaw/analysis, so a host repo does not have that package. This script puts its
// declarations into dist/analysis, and points the declarations of the CLI at them.
import { cpSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = join(dirname(fileURLToPath(import.meta.url)), '..', 'dist')
const from = join(dist, '..', '..', '..', 'analysis', 'dist')
const types = dir => readdirSync(dir, { recursive: true }).filter(f => f.endsWith('.d.ts'))

for (const file of types(dist)) {
  const path = join(dist, file)
  const text = readFileSync(path, 'utf8')
  const to = `./${relative(dirname(path), join(dist, 'analysis', 'index'))}`.replace('./..', '..')
  const out = text.replaceAll("'@skillsaw/analysis'", `'${to}'`)
  if (out !== text) writeFileSync(path, out)
}
for (const file of types(from)) cpSync(join(from, file), join(dist, 'analysis', file))
