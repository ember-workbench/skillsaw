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

/** One standard linter that the repo needs. */
export interface StandardLinter {
  tool: string
  /** The review guide with the rules that the linter checks. */
  guide: string
  /** The file of the repo whose config gives the state of the rules. */
  file: string
  present: boolean
  /** The install command. Only when the linter is absent. */
  install?: string
  /** The rules of the guide that the linter checks. */
  rules: string[]
  /** The rules that the config of the repo has off. `null`: the config is not readable. Absent: not known. */
  off?: string[] | null
  /** The install command of the package with the rules, when the linter itself does not have them. */
  plugin?: string
  note?: string
}

/** The rules of the guide that the config of the repo has off, or `null` when it is not readable. */
function rulesOff(
  { rules, config }: Standard & { config: NonNullable<Standard['config']> },
  { root, dir, bin, file }: Place,
  run: Run,
): string[] | null {
  // shortcut: one file stands for the repo. Read a file of each package when two configs differ.
  const args = config.args.map(a =>
    a === '{file}' ? relative(dir, file) : a.replace('{rules}', rules.join(',')),
  )
  const printed = run(bin, args, { cwd: join(root, dir), timeout: 60_000 })
  const enabled = printed && parseLintConfig(config.format, printed.stdout)
  return enabled ? rules.filter(r => !enabled.has(r)) : null
}

/** One linter that the repo needs, with the state of its rules. */
function linterOf(
  spec: Spec,
  s: Standard,
  at: Pick<Place, 'root' | 'file'>,
  run: Run,
): StandardLinter {
  const { root, file } = at
  const { ext, when, hint, config, ...shown } = s
  const { tool } = s
  const home = toolHome(spec, tool, root, file)
  const bin = home?.bin ?? findTool(spec, tool, root, run)
  const place = bin && { ...at, dir: home?.dir ?? '.', bin }
  return {
    ...shown,
    file,
    present: bin !== undefined,
    ...(bin ? {} : { install: installHint(spec.tools[tool]!, run, root) }),
    ...(place && config ? { off: rulesOff({ ...s, config }, place, run) } : {}),
  }
}

/** The standard linters that a repo needs. `files`: the files that git tracks. */
export function standardLinters(
  spec: Spec,
  root: string,
  files: string[],
  run: Run,
): StandardLinter[] {
  return spec.standard.flatMap(s => {
    const file = sampleOf(files, root, s)
    return file ? [linterOf(spec, s, { root, file }, run)] : []
  })
}

/** The state of the rules of the guide in the config of the repo, as text. */
function ruleState({ guide, file, off, plugin }: StandardLinter): string {
  if (off === undefined) return ''
  if (off === null) return 'the rules of its config are not readable'
  if (!off.length) return `each rule of the ${guide} guide that it checks is on`
  const needs = plugin ? `. They need: ${plugin}` : ''
  return `rules of the ${guide} guide that are off: ${off.join(', ')} (${file})${needs}`
}

function linterLine(s: StandardLinter): string {
  const state = s.present ? `present  ${ruleState(s)}` : `missing  Install: ${s.install}`
  return `  ${s.tool.padEnd(20)} ${[state.trim(), ...(s.note ? [s.note] : [])].join('. ')}`
}

/** The lines on the standard linters of a repo. */
export function standardLines(linters: StandardLinter[]): string[] {
  if (!linters.length) return []
  const missing = new Set(linters.filter(s => !s.present).map(s => s.tool))
  return [
    '',
    'Standard linters',
    // RuboCop has two entries, and one line when it is missing.
    ...new Set(linters.map(linterLine)),
    ...(missing.size
      ? [
          `Missing standard linters: ${[...missing].join(', ')}. Only the reviewer checks their rules.`,
        ]
      : []),
  ]
}
