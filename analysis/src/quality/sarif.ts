// Reads SARIF 2.1.0, the report format that the scanners share: zizmor, OSV-Scanner, CodeQL and
// Semgrep can write it. One reader thus serves each scanner.
import { isAbsolute, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

export const SEVERITIES = ['critical', 'high', 'medium', 'low'] as const
export type Severity = (typeof SEVERITIES)[number]

/** One finding of a scanner. */
export interface Finding {
  rule: string
  severity: Severity
  /** The path from the root of the repo. An absolute path: outside the repo. `null`: no file. */
  file: string | null
  /** `null`: the finding is on the full file. */
  line: number | null
  message: string
}

// The output of a tool has no types here: `parseSarif` runs each reader in a try block.
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- as the line above says
type Json = Record<string, any>

const LEVEL: Record<string, Severity> = { error: 'high', warning: 'medium' }

/** The scores of a security rule, as GitHub reads them. */
function ofScore(score: unknown): Severity | undefined {
  const n = Number.parseFloat(String(score))
  if (Number.isNaN(n)) return undefined
  if (n >= 9) return 'critical'
  if (n >= 7) return 'high'
  return n >= 4 ? 'medium' : 'low'
}

/** The severity: the score of the rule, else the level of the finding, else the level of the rule. */
function severityOf(result: Json, rule: Json): Severity {
  const level = result.level ?? rule.defaultConfiguration?.level ?? 'warning'
  return ofScore(rule.properties?.['security-severity']) ?? LEVEL[level] ?? 'low'
}

/** The path of a finding, from the root of the repo when the file is in it. */
function pathOf(root: string, uri: string): string {
  const path = uri.startsWith('file://') ? fileURLToPath(uri) : decodeURIComponent(uri)
  if (!isAbsolute(path)) return path.replace(/^\.\//, '')
  const inRepo = relative(root, path)
  return inRepo.startsWith('..') ? path : inRepo.split(sep).join('/')
}

/** A finding that the tool or the code suppressed is not open. A rejected request leaves it open. */
const isOpen = ({ kind = 'fail', suppressions = [] }: Json) =>
  kind === 'fail' && !(suppressions as Json[]).some(s => (s.status ?? 'accepted') === 'accepted')

/** The rules of a run: of the tool and of its extensions. */
function rulesOf({ tool }: Json): { byId: Map<string, Json>; ofDriver: Json[] } {
  const ofDriver = (tool.driver.rules ?? []) as Json[]
  const parts = (tool.extensions ?? []) as Json[]
  const all = [...parts.flatMap(p => (p.rules ?? []) as Json[]), ...ofDriver]
  return { byId: new Map(all.map(r => [r.id as string, r])), ofDriver }
}

function findingsOf(root: string, run: Json): Finding[] {
  const { byId, ofDriver } = rulesOf(run)
  return (run.results as Json[]).filter(isOpen).map(result => {
    const id = (result.ruleId ?? result.rule?.id) as string | undefined
    const rule = (id === undefined ? ofDriver[result.ruleIndex] : byId.get(id)) ?? {}
    const place = result.locations?.[0]?.physicalLocation
    const uri = place?.artifactLocation?.uri as string | undefined
    return {
      rule: id ?? rule.id ?? 'unknown',
      severity: severityOf(result, rule),
      file: uri === undefined ? null : pathOf(root, uri),
      line: place?.region?.startLine ?? null,
      message: String(result.message?.text ?? ''),
    }
  })
}

/** True when the tool ended its run, and gave a list of results. The list can be empty. */
const isComplete = ({ results, invocations = [] }: Json) =>
  Array.isArray(results) && !(invocations as Json[]).some(i => i.executionSuccessful === false)

/**
 * The open findings of a report. `undefined`: the report is not readable or not complete. That is
 * never the same as no findings.
 */
export function parseSarif(text: string, root: string): Finding[] | undefined {
  try {
    const { version, runs } = JSON.parse(text) as Json
    if (version !== '2.1.0' || !(runs as Json[]).length || !(runs as Json[]).every(isComplete))
      return undefined
    return (runs as Json[]).flatMap(run => findingsOf(root, run))
  } catch {
    return undefined
  }
}
