// Reads a feature file as scenarios that can run. `tests/gherkin.ts` reads the same form for a page:
// it finds the code of each step, and it does not need the doc strings, the tables and each row of
// an outline. A run needs them, and it must refuse a line that it cannot read: a step with a
// spelling error must not make a scenario easier to pass.

export interface LiveStep {
  line: number
  text: string
  /** The text between the `"""` lines below the step, with the indent of these lines removed. */
  doc?: string
  /** The cells of each row below the step. */
  table?: string[][]
}

export interface LiveScenario {
  name: string
  line: number
  /** Each tag of the scenario and of its feature, for example `@planned`. */
  tags: string[]
  /** The steps of the Background of the feature, of the Background of the rule, then its own. */
  steps: LiveStep[]
}

export interface Feature {
  scenarios: LiveScenario[]
  problems: string[]
}

/** A part of the file with steps: a Background or a scenario. */
interface Block extends LiveScenario {
  background: boolean
  outline: boolean
  /** The rows of each Examples table: the first row has the names. */
  examples: string[][][]
}

const HEADING =
  /^(Feature|Rule|Background|Scenario Outline|Scenario Template|Scenario|Example|Examples|Scenarios):\s*(.*)$/
const STEP = /^(?:Given|When|Then|And|But|\*)\s+(.*)$/
const FENCE = /^("""|```)/

/** The cells of a table row. `\|` is a pipe in a cell. */
const cells = (row: string): string[] =>
  row
    .slice(1, row.endsWith('|') ? -1 : undefined)
    .split(/(?<!\\)\|/)
    .map(c => c.trim().replaceAll('\\|', '|'))

class Reader {
  readonly problems: string[] = []
  readonly #lines: string[]
  readonly #out: LiveScenario[] = []
  #at = 0
  #tags: string[] = []
  #featureTags: string[] = []
  #feature: LiveStep[] = []
  #rule: LiveStep[] | undefined
  #block: Block | undefined
  /** True after an Examples line: the next table rows are examples. */
  #inExamples = false

  constructor(text: string) {
    this.#lines = text.split(/\r?\n/)
  }

  read(): LiveScenario[] {
    for (; this.#at < this.#lines.length; this.#at++) {
      const line = this.#lines[this.#at]!.trim()
      if (line && !line.startsWith('#')) this.#line(line)
    }
    this.#end()
    return this.#out
  }

  #line(line: string): void {
    const heading = HEADING.exec(line)
    if (heading) this.#heading(heading[1]!, heading[2]!)
    else if (line.startsWith('@')) this.#tags.push(...(line.match(/@[^\s@]+/g) ?? []))
    else if (FENCE.test(line)) this.#doc()
    else if (line.startsWith('|')) this.#row(line)
    else this.#step(line)
  }

  #heading(kind: string, name: string): void {
    const tags = this.#tags
    this.#tags = []
    this.#inExamples = kind === 'Examples' || kind === 'Scenarios'
    if (this.#inExamples) {
      this.#block?.examples.push([])
      return
    }
    this.#end()
    if (kind === 'Feature') this.#featureTags = tags
    else if (kind === 'Rule') this.#rule = []
    else this.#start(kind, name, [...this.#featureTags, ...tags])
  }

  #start(kind: string, name: string, tags: string[]): void {
    this.#block = {
      name,
      line: this.#at + 1,
      tags,
      steps: [],
      background: kind === 'Background',
      outline: kind === 'Scenario Outline' || kind === 'Scenario Template',
      examples: [],
    }
  }

  /** Ends the open block: its steps go to the background, or it becomes one scenario or more. */
  #end(): void {
    const block = this.#block
    this.#block = undefined
    if (!block) return
    if (!block.background) this.#out.push(...this.#scenarios(block))
    else if (this.#rule) this.#rule = block.steps
    else this.#feature = block.steps
  }

  #scenarios(block: Block): LiveScenario[] {
    const { name, line, tags } = block
    const scenario = {
      name,
      line,
      tags,
      steps: [...this.#feature, ...(this.#rule ?? []), ...block.steps],
    }
    if (!block.outline) return [scenario]
    const rows = block.examples.flatMap(([names, ...values]) =>
      values.map(v => withRow(scenario, names!, v)),
    )
    if (!rows.length) this.#problem(line, `the outline "${name}" has no row in its Examples`)
    return rows
  }

  #step(line: string): void {
    const text = STEP.exec(line)?.[1]
    if (text && this.#block) this.#block.steps.push({ line: this.#at + 1, text: text.trim() })
    // Free text can come after a feature or a rule. In a scenario, it can be a step with an error.
    else if (this.#block) this.#problem(this.#at + 1, `cannot read "${line}"`)
  }

  #row(line: string): void {
    const step = this.#block?.steps.at(-1)
    const examples = this.#inExamples ? this.#block?.examples.at(-1) : undefined
    if (examples) examples.push(cells(line))
    else if (step) (step.table ??= []).push(cells(line))
    else this.#problem(this.#at + 1, 'a table with no step')
  }

  #doc(): void {
    const start = this.#at
    const open = this.#lines[start]!
    const indent = open.length - open.trimStart().length
    const fence = open.trim().slice(0, 3)
    const end = this.#lines.findIndex((l, i) => i > start && l.trim() === fence)
    const step = this.#block?.steps.at(-1)
    if (end < 0) this.#problem(start + 1, 'the doc string has no end')
    else if (!step) this.#problem(start + 1, 'a doc string with no step')
    else
      step.doc = this.#lines
        .slice(start + 1, end)
        .map(l => (l.slice(0, indent).trim() ? l.trimStart() : l.slice(indent)))
        .join('\n')
    this.#at = end < 0 ? this.#lines.length : end
  }

  #problem(line: number, text: string): void {
    this.problems.push(`line ${line}: ${text}`)
  }
}

/** The scenario with the values of one row of its Examples. A name that is not there stays. */
function withRow(s: LiveScenario, names: string[], values: string[]): LiveScenario {
  const fill = (text: string) =>
    text.replace(/<([^<>]+)>/g, (all, n: string) => values[names.indexOf(n)] ?? all)
  return {
    ...s,
    name: `${fill(s.name)} (${values.join(', ')})`,
    steps: s.steps.map(step => ({
      line: step.line,
      text: fill(step.text),
      ...(step.doc === undefined ? {} : { doc: fill(step.doc) }),
      ...(step.table ? { table: step.table.map(row => row.map(fill)) } : {}),
    })),
  }
}

/** The scenarios of the text of a feature file, and each line that cannot be read. */
export function readFeature(text: string): Feature {
  const reader = new Reader(text)
  const scenarios = reader.read()
  return { scenarios, problems: reader.problems }
}
