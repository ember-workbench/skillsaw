// A Gherkin test: a Scenario of a `.feature` file, with the Background of the file and the step
// definitions of the repo that its steps match. The page shows the scenario (Given, When, Then)
// in one tab and the step definitions, which drive the harnesses, in the Implementation tab.
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { blockAt, repoFile, type TestRef } from './ref'

export interface StepDefinition {
  /** The path of the file from the repo root. */
  path: string
  /** The absolute path of the file. */
  file: string
  line: number
  source: string
  pattern: RegExp
}

export interface Scenario {
  file: string
  line: number
  /** The Background of the file, then the tags and the scenario. */
  source: string
  /** True when the scenario or its feature has the tag `@planned`. */
  planned: boolean
  /** Each tag of the scenario and of its feature, for example `@smoke`. */
  tags: string[]
  steps: { keyword: string; text: string }[]
  definitions: StepDefinition[]
  /** Each step that matches a step definition, with that definition. */
  matched: { text: string; definition: StepDefinition }[]
  /** The text of each step that matches no step definition. */
  unmatched: string[]
}

const STEP = /^\s*(Given|When|Then|And|But|\*)\s+(.*\S)\s*$/
const CUCUMBER_PARAMS: Record<string, string> = {
  int: '-?\\d+',
  float: '-?\\d*\\.?\\d+',
  word: '[^\\s]+',
  string: `(?:"[^"]*"|'[^']*')`,
  '': '.*',
}

/**
 * A Cucumber expression as a regex: `{int}`, `{float}`, `{word}`, `{string}` and `{}`, a custom
 * type as any text, and `(text)` as optional text.
 */
// shortcut: the alternative text `a/b` of a Cucumber expression is not read; it matches only as
// it is written. Add it when a repo uses it.
export function stepPattern(expression: string): RegExp {
  let out = ''
  for (const part of expression.split(/(\{[^}]*\}|\([^)]*\))/)) {
    if (part.startsWith('{')) out += CUCUMBER_PARAMS[part.slice(1, -1)] ?? '.+?'
    else if (part.startsWith('(')) out += `(?:${escape(part.slice(1, -1))})?`
    else out += escape(part)
  }
  return new RegExp(`^${out}$`)
}

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

const DEFINITION =
  /^\s*(?:export\s+)?(?:await\s+)?(?:Given|When|Then|Step|defineStep)\(\s*(?:(['"`])((?:\\.|(?!\1)[^\\])*)\1|\/((?:\\\/|[^/])+)\/([a-z]*))/

const SKIP = new Set(['node_modules', '.git', 'dist', 'build', 'tmp', 'docs', 'coverage'])

/** The code files of the repo that can hold step definitions. */
const CODE = /\.(?:[cm]?[jt]s|gts|gjs)$/

/** The files below `dir` whose name matches `name`, with no dependency, build or hidden folder. */
export function repoFiles(dir: string, name: RegExp, out: string[] = []): string[] {
  // No symbolic link: a link can lead out of the repo, or make a loop.
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (SKIP.has(entry.name) || entry.name.startsWith('.') || entry.isSymbolicLink()) continue
    const path = join(dir, entry.name)
    if (entry.isDirectory()) repoFiles(path, name, out)
    else if (entry.isFile() && name.test(entry.name)) out.push(path)
  }
  return out
}

/** The step definitions of each file that was read, by its path, with its time and size. */
const cache = new Map<string, { stamp: string; defs: StepDefinition[] }>()

/** The step definitions of one file. A file that did not change since the last read comes from the cache. */
function definitionsOf(root: string, file: string): StepDefinition[] {
  const st = statSync(file)
  const stamp = `${st.mtimeMs}:${st.size}`
  const hit = cache.get(file)
  if (hit?.stamp === stamp) return hit.defs
  const text = readFileSync(file, 'utf8')
  const defs: StepDefinition[] = []
  if (/\b(?:Given|When|Then|Step|defineStep)\(/.test(text)) {
    const lines = text.split('\n')
    lines.forEach((l, i) => {
      // Prettier puts the text of a long step on the next line: `Given(\n  'the text',`.
      const head = /\(\s*$/.test(l) ? `${l}${(lines[i + 1] ?? '').trim()}` : l
      const m = DEFINITION.exec(head)
      if (!m) return
      let pattern: RegExp
      try {
        // No `g` or `y` flag: they make `test` remember its last place.
        pattern =
          m[3] !== undefined ? new RegExp(m[3], m[4]!.replace(/[gy]/g, '')) : stepPattern(m[2]!)
      } catch {
        return
      }
      const path = relative(root, file).split(sep).join('/')
      defs.push({ path, file, pattern, ...blockAt(lines, i) })
    })
  }
  cache.set(file, { stamp, defs })
  return defs
}

/** Each step definition of the repo. */
export function stepDefinitions(root: string): StepDefinition[] {
  return repoFiles(root, CODE).flatMap(file => definitionsOf(root, file))
}

/**
 * The lines with each doc string as its fence only. A doc string can hold a whole feature file, and
 * its lines are not steps, tags or scenarios.
 */
function withoutDocs(lines: string[]): string[] {
  let fence: string | undefined
  return lines.map(l => {
    const text = l.trim()
    const mark = fence ?? /^(?:"""|```)/.exec(text)?.[0]
    if (!mark) return l
    fence = fence !== undefined && text === fence ? undefined : mark
    return mark
  })
}

/** The lines of a block that starts at `start`, to the next scenario, rule or feature. */
function scenarioEnd(lines: string[], start: number): number {
  let end = lines.length
  for (let i = start + 1; i < lines.length; i++) {
    if (/^\s*(?:Scenario|Example|Rule|Feature|Background)\b/.test(lines[i]!)) {
      end = i
      break
    }
  }
  // The tags of the next scenario and the blank lines are not part of this one.
  while (end > start + 1 && /^\s*(?:[@#].*)?$/.test(lines[end - 1]!)) end--
  return end
}

/**
 * The Background of the feature, then the Background of the rule of the scenario at `start`, each
 * as its lines of `text`. The Background of a different rule does not go with the scenario. `lines`
 * is the text with no doc string.
 */
function backgroundsOf(text: string[], lines: string[], start: number): string[][] {
  const at = (line: RegExp) => lines.flatMap((l, i) => (line.test(l) ? [i] : []))
  const rules = at(/^\s*Rule:/)
  const rule = rules.findLast(i => i < start) ?? -1
  return at(/^\s*Background:/)
    .filter(i => i < (rules[0] ?? lines.length) || (i > rule && i < start))
    .map(i => text.slice(i, scenarioEnd(lines, i)))
}

/** The tag lines (and comment lines) just above line `at`. */
function tagsAbove(lines: string[], at: number): number {
  let i = at
  while (i > 0 && /^\s*[@#]/.test(lines[i - 1]!)) i--
  return i
}

/** The tag lines of a block. */
const tagLines = (block: string[]) => block.filter(l => /^\s*@/.test(l))

/**
 * The step with the values of the first row of the Examples of an outline: `<n>` becomes `3`.
 * A step with no `<name>` does not change.
 */
function withExample(block: string[]): (text: string) => string {
  const at = block.findIndex(l => /^\s*Examples?:/.test(l))
  const rows = at < 0 ? [] : block.slice(at + 1).filter(l => /^\s*\|/.test(l))
  if (rows.length < 2) return text => text
  const cells = (row: string) =>
    row
      .trim()
      .slice(1, -1)
      .split('|')
      .map(c => c.trim())
  const names = cells(rows[0]!)
  const values = cells(rows[1]!)
  return text => text.replace(/<([^>]+)>/g, (all, n: string) => values[names.indexOf(n)] ?? all)
}

const SCENARIO = /^\s*(?:Scenario(?: Outline| Template)?|Example):\s*(.*\S)\s*$/

/** The name of each scenario of the text of a feature file. */
export const scenarioNames = (text: string): string[] =>
  withoutDocs(text.split('\n')).flatMap(l => SCENARIO.exec(l)?.[1] ?? [])

const dedent = (block: string[]) => {
  const indent = Math.min(...block.filter(l => l.trim()).map(l => /^\s*/.exec(l)![0].length))
  return block.map(l => l.slice(indent)).join('\n')
}

/**
 * Finds the scenario `ref.name` in a `.feature` file of the repo, with the Background of the file
 * and the step definitions that its steps match. Undefined: the file or the scenario is not there.
 */
// shortcut: each row of a Scenario Outline is one test in a report, with the row in its title; the
// page reads the result of a test whose title is the name of the outline only. The steps of an
// outline match their definitions with the values of the first row of its Examples.
export function findScenario(
  root: string,
  ref: TestRef,
  definitions: () => StepDefinition[] = () => stepDefinitions(root),
): Scenario | undefined {
  const file = repoFile(root, ref.path)
  if (!file) return undefined
  const text = readFileSync(file, 'utf8').split('\n')
  const lines = withoutDocs(text)
  const name = new RegExp(
    `^\\s*(?:Scenario(?: Outline| Template)?|Example):\\s*${escape(ref.name)}\\s*$`,
  )
  const start = lines.findIndex(l => name.test(l))
  if (start < 0) return undefined
  const from = tagsAbove(lines, start)
  const end = scenarioEnd(lines, start)
  const scenario = lines.slice(from, end)
  const blocks = [...backgroundsOf(text, lines, start), text.slice(from, end)]
  const feature = lines.findIndex(l => /^\s*Feature:/.test(l))
  const tags = tagLines([
    ...lines.slice(tagsAbove(lines, Math.max(feature, 0)), Math.max(feature, 0)),
    ...scenario,
  ])
  const steps = withoutDocs(blocks.flat()).flatMap(l => {
    const m = STEP.exec(l)
    return m ? [{ keyword: m[1]!, text: m[2]! }] : []
  })
  const used: StepDefinition[] = []
  const matched: Scenario['matched'] = []
  const unmatched: string[] = []
  const example = withExample(scenario)
  const defs = steps.length ? definitions() : []
  for (const step of steps) {
    const def = defs.find(d => d.pattern.test(example(step.text)))
    if (!def) {
      unmatched.push(step.text)
      continue
    }
    matched.push({ text: step.text, definition: def })
    if (!used.includes(def)) used.push(def)
  }
  return {
    file,
    line: start + 1,
    source: blocks.map(dedent).join('\n\n'),
    planned: tags.some(l => /(^|\s)@planned\b/.test(l)),
    tags: tags.flatMap(l => l.match(/@[^\s@]+/g) ?? []),
    steps,
    definitions: used,
    matched,
    unmatched,
  }
}
