// The standard linters of `quality doctor`: the linters that the languages of a repo need, and the
// rules of the review guides that the config of the repo has off.
import { join, relative } from 'node:path'
import { cached } from './measure-lint'
import { parseLintConfig } from './parse'
import { findTool, installHint, toolHome, type Run } from './run'
import { foldersAbove } from './sources'
import { hasFile, isTest, type Spec, type Standard } from './spec'

/** A file that shows that the repo needs the linter: not a test, and of its framework. */
function sampleOf(files: string[], root: string, { ext, when }: Standard): string | undefined {
  // Each folder one time: a repo can have thousands of files.
  const uses = cached(dir => !when || hasFile(root, dir, [when]))
  return files.find(
    f =>
      ext.some(e => f.endsWith(e)) &&
      !f.startsWith('.') &&
      !isTest(f) &&
      foldersAbove(f).some(dir => uses(dir)),
  )
}

/** The folder and the command of a linter, and the file whose config shows the rules of the repo. */
interface Place {
  root: string
  dir: string
  bin: string
  file: string
}

/** The state of the rules of the guide in the config of the repo. */
function ruleState(s: Standard, { root, dir, bin, file }: Place, run: Run): string {
  if (!s.config) return ''
  // shortcut: one file stands for the repo. Read a file of each package when two configs differ.
  const args = s.config.args.map(a =>
    a === '{file}' ? relative(dir, file) : a.replace('{rules}', s.rules.join(',')),
  )
  const printed = run(bin, args, { cwd: join(root, dir), timeout: 60_000 })
  const enabled = printed && parseLintConfig(s.config.format, printed.stdout)
  if (!enabled) return 'the rules of its config are not readable'
  const off = s.rules.filter(r => !enabled.has(r))
  if (!off.length) return `each rule of the ${s.guide} guide that it checks is on`
  const plugin = s.plugin ? `. They need: ${s.plugin}` : ''
  return `rules of the ${s.guide} guide that are off: ${off.join(', ')} (${file})${plugin}`
}

/** One linter that the repo needs: its line, and if the repo has it. */
function linterRow(spec: Spec, s: Standard, at: Pick<Place, 'root' | 'file'>, run: Run) {
  const { root, file } = at
  const home = toolHome(spec, s.tool, root, file)
  const bin = home?.bin ?? findTool(spec, s.tool, root, run)
  const state = bin
    ? `present  ${ruleState(s, { ...at, dir: home?.dir ?? '.', bin }, run)}`
    : `missing  Install: ${installHint(spec.tools[s.tool]!, run, root)}`
  const line = [state.trim(), ...(s.note ? [s.note] : [])].join('. ')
  return { tool: s.tool, present: bin !== undefined, line: `  ${s.tool.padEnd(20)} ${line}` }
}

/** The lines on the standard linters of a repo. `files`: the files that git tracks. */
export function standardLines(spec: Spec, root: string, files: string[], run: Run): string[] {
  const rows = spec.standard.flatMap(s => {
    const file = sampleOf(files, root, s)
    return file ? [linterRow(spec, s, { root, file }, run)] : []
  })
  if (!rows.length) return []
  const missing = new Set(rows.filter(r => !r.present).map(r => r.tool))
  return [
    '',
    'Standard linters',
    // RuboCop has two entries, and one line when it is missing.
    ...new Set(rows.map(r => r.line)),
    ...(missing.size
      ? [
          `Missing standard linters: ${[...missing].join(', ')}. Only the reviewer checks their rules.`,
        ]
      : []),
  ]
}
