// The standard linters of `quality doctor`: the linters that the languages of a repo need, the
// packages that do not have them, and the rules of the review guides that the config has off.
import { join, relative } from 'node:path'
import type { Doctor } from './doctor'
import { parseLintConfig } from './parse'
import { findTool, installHint, toolHome, type Run } from './run'
import { foldersAbove } from './sources'
import { hasFile, type OtherLinter, type Spec, type Standard } from './spec'
import { coverageOf, type Coverage } from './standard-repo'
import { inPackage, namesOf, type Skips } from './standard-skip'

/** The folder and the command of a linter, and the files whose config can show the rules. */
interface Place {
  root: string
  dir: string
  bin: string
  samples: Coverage['samples']
}

/** One standard linter that the repo needs. */
export interface StandardLinter {
  tool: string
  /** The review guide with the rules that the linter checks. Absent: no guide names its rules. */
  guide?: string
  /** The name of the other linter that has the rules in this repo. Absent: `tool` itself has them. */
  by?: string
  /** The file of the repo whose config gives the state of the rules. */
  file: string
  /** True when a file of the repo names the linter. */
  inRepo: boolean
  /** True when the repo has the linter, and it can run on this machine. */
  present: boolean
  /** The folders of the packages with no linter. Absent: none, or only the root of the repo. */
  without?: string[]
  /** The install command. Only when the repo does not have the linter. */
  install?: string
  /** The reason of the team to have no such linter. */
  skipped?: string
  /** The rules of the guide that the linter checks. */
  rules: string[]
  /**
   * The rules that the config of the repo has off, with no rule that the team skips. `null`: the
   * config is not readable. Absent: not known.
   */
  off?: string[] | null
  /** The install command of the package with the rules, when the linter itself does not have them. */
  plugin?: string
  /** True for a linter that `doctor --check` does not demand. */
  optional?: true
  note?: string
}

/** The linter that has the rules in this repo: its command, its config and its names of the rules. */
type Used = Pick<Standard, 'tool' | 'config' | 'rules'>

type WithConfig = Used & { config: NonNullable<Standard['config']> }

/** The rules that the config of the repo has on for a file. */
function rulesOn(
  { rules, config }: WithConfig,
  { root, dir, bin }: Place,
  file: string,
  run: Run,
): Set<string> | undefined {
  const args = config.args.map(a =>
    a === '{file}' ? relative(dir, file) : a.replace('{rules}', rules.join(',')),
  )
  const printed = run(bin, args, { cwd: join(root, dir), timeout: 60_000 })
  return printed ? parseLintConfig(config.format, printed.stdout) : undefined
}

/**
 * The rules that the config of the repo has off, and the file that shows it. `off` is `null` when
 * the config is not readable.
 */
function rulesOff(
  used: WithConfig,
  place: Place,
  run: Run,
): { off: string[] | null; file: string } {
  // shortcut: one file stands for the repo. Read a file of each package when two configs differ.
  // A linter has no rule on for a file that it ignores, so the next sample can answer.
  for (const file of place.samples) {
    const on = rulesOn(used, place, file, run)
    if (on?.size) return { off: used.rules.filter(r => !on.has(r)), file }
  }
  const [file] = place.samples
  return { off: rulesOn(used, place, file, run) ? used.rules : null, file }
}

/** What each linter reads: the spec, the repo, the runner and the skips of the team. */
export interface StandardInput {
  spec: Spec
  root: string
  run: Run
  skips: Skips
}

/** The command of a linter of the repo, with the folder where it runs. */
function placeOf(
  { spec, root, run }: StandardInput,
  tool: string,
  samples: Coverage['samples'],
): Place | undefined {
  const [file] = samples
  const home = toolHome(spec, tool, root, file)
  const bin = home?.bin ?? findTool(spec, tool, root, run)
  return bin === undefined ? undefined : { root, samples, dir: home?.dir ?? '.', bin }
}

const some = (without: string[]) => (without.length ? { without } : {})

/** The other linter, in a package that has it and does not have the linter of the entry. */
function otherOf(
  root: string,
  s: Standard,
  { inRepo, samples }: Coverage,
): OtherLinter | undefined {
  const own = () => foldersAbove(samples[0]).some(dir => hasFile(root, dir, s.has))
  return s.or && inRepo && !own() ? s.or : undefined
}

/** The install command of a linter. With two linters, the other one is first. */
function installOf({ spec, root, run }: StandardInput, { tool, or }: Standard): string {
  const own = installHint(spec.tools[tool]!, run, root)
  return or ? `${or.install}. Or: ${own}` : own
}

/** The guide rules that are off in the linter that has them, with no rule that the team skips. */
function offOf(input: StandardInput, s: Standard, used: Used, place: Place) {
  const { config } = used
  if (!config) return undefined
  const skipped = s.rules.filter(rule => namesOf(rule, s).some(name => input.skips.has(name)))
  const names = skipped.flatMap(rule => namesOf(rule, s))
  const { off, file } = rulesOff({ ...used, config }, place, input.run)
  return { off: off && off.filter(rule => !names.includes(rule)), file }
}

/** One linter that the repo needs, with the state of its rules. */
function linterOf(input: StandardInput, s: Standard, c: Coverage): StandardLinter {
  const { ext, when, unless, has, home, hint, config, or, ...shown } = s
  const other = otherOf(input.root, s, c)
  const used: Used = other ? { ...other, rules: s.rules.map(r => `${other.prefix}${r}`) } : s
  const skipped = input.skips.get(s.tool)
  const place = c.inRepo && !skipped ? placeOf(input, used.tool, c.samples) : undefined
  const state = place && offOf(input, s, used, place)
  return {
    ...shown,
    rules: used.rules,
    ...(other ? { by: other.name } : {}),
    file: state?.file ?? c.samples[0],
    inRepo: c.inRepo,
    present: place !== undefined,
    ...(c.inRepo ? some(c.without) : some(c.without.filter(home => home !== '.'))),
    ...(c.inRepo ? {} : { install: installOf(input, s) }),
    ...(skipped ? { skipped } : {}),
    ...(state ? { off: state.off } : {}),
  }
}

/** The standard linters that a repo needs. `files`: the files that git tracks. */
export function standardLinters(input: StandardInput, files: string[]): StandardLinter[] {
  return input.spec.standard.flatMap(s => {
    const coverage = coverageOf(input.root, files, s, home =>
      input.skips.has(inPackage(s.tool, home)),
    )
    return coverage ? [linterOf(input, s, coverage)] : []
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

/** The folders with no linter, as text. */
const folders = (without: string[]) =>
  without.map(home => (home === '.' ? 'the root of the repo' : home)).join(', ')

const notIn = ({ without }: StandardLinter) => (without ? `Not in: ${folders(without)}` : '')

/** The first word of the line of a linter, and the texts that follow. */
function stateOf(s: StandardLinter): [state: string, ...texts: string[]] {
  if (s.skipped) return ['skipped']
  if (!s.inRepo) return ['missing', `Install: ${s.install}`, notIn(s)]
  if (!s.present) return ['not installed', 'Install the packages of the repo.', notIn(s)]
  return ['present', s.by ? `${s.by} has its rules` : '', ruleState(s), notIn(s)]
}

function linterLine(s: StandardLinter): string {
  const [state, ...texts] = stateOf(s)
  const more = [...texts, s.skipped ? '' : (s.note ?? '')].filter(Boolean)
  // A text can have its own full stop.
  const text = more.reduce(
    (all, t) => (all ? `${all.replace(/\.$/, '')}. ${t[0]!.toUpperCase()}${t.slice(1)}` : t),
    '',
  )
  return `  ${s.tool.padEnd(20)} ${state}${text ? `  ${text}` : ''}`
}

/** The lines on the standard linters of a repo. */
export function standardLines(linters: StandardLinter[]): string[] {
  if (!linters.length) return []
  const missing = new Set(linters.filter(s => !s.inRepo && !s.skipped).map(s => s.tool))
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

/** What `doctor --check` refuses in one linter. */
function problemsOf(s: StandardLinter): string[] {
  if (s.skipped || s.optional) return []
  const absent = s.without ? [`it is not in ${folders(s.without)}`] : []
  if (!s.inRepo) return absent.length ? absent : ['the repo does not have it']
  return [...absent, ...ruleProblems(s)]
}

/** What `doctor --check` refuses in the rules of a linter of the repo. */
function ruleProblems({ present, rules, off, guide }: StandardLinter): string[] {
  // With no rule of a guide, there is no config to read.
  if (!present) return rules.length ? ['it is not installed, so its rules are not readable'] : []
  if (off === null) return ['the rules of its config are not readable']
  return off?.length ? [`rules of the ${guide} guide are off: ${off.join(', ')}`] : []
}

/** The result of `doctor --check` as text, and `ok: false` when a linter or a rule is missing. */
export function checkStandard({ standard, skips }: Pick<Doctor, 'standard' | 'skips'>): {
  ok: boolean
  lines: string[]
} {
  const problems = new Set(standard.flatMap(s => problemsOf(s).map(p => `  ${s.tool}: ${p}`)))
  const reasons = Object.entries(skips).map(([name, reason]) => `  ${name}: ${reason}`)
  return {
    ok: !problems.size,
    lines: [
      '',
      ...(reasons.length
        ? ['The team skips these, in quality.standard.skip:', ...reasons, '']
        : []),
      ...(problems.size
        ? ['The standard linters have problems:', ...problems]
        : ['Each standard linter is in the repo, with the rules of its guide.']),
    ],
  }
}
