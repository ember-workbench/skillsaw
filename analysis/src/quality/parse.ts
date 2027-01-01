// Readers for the output of the outside tools. Each reader is tolerant: output that it cannot
// read gives an empty result, and the metric is then "not measured".
import { isAbsolute, relative, sep } from 'node:path'
import type { Fn } from './health'

/** One finding of a linter. */
export interface Hit {
  file: string
  line: number
  end: number
  rule: string
  message: string
  /** True when the linter did not parse the file. The hit is then not a finding. */
  fatal?: true
  /** True when the lint gate of the repo fails for it, and not only warns. */
  error?: true
}

/** A dependency graph: each node, with the nodes that it imports. */
export interface Graph {
  deps: Record<string, string[]>
  /** True when a node is a folder (a Go package), not a file. */
  byFolder: boolean
}

const FN_ROW = /^\s*(\d+)\s+(\d+)\s+\d+\s+(\d+)\s+\d+\s+(\d+)\s+(.+)@(\d+)-(\d+)@(.+?)\s*$/
const FILE_ROW = /^\s*(\d+)\s+[\d.]+\s+[\d.]+\s+[\d.]+\s+\d+\s+(.+?)\s*$/

function addFnRow(line: string, fns: Record<string, Fn[]>): void {
  const m = FN_ROW.exec(line)
  if (m)
    (fns[m[8]!] ??= []).push({
      name: m[5]!,
      line: +m[6]!,
      end: +m[7]!,
      floc: +m[1]!,
      cc: +m[2]!,
      param: +m[3]!,
      nest: +m[4]!,
    })
}

function addFileRow(line: string, loc: Record<string, number>): void {
  const m = FILE_ROW.exec(line)
  if (m) loc[m[2]!] = +m[1]!
}

/** The part of the output that starts at a line: 1 is the files, 2 is the rest. `undefined` for a line in a part. */
function partAt(line: string, part: number, loc: Record<string, number>): number | undefined {
  if (/^\d+ file analyzed/.test(line)) return 1
  return part === 1 && /^={20,}\s*$/.test(line) && Object.keys(loc).length ? 2 : undefined
}

/**
 * Reads the default text output of `lizard -ENS`: the function table (NLOC, CCN, token, PARAM,
 * length, NS, location), then the file table (NLOC … file). The warnings table after them repeats
 * functions, so the reader stops there.
 */
export function parseLizard(text: string): {
  fns: Record<string, Fn[]>
  loc: Record<string, number>
} {
  const fns: Record<string, Fn[]> = {}
  const loc: Record<string, number> = {}
  let part = 0 // 0: functions, 1: files, 2: the rest
  for (const line of text.split('\n')) {
    const next = partAt(line, part, loc)
    if (next !== undefined) part = next
    else if (part === 0) addFnRow(line, fns)
    else if (part === 1) addFileRow(line, loc)
  }
  return { fns, loc }
}

/** A path relative to the repo, with `/`, or `undefined` for a path outside it. */
function rel(root: string, path: string): string | undefined {
  const out = isAbsolute(path) ? relative(root, path) : path.replace(/^\.\//, '')
  return out.startsWith('..') || isAbsolute(out) ? undefined : out.split(sep).join('/')
}

// The output of a tool has no types here: each reader runs in a try block.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as the line above says
type Json = Record<string, any>
const lines = (text: string): Json[] =>
  text.split('\n').flatMap(l => {
    try {
      return l.trim().startsWith('{') ? [JSON.parse(l) as Json] : []
    } catch {
      return []
    }
  })

/** One finding as a reader gives it. */
type RawHit = Omit<Hit, 'end'> & { end?: number }

/** The finding of one line of cargo: a lint, or an error of the compiler. */
function cargoHit(i: Json): RawHit[] {
  const { message = {} } = i
  const span = (message?.spans as Json[] | undefined)?.find(s => s.is_primary)
  const rule = (message?.code?.code ?? '') as string
  // An error of the compiler has a code such as E0425, or no code. A lint has a name.
  const fatal = message?.level === 'error' && /^(?:E\d+)?$/.test(rule)
  if (i.reason !== 'compiler-message' || !span || !(rule || fatal)) return []
  return [
    {
      file: span.file_name,
      line: span.line_start,
      end: span.line_end,
      rule,
      message: message.message,
      ...(fatal ? { fatal: true as const } : {}),
    },
  ]
}

const isError = (yes: boolean): { error?: true } => (yes ? { error: true } : {})

const LINT: Record<string, (out: string) => RawHit[]> = {
  'eslint-json': out =>
    (JSON.parse(out) as Json[]).flatMap(f =>
      (f.messages as Json[])
        // A file that ESLint cannot parse has no rule findings: that is "not measured", not 0.
        .filter(m => m.ruleId || m.fatal)
        .map(m => ({
          file: f.filePath,
          line: m.line ?? 1,
          end: m.endLine,
          rule: m.ruleId ?? '',
          message: m.message,
          ...(m.fatal ? { fatal: true as const } : isError(m.severity === 2)),
        })),
    ),
  'ruff-json': out =>
    (JSON.parse(out) as Json[]).map(i => ({
      file: i.filename,
      line: i.location.row,
      end: i.end_location?.row,
      rule: i.code,
      message: i.message,
      error: true as const,
    })),
  // The issues of each file, by its path from the folder where the linter runs.
  'template-lint-json': out =>
    (Object.values(JSON.parse(out) as Json).flat() as Json[]).map(i => ({
      file: i.filePath,
      line: i.line ?? 1,
      end: i.endLine,
      rule: i.rule ?? '',
      message: i.message,
      ...(i.fatal ? { fatal: true as const } : isError(i.severity === 2)),
    })),
  'rubocop-json': out =>
    ((JSON.parse(out) as Json).files as Json[]).flatMap(f =>
      (f.offenses as Json[]).map(o => ({
        file: f.path,
        line: o.location.start_line,
        end: o.location.last_line,
        rule: o.cop_name,
        message: o.message,
        ...isError(o.severity !== 'info'),
      })),
    ),
  'staticcheck-jsonl': out =>
    lines(out).map(i => ({
      file: i.location.file,
      line: i.location.line,
      end: i.end?.line || undefined,
      rule: i.code,
      message: i.message,
      ...(i.code === 'compile' ? { fatal: true as const } : {}),
    })),
  // `gocognit -over N -json`: one entry for each function above N. Go writes an empty list as null.
  'gocognit-json': out =>
    ((JSON.parse(out) as Json[] | null) ?? []).map(f => ({
      file: f.Pos.Filename,
      line: f.Pos.Line,
      rule: 'gocognit',
      message: `\`${f.FuncName}\` has a cognitive complexity of ${f.Complexity}.`,
    })),
  'pmd-json': out =>
    ((JSON.parse(out) as Json).files as Json[]).flatMap(f =>
      (f.violations as Json[]).map(v => ({
        file: f.filename,
        line: v.beginline,
        end: v.endline,
        rule: v.rule,
        message: v.description,
      })),
    ),
  'detekt-text': out =>
    [...out.matchAll(/^(.+?):(\d+):\d+: (.+) \[(\w+)\]\s*$/gm)].map(m => ({
      file: m[1]!,
      line: +m[2]!,
      rule: m[4]!,
      message: m[3]!,
    })),
  'msbuild-text': out => {
    const seen = new Set<string>() // a build prints a warning one time for each target framework
    return [...out.matchAll(/^\s*(.+?)\((\d+),\d+\): warning (\w+): (.+?)(?: \[[^\]]+\])?\s*$/gm)]
      .filter(m => !seen.has(m[0].trim()) && seen.add(m[0].trim()))
      .map(m => ({ file: m[1]!, line: +m[2]!, rule: m[3]!, message: m[4]! }))
  },
  'cargo-jsonl': out => lines(out).flatMap(cargoHit),
}

/** The findings in the output of a linter, with paths relative to `root`. `undefined`: the output is not readable. */
export function parseLint(format: string, stdout: string, root: string): Hit[] | undefined {
  try {
    return LINT[format]?.(stdout).flatMap(h => {
      const file = rel(root, String(h.file))
      return file
        ? [
            {
              file,
              line: h.line,
              end: Math.max(h.end ?? h.line, h.line),
              rule: h.rule,
              message: h.message,
              ...(h.fatal ? { fatal: h.fatal } : {}),
              ...(h.error ? { error: h.error } : {}),
            },
          ]
        : []
    })
  } catch {
    return undefined
  }
}

const off = (v: unknown) => [0, 'off'].includes((Array.isArray(v) ? v[0] : v) as string | number)
const CONFIG: Record<string, (out: string) => string[]> = {
  // ESLint prints `undefined` for a file that its config does not name: then no rule is on.
  'eslint-config': out =>
    out.trim() === 'undefined'
      ? []
      : Object.entries((JSON.parse(out) as Json).rules as Json)
          .filter(([, v]) => !off(v))
          .map(([rule]) => rule),
  // The linter can print a line with the count of the files before the JSON.
  'template-lint-config': out =>
    Object.entries((JSON.parse(out.slice(out.indexOf('{'))) as Json).rules as Json)
      .filter(([, v]) => v.severity === 2)
      .map(([rule]) => rule),
  // `ruff check --show-settings`: one line for each rule, `name (CODE),`.
  'ruff-settings': out =>
    [
      .../^linter\.rules\.enabled = \[\n([\s\S]*?)^\]/m.exec(out)![1]!.matchAll(/\((\w+)\),$/gm),
    ].map(m => m[1]!),
  // `rubocop --show-cops`: a YAML block for each cop. `pending` is off.
  'rubocop-cops': out => {
    const cops = [...out.matchAll(/^([A-Z]\w*\/\w+):\n(?: .*\n)*? {2}Enabled: (\w+)/gm)]
    if (!cops.length) throw new Error('no cop')
    return cops.filter(m => m[2] === 'true').map(m => m[1]!)
  },
}

/** The rules that the linter config of the repo enables. `undefined`: the output is not readable. */
export function parseLintConfig(format: string, stdout: string): Set<string> | undefined {
  try {
    const rules = CONFIG[format]?.(stdout)
    return rules && new Set(rules)
  } catch {
    return undefined
  }
}

const GRAPH: Record<string, (out: string) => Graph> = {
  'ruff-graph': out => ({ byFolder: false, deps: JSON.parse(out) as Record<string, string[]> }),
}

/** The dependency graph in the output of a tool, or `undefined` when the output is not readable. */
export function parseGraph(format: string, stdout: string): Graph | undefined {
  try {
    const graph = GRAPH[format]?.(stdout)
    return graph && typeof graph.deps === 'object' && graph.deps !== null ? graph : undefined
  } catch {
    return undefined
  }
}
