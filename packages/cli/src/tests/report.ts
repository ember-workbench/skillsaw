// The report of a test run: the Playwright JSON reporter (with the video of each test), or JUnit XML
// from any runner (with no video). Each entry has the leaf title of the test, so a ref matches it.
import { decodeEntities } from '../core/html'
import { UsageError } from '../core/command'
import type { TestRef } from './ref'

export type RunStatus = 'pass' | 'fail' | 'skip'

export interface ReportEntry {
  title: string
  /** The file of the test (Playwright), or the class name (JUnit). */
  file: string
  status: RunStatus
  ms: number
  message?: string
  /** The absolute path of the video of the test. Only Playwright gives one. */
  video?: string
}

interface PwResult {
  status: string
  duration: number
  error?: { message?: string }
  attachments?: { name: string; path?: string }[]
}
interface PwSpec {
  title: string
  file: string
  tests: { results: PwResult[] }[]
}
interface PwSuite {
  specs?: PwSpec[]
  suites?: PwSuite[]
}

// eslint-free ANSI color codes in an error message of Playwright.
const ANSI = new RegExp(String.fromCharCode(27) + '\\[[0-9;]*m', 'g')

function pwStatus(s: string): RunStatus {
  if (s === 'passed') return 'pass'
  return s === 'skipped' ? 'skip' : 'fail'
}

/** The rank of a status: the worst result of the projects of a test is its result. */
const RANK: Record<RunStatus, number> = { skip: 0, pass: 1, fail: 2 }

/** One result: the last try of a test in one project. A test that did not start is skipped. */
function pwResult(t: { results: PwResult[] }): Omit<ReportEntry, 'title' | 'file'> {
  const r = t.results.at(-1)
  if (!r) return { status: 'skip', ms: 0 }
  const video = r.attachments?.find(a => a.name === 'video' && a.path)?.path
  const message = r.error?.message?.replace(ANSI, '')
  return {
    status: pwStatus(r.status),
    ms: r.duration,
    ...(message && r.status !== 'passed' ? { message } : {}),
    ...(video ? { video } : {}),
  }
}

/** One entry for each test: Playwright gives one item for each project, such as each browser. */
function pwEntries(suite: PwSuite): ReportEntry[] {
  const own = (suite.specs ?? []).map(spec => {
    const results = spec.tests.map(pwResult)
    const worst = results.reduce(
      (a, b) => (RANK[b.status] > RANK[a.status] ? b : a),
      results[0] ?? { status: 'skip' as const, ms: 0 },
    )
    const video = results.find(r => r.video)?.video
    return {
      title: spec.title,
      file: spec.file,
      ...worst,
      ms: Math.max(0, ...results.map(r => r.ms)),
      ...(video ? { video } : {}),
    }
  })
  return [...own, ...(suite.suites ?? []).flatMap(pwEntries)]
}

const attr = (tag: string, name: string) =>
  decodeEntities(new RegExp(`\\s${name}="([^"]*)"`).exec(tag)?.[1] ?? '')

function junitEntries(xml: string): ReportEntry[] {
  return [...xml.matchAll(/<testcase\b([^>]*?)(?:\/>|>([\s\S]*?)<\/testcase>)/g)].map(m => {
    const tag = m[1]!
    const body = m[2] ?? ''
    const failure = /<(failure|error)\b([^>]*)>/.exec(body)
    const status: RunStatus = failure ? 'fail' : /<skipped\b/.test(body) ? 'skip' : 'pass'
    return {
      title: attr(tag, 'name'),
      file: attr(tag, 'file') || attr(tag, 'classname'),
      status,
      ms: Math.round(Number(attr(tag, 'time') || 0) * 1000),
      ...(failure ? { message: attr(failure[0], 'message') } : {}),
    }
  })
}

/** Parses a report. A `.json` file is the Playwright JSON reporter; any other is JUnit XML. */
export function parseReport(text: string, path: string): ReportEntry[] {
  if (!path.endsWith('.json')) return junitEntries(text)
  let report: PwSuite | null
  try {
    report = JSON.parse(text) as PwSuite | null
  } catch {
    throw new UsageError(`the report ${path} is not JSON`)
  }
  return (report?.suites ?? []).flatMap(pwEntries)
}

/**
 * The source of a test file. playwright-bdd runs `<path>.feature.spec.js`, sometimes in
 * `.features-gen/`.
 */
function sourceOf(file: string): string {
  const path = file.replace(/\\/g, '/')
  const gen = /^(?:.*\/)?\.features-gen\/(.*)$/.exec(path)?.[1] ?? path
  return gen.replace(/(\.feature)\.spec\.[cm]?[jt]s$/, '$1')
}

/** True when one path ends with the other at a folder boundary. */
const samePath = (a: string, b: string) => a === b || a.endsWith(`/${b}`) || b.endsWith(`/${a}`)

// shortcut: a runner that joins the suite and the title with another mark (not ' > ', ' › ', ': ',
// ' | ' or ' - ') needs the full title in the ref.
const SEPARATORS = [' > ', ' › ', ': ', ' | ', ' - ']
/** The marks of a describe path in a title: `Holds › Place a hold`. */
const PATHS = [' › ', ' > ']

/**
 * The entry of the test that `ref` names. A title matches when it is the name, the suite name (the
 * JUnit class name) and a mark and the name, or a describe path that ends in the name. A hit in the
 * file of the ref comes first. Undefined: no test of that name ran in the file of the ref.
 *
 * @throws UsageError when two tests match and the file does not decide.
 */
export function matchRef(entries: ReportEntry[], ref: TestRef): ReportEntry | undefined {
  const hits = entries.filter(
    e =>
      e.title === ref.name ||
      SEPARATORS.some(s => e.title === e.file + s + ref.name) ||
      PATHS.some(s => e.title.endsWith(s + ref.name)),
  )
  const inFile = hits.filter(e => samePath(sourceOf(e.file), ref.path))
  if (inFile.length === 1) return inFile[0]
  if (inFile.length > 1 || (!inFile.length && hits.length > 1))
    throw new UsageError(
      `${inFile.length || hits.length} tests in the report have the name "${ref.name}": give each test its own name`,
    )
  // A JUnit class name is not a file: one hit with no file is the test.
  const hit = hits[0]
  return hit && !/\.[cm]?[jt]sx?$|\.feature$|\.g[jt]s$/.test(sourceOf(hit.file)) ? hit : undefined
}
