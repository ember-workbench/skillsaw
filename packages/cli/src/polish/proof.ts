// The proof of a finding of a polish round: the command that shows the failure and what it
// printed, or why no run can show it. `procedures/finding-proof.md` gives the method. No I/O here.
import { redactText } from '../bug/media'
import { escapeTablePipes } from '../markdown/core'
import { text } from '../quality/report-types'
import { isGuidePass, type RoundFinding } from './record'

/** A run that shows the failure, or the reason why there is no run. */
export type Proof = { command: string; output: string } | { unproven: string }

const MAX_LINES = 10
const MAX_CHARS = 1000

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isRun = (p: Record<string, unknown>) =>
  text(p.command) && text(p.output) && p.unproven === undefined
const isUnproven = (p: Record<string, unknown>) =>
  text(p.unproven) && p.command === undefined && p.output === undefined

/** True for one complete form of a proof. */
export const goodProof = (p: unknown): p is Proof => isObject(p) && (isRun(p) || isUnproven(p))

/** True when the command is one line, and the output is the short part that shows the failure. */
export function shortProof(p: Proof): boolean {
  if ('unproven' in p) return true
  const { command, output } = p
  return (
    !/[\r\n]/.test(command.trim()) &&
    output.trim().split('\n').length <= MAX_LINES &&
    output.length <= MAX_CHARS
  )
}

/**
 * The passes whose serious findings say that code fails. A tool measures a finding of the
 * code-quality pass, and a simplify finding is not a defect, so these two need no run.
 */
const CLAIMS_A_FAILURE = ['Code review', 'Security review']
const needsProof = (f: RoundFinding) =>
  f.severity !== 'Nit' && (CLAIMS_A_FAILURE.includes(f.pass) || isGuidePass(f.pass))

/** One problem for each Critical or Important finding of a review that has no proof. */
export function missingProofs(findings: RoundFinding[]): string[] {
  return findings.flatMap((f, i) => {
    if (f.proof !== undefined || !needsProof(f)) return []
    const a = f.severity === 'Important' ? 'an' : 'a'
    return [
      `finding ${i + 1} (${f.file}): ${a} ${f.severity} finding needs "proof": the "command" that shows the failure and its "output", or "unproven" with the reason`,
    ]
  })
}

const clean = (s: string) => redactText(s.trim()).text

/** A fence that is longer than each run of backticks in the text. */
function fence(s: string): string {
  const longest = Math.max(0, ...[...s.matchAll(/`+/g)].map(m => m[0].length))
  return '`'.repeat(Math.max(3, longest + 1))
}

/** The proof in the comment of a finding, or '' with no proof. */
export function proofText({ proof }: RoundFinding): string {
  if (!proof) return ''
  if ('unproven' in proof) return `**Unproven** ${proof.unproven.trim()}`
  const block = `$ ${clean(proof.command)}\n${clean(proof.output)}`
  const mark = fence(block)
  return `**Proof**\n\n${mark}console\n${block}\n${mark}`
}

const code = (s: string) => `\`${clean(s).replace(/`/g, "'").replace(/\s+/g, ' ')}\``

/** The proof as one line: "Proof: `command`: `output`" or "Unproven: reason", or '' with no proof. */
export function proofLine({ proof }: RoundFinding): string {
  if (!proof) return ''
  if ('unproven' in proof) return `Unproven: ${proof.unproven.trim()}`
  return `Proof: ${code(proof.command)}: ${code(proof.output)}`
}

/** `proofLine` for a cell of a markdown table. */
export const proofCell = (f: RoundFinding) => escapeTablePipes(proofLine(f).replace(/\r?\n/g, ' '))
