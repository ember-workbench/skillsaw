// `quality scan`: the checks that a scanner makes on the full repo, such as the security of the
// GitHub workflows. skillsaw runs the scanner of the machine and reads its report.
import { UsageError } from '../core/command'
import { git } from './git'
import { findTool, installHint, toolVersion, type Run } from './run'
import { parseSarif, SEVERITIES, type Finding } from './sarif'
import { loadSpec, type Check, type Spec } from './spec'

/** The findings of one check. */
export interface CheckResult extends Pick<Check, 'id' | 'name' | 'tool' | 'description' | 'fix'> {
  /** `null`: the version is not readable. */
  version: string | null
  /** The highest severity first, then by file and line. */
  findings: Finding[]
}

export interface Scan {
  schema: 1
  checks: CheckResult[]
}

/** The checks that the files of a repo need. `files`: the files that git tracks. */
export const checksFor = (spec: Spec, files: string[]): Check[] =>
  spec.checks.filter(c => files.some(f => new RegExp(c.files).test(f)))

const rank = ({ severity }: Finding) => SEVERITIES.indexOf(severity)

/** The highest severity first, then by file and line. */
function inOrder(a: Finding, b: Finding): number {
  const files = (a.file ?? '').localeCompare(b.file ?? '')
  return rank(a) - rank(b) || files || (a.line ?? 0) - (b.line ?? 0)
}

/**
 * Runs one check.
 *
 * @throws UsageError when the scanner is absent, or when it gives no complete report. A check that
 * did not run must not show zero findings.
 */
function runCheck(spec: Spec, root: string, run: Run, check: Check): CheckResult {
  const { id, name, tool, description, fix, args } = check
  const bin = findTool(spec, tool, root, run)
  if (!bin)
    throw new UsageError(
      `${tool} is not here, so ${id} did not run. Install: ${installHint(spec.tools[tool]!, run, root)}`,
    )
  const printed = run(bin, args, { cwd: root })
  const findings = printed?.code === 0 ? parseSarif(printed.stdout, root) : undefined
  if (!findings)
    throw new UsageError(
      `${tool} gave no report that skillsaw can read, so ${id} did not run. Run it to see the cause: ${[tool, ...args].join(' ')}`,
    )
  return {
    id,
    name,
    tool,
    version: toolVersion(spec, tool, bin, { cwd: root, run }),
    description,
    fix,
    findings: findings.sort(inOrder),
  }
}

/** The findings of each check that the repo needs. */
export function scan(root: string, run: Run): Scan {
  const spec = loadSpec()
  const tracked = (git(run, root, 'ls-files', '-z') ?? '').split('\0').filter(Boolean)
  return { schema: 1, checks: checksFor(spec, tracked).map(c => runCheck(spec, root, run, c)) }
}

const placeOf = ({ file, line }: Finding) =>
  file === null ? '(no file)' : line === null ? file : `${file}:${line}`

/** The count of the findings, and the count of each severity. */
function countOf(findings: Finding[]): string {
  if (!findings.length) return 'no findings'
  const parts = SEVERITIES.map(s => [findings.filter(f => f.severity === s).length, s] as const)
  const each = parts.filter(([n]) => n).map(([n, s]) => `${n} ${s}`)
  return `${findings.length} finding${findings.length > 1 ? 's' : ''} (${each.join(', ')})`
}

function checkLines({ id, name, tool, version, fix, findings }: CheckResult): string[] {
  const scanner = version ? `${tool} ${version}` : tool
  return [
    `${id}  ${name} (${scanner}): ${countOf(findings)}`,
    ...findings.map(
      f => `  ${f.severity.padEnd(8)}  ${placeOf(f)} ${f.rule}: ${f.message.replace(/\s+/g, ' ')}`,
    ),
    ...(findings.length ? [`  Fix: ${fix}`] : []),
  ]
}

/** The result of a scan as text. */
export const scanLines = ({ checks }: Scan): string[] =>
  checks.length ? checks.flatMap(checkLines) : ['No file of this repo needs a check.']
