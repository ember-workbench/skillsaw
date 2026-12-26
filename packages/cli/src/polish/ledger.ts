// The ledger of a stack of pull requests: the JSON file that the loops of `polish-stack` share.
// It has the stack, the saved heads of each round, the contract map, the messages and the
// decisions. The agent writes the three lists; `polish stack` writes the other fields.
import { isAbsolute, normalize } from 'node:path'
import { formatProblem, lintBlocks, textBlocks } from '../prose/prose'
import { text } from '../quality/report-types'
import type { StackPr } from './stack'

export const MESSAGE_TYPES = ['finding', 'contract-change', 'restack'] as const
export const MESSAGE_STATES = ['open', 'closed', 'refused'] as const
export const DECISION_STATES = ['pending', 'approved', 'refused'] as const
/** The sender of a finding of the seam review, which is the loop of no branch. */
export const SEAM = 'seam'

/** One pull request of the stack. The list of the ledger is bottom up. */
export interface StackBranch {
  branch: string
  base: string
  pr?: number
  /** The title of the pull request, when `gh` gives it. */
  title?: string
}

/** The head of each branch at the start of a round, or with `finish` at the start of the report pass. */
export interface Wave {
  round: number
  finish?: true
  /** True: `polish stack restore` put each branch back to these heads. */
  restored?: true
  start: Record<string, string>
}

/** One thing that an upper pull request uses from a lower one. */
export interface Contract {
  id: string
  /** For example: route, response shape, event, header, error code, flag, exported function. */
  kind: string
  name: string
  /** The branch that defines it. */
  owner: string
  /** The branches that use it. Each one is above the owner. */
  users: string[]
  /** The path of its definition in the owner branch. */
  where?: string
  note?: string
  /** The rounds that changed it. */
  changed?: number[]
}

export interface Message {
  id: string
  round: number
  type: (typeof MESSAGE_TYPES)[number]
  /** The branch of the loop that sent it, or `seam` for the seam review. */
  from: string
  /** The branches that get it. */
  to: string[]
  text: string
  file?: string
  line?: number
  contract?: string
  decision?: string
  state: (typeof MESSAGE_STATES)[number]
  /** The branch with the fix of a closed finding. */
  fixedIn?: string
}

/** One answer of the user to a change that has an effect on a different pull request. */
export interface Decision {
  id: string
  round: number
  question: string
  effect: string
  /** The branches that the change has an effect on. */
  branches: string[]
  state: (typeof DECISION_STATES)[number]
}

export interface Ledger {
  version: 1
  /** The base of the bottom branch. */
  trunk: string
  /** The round that runs, or 0 before round 1. */
  round: number
  /** The round limit. */
  rounds?: number
  branches: StackBranch[]
  waves: Wave[]
  contracts: Contract[]
  messages: Message[]
  decisions: Decision[]
  /** The stack report: an https URL, or its page key in the quality folder (`quality/<folder>`). */
  report?: string
}

/** The folder of the ledger in `.skillsaw/polish/`: `stack-` and the top branch as a slug. */
export const ledgerSlug = (top: string) => `stack-${top.replace(/[^A-Za-z0-9._-]/g, '-')}`

/** The path of the ledger of a stack with the top branch `top`, from the repo root. */
export const ledgerPath = (top: string) => `.skillsaw/polish/${ledgerSlug(top)}/ledger.json`

/** A ledger of a stack before round 1. */
export function newLedger(stack: StackPr[], rounds: number | undefined): Ledger {
  return {
    version: 1,
    trunk: stack[0]!.base,
    round: 0,
    ...(rounds === undefined ? {} : { rounds }),
    branches: stack.map(p => ({
      branch: p.head,
      base: p.base,
      ...(p.number === undefined ? {} : { pr: p.number }),
      ...(p.title ? { title: p.title } : {}),
    })),
    waves: [],
    contracts: [],
    messages: [],
    decisions: [],
  }
}

type Raw = Record<string, unknown>
/** A check of one entry: the problem, or undefined. */
type Check = (e: Raw) => string | undefined

const SHA = /^[0-9a-f]{40}$/
const isObject = (v: unknown): v is Raw => typeof v === 'object' && v !== null && !Array.isArray(v)
const count = (v: unknown, min: number) => Number.isInteger(v) && (v as number) >= min
const texts = (v: unknown): v is string[] => Array.isArray(v) && v.every(text)
const inRepo = (v: unknown) => text(v) && !isAbsolute(v) && !normalize(v).startsWith('..')
const need = (key: string, ok: (v: unknown) => boolean, what: string): Check => {
  return e => (ok(e[key]) ? undefined : `"${key}" ${what}`)
}
const optional = (key: string, ok: (v: unknown) => boolean, what: string): Check => {
  return e => (e[key] === undefined || ok(e[key]) ? undefined : `"${key}" ${what}`)
}
const oneOf = (key: string, list: readonly string[]): Check =>
  need(key, v => list.includes(v as string), `must be one of ${list.join(', ')}`)

/** What a check of an entry can read of the ledger. */
interface Context {
  /** The place of each branch in the stack, bottom up. */
  place: Map<string, number>
  round: number
  contracts: Map<string, Raw>
  decisions: Map<string, Raw>
}

const inStack = (key: string, c: Context): Check => {
  return e =>
    c.place.has(e[key] as string)
      ? undefined
      : `"${key}" ${String(e[key])} is not a branch of the stack`
}
const eachInStack = (key: string, c: Context): Check => {
  return e => {
    if (!texts(e[key]) || !(e[key] as string[]).length)
      return `"${key}" must name one branch or more`
    const out = (e[key] as string[]).find(b => !c.place.has(b))
    return out === undefined ? undefined : `"${key}": ${out} is not a branch of the stack`
  }
}
const roundOf = (c: Context): Check => {
  return e =>
    count(e.round, 1) && (e.round as number) <= c.round
      ? undefined
      : `"round" must be a round of the ledger, 1 to ${c.round}`
}

const contractChecks = (c: Context): Check[] => [
  need('kind', text, 'is necessary'),
  need('name', text, 'is necessary'),
  inStack('owner', c),
  eachInStack('users', c),
  e => {
    const low = (e.users as string[]).find(u => c.place.get(u)! <= c.place.get(e.owner as string)!)
    return low === undefined
      ? undefined
      : `the user ${low} is not above the owner ${String(e.owner)}`
  },
  optional('where', inRepo, 'must be a path inside the repo'),
  optional('note', text, 'must be a text'),
  optional(
    'changed',
    v => Array.isArray(v) && v.every(n => count(n, 1)),
    'must be a list of rounds',
  ),
]

/** The checks of a finding for the owner: one owner, a file, and a fix that names its branch. */
const findingChecks = (c: Context): Check[] => [
  e =>
    (e.to as string[]).length === 1 && (e.to as string[])[0] !== e.from
      ? undefined
      : '"to" of a finding must name one branch, the owner, and "from" a different branch',
  need('file', inRepo, 'a finding needs "file"'),
  e =>
    e.state !== 'closed' || c.place.has(e.fixedIn as string)
      ? undefined
      : 'a closed finding needs "fixedIn", the branch with the fix',
]

/** The checks of a contract change: its entry, and each user of the entry in `to`. */
const changeChecks = (c: Context): Check[] => [
  e =>
    c.contracts.has(e.contract as string)
      ? undefined
      : `"contract" ${String(e.contract)} is not in the contract map`,
  e => {
    const users = c.contracts.get(e.contract as string)!.users
    const missing = (texts(users) ? users : []).filter(u => !(e.to as string[]).includes(u))
    return missing.length
      ? `"to" must name each user of ${String(e.contract)}: ${missing.join(', ')} is missing`
      : undefined
  },
]

/** A change with an effect on a different pull request needs the yes of the user (the decision). */
const decided = (c: Context): Check => {
  return e => {
    const d = e.decision === undefined ? undefined : c.decisions.get(e.decision as string)
    if (e.decision !== undefined && !d)
      return `"decision" ${String(e.decision)} is not in the decisions`
    if (d?.state === 'refused')
      return e.state === 'refused'
        ? undefined
        : `the decision ${String(e.decision)} is refused, so "state" must be refused`
    return needsYes(e) && d?.state !== 'approved'
      ? `a closed ${e.type === 'finding' ? 'finding' : 'contract change'} needs an approved decision`
      : undefined
  }
}

/** True for a message that has an effect on a different pull request, when it is closed. */
const needsYes = (e: Raw) => e.state === 'closed' && e.type !== 'restack'

const messageChecks = (c: Context): Check[] => [
  oneOf('type', MESSAGE_TYPES),
  oneOf('state', MESSAGE_STATES),
  roundOf(c),
  e =>
    e.from === SEAM || c.place.has(e.from as string)
      ? undefined
      : `"from" ${String(e.from)} is not a branch of the stack, and is not "${SEAM}"`,
  eachInStack('to', c),
  need('text', text, 'is necessary'),
  optional('line', v => count(v, 1), 'must be a line number'),
  e => {
    const checks =
      e.type === 'finding' ? findingChecks(c) : e.type === 'contract-change' ? changeChecks(c) : []
    return first(e, checks)
  },
  decided(c),
]

const decisionChecks = (c: Context): Check[] => [
  oneOf('state', DECISION_STATES),
  roundOf(c),
  need('question', text, 'is necessary'),
  need('effect', text, 'is necessary'),
  eachInStack('branches', c),
]

/** The first problem of an entry: the message of a need() check has its key, the others are whole. */
function first(e: Raw, checks: Check[]): string | undefined {
  for (const check of checks) {
    const problem = check(e)
    if (problem) return problem.replace(/^"file" (a finding needs)/, '$1')
  }
  return undefined
}

/** The problems of one list: each entry is an object with a unique ID of the form `<letter>-<n>`. */
function listProblems(name: string, letter: string, list: unknown, checks: Check[]): string[] {
  if (!Array.isArray(list)) return [`"${name}" must be a list`]
  const seen = new Set<string>()
  return list.flatMap((e: unknown, i) => {
    if (!isObject(e) || !new RegExp(`^${letter}-[1-9]\\d*$`).test(String(e.id)))
      return [`${name} ${i + 1}: "id" must have the form ${letter}-1`]
    if (seen.has(e.id as string)) return [`${name} ${e.id as string}: the ID is there two times`]
    seen.add(e.id as string)
    const problem = first(e, checks)
    return problem ? [`${name} ${e.id as string}: ${problem}`] : []
  })
}

/** The problems of the stack: one chain of branches from the trunk, bottom up. */
function branchProblems(raw: Raw): string[] {
  if (!Array.isArray(raw.branches) || !raw.branches.length)
    return ['"branches" must be a list of one branch or more']
  let below = raw.trunk
  return raw.branches.flatMap((b: unknown, i) => {
    if (!isObject(b) || !text(b.branch)) return [`branches ${i + 1}: "branch" is necessary`]
    const base = below
    below = b.branch
    const problem = b.base === base ? first(b, BRANCH_CHECKS) : baseProblem(base)
    return problem ? [`branches ${i + 1} (${b.branch}): ${problem}`] : []
  })
}

const baseProblem = (base: unknown) => `"base" must be the branch below it, ${String(base)}`

const BRANCH_CHECKS: Check[] = [
  optional('pr', v => count(v, 1), 'must be a pull request number'),
  optional('title', text, 'must be a text'),
]

function waveProblems(raw: Raw): string[] {
  if (!Array.isArray(raw.waves)) return ['"waves" must be a list']
  return raw.waves.flatMap((w: unknown, i) =>
    isObject(w) &&
    count(w.round, 1) &&
    isObject(w.start) &&
    Object.values(w.start).every(s => SHA.test(String(s)))
      ? []
      : [`waves ${i + 1}: must be {"round", "start"}, with a full SHA for each branch`],
  )
}

/** A value of `report`: an https URL with no space, or the page key of one folder of the quality folder. */
export const isReport = (v: unknown): v is string =>
  text(v) && /^(?:https:\/\/\S+|quality\/[A-Za-z0-9][A-Za-z0-9._-]*)$/.test(v)

const entries = (list: unknown) =>
  new Map((Array.isArray(list) ? list : []).filter(isObject).map(e => [String(e.id), e]))

/** The text of the ledger that people read in the stack summary, for the STE check. */
function proseProblems(raw: Raw): string[] {
  const fields = (name: string, keys: string[]) =>
    (raw[name] as Raw[]).flatMap(e =>
      keys.flatMap(k =>
        text(e[k]) ? textBlocks(`${name} ${String(e.id)} ${k}`, e[k] as string) : [],
      ),
    )
  return lintBlocks([
    ...fields('contracts', ['note']),
    ...fields('messages', ['text']),
    ...fields('decisions', ['question', 'effect']),
  ]).map(formatProblem)
}

/** The problem of each check. */
const eachProblem = (raw: Raw, checks: Check[]): string[] =>
  checks.map(check => check(raw)).filter(p => p !== undefined)

/** The problems of a ledger file, as JSON. An empty list: `raw` is a `Ledger`. */
export function ledgerProblems(raw: unknown): string[] {
  if (!isObject(raw)) return ['the ledger must be an object']
  if (raw.version !== 1) return ['"version" must be 1']
  const head = [
    ...eachProblem(raw, [
      need('trunk', text, 'is necessary'),
      need('round', v => count(v, 0), 'must be a number, 0 or more'),
      optional('rounds', v => count(v, 1), 'must be a number, 1 or more'),
    ]),
    ...branchProblems(raw),
    ...waveProblems(raw),
    ...eachProblem(raw, [
      optional('report', isReport, 'must be an https URL or a page key, quality/<folder>'),
    ]),
  ]
  if (head.length) return head
  const c: Context = {
    place: new Map((raw.branches as StackBranch[]).map((b, i) => [b.branch, i])),
    round: raw.round as number,
    contracts: entries(raw.contracts),
    decisions: entries(raw.decisions),
  }
  const lists = [
    ...listProblems('contracts', 'C', raw.contracts, contractChecks(c)),
    ...listProblems('decisions', 'D', raw.decisions, decisionChecks(c)),
    ...listProblems('messages', 'M', raw.messages, messageChecks(c)),
  ]
  return lists.length ? lists : proseProblems(raw)
}
