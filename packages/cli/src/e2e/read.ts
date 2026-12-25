// Reads the files of `e2e verify`: a Playwright JSON report and a Switchyard design page.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { parseReport } from '../tests/report'
import type { DesignData, DesignMatch, MachineTrace, RunFacts } from './verify'

interface Attachment {
  name: string
  body?: string
  path?: string
}

const isRecord = (v: unknown): v is Record<string, unknown> =>
  v !== null && typeof v === 'object' && !Array.isArray(v)

/** Each attachment of each test result in a Playwright JSON report. */
function attachments(report: unknown): Attachment[] {
  const out: Attachment[] = []
  const visit = (node: unknown): void => {
    if (Array.isArray(node)) return node.forEach(visit)
    if (!isRecord(node)) return
    if (Array.isArray(node.attachments)) out.push(...(node.attachments as Attachment[]))
    for (const key of ['suites', 'specs', 'tests', 'results']) visit(node[key])
  }
  visit(report)
  return out
}

function body(a: Attachment, base: string): string | undefined {
  if (a.body !== undefined) return Buffer.from(a.body, 'base64').toString('utf8')
  if (!a.path) return undefined
  const file = resolve(base, a.path)
  return existsSync(file) ? readFileSync(file, 'utf8') : undefined
}

/** The value of a JSON text, or undefined when it is not JSON. */
function parseJson(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** Adds the comparison or the traces of one attachment to `facts`. */
function readAttachment(a: Attachment, base: string, facts: Omit<RunFacts, 'tests'>): void {
  const text = body(a, base)
  if (text === undefined) return
  try {
    if (a.name.startsWith('design-match: ')) facts.matches.push(JSON.parse(text) as DesignMatch)
    else if (a.name === 'switchyard-trace')
      facts.traces.push(...(JSON.parse(text) as MachineTrace[]))
  } catch {
    // An attachment that is not JSON is not ours.
  }
}

/** The tests, the design comparisons and the machine traces of a Playwright JSON report. */
export function readRun(file: string): RunFacts {
  if (!existsSync(file)) throw new UsageError(`${file} does not exist: run the tests first`)
  const text = readFileSync(file, 'utf8')
  const report = parseJson(text)
  if (!isRecord(report) || !('suites' in report))
    throw new UsageError(`${file} is not a Playwright JSON report: use the json reporter`)
  const facts: Omit<RunFacts, 'tests'> = { matches: [], traces: [] }
  for (const a of attachments(report)) readAttachment(a, dirname(resolve(file)), facts)
  const tests = parseReport(text, file).map(e => ({
    title: e.title,
    status: e.status,
    ...(e.message ? { message: e.message } : {}),
  }))
  return { tests, ...facts }
}

/** The JSON text of `#sd-data` in the design page at `path`. */
function designJson(path: string): string {
  const file = existsSync(path) && statSync(path).isDirectory() ? join(path, 'machine.html') : path
  if (!existsSync(file))
    throw new UsageError(`${path} has no design page: run npx switchyard design build first`)
  const html = readFileSync(file, 'utf8')
  const json = /<script type="application\/json" id="sd-data">([\s\S]*?)<\/script>/.exec(html)?.[1]
  if (!json) throw new UsageError(`${path} is not a Switchyard design page`)
  return json
}

/** The data of a Switchyard design page: `machine.html`, or the folder that holds it. */
export function readDesign(path: string): DesignData {
  const data = JSON.parse(designJson(path)) as Partial<DesignData>
  if (!data.leaves || !data.screens || !Object.keys(data.screens).length)
    throw new UsageError(
      `${path} gives no screens: add a screen for each state to screens in design.ts, then build again`,
    )
  return data as DesignData
}
