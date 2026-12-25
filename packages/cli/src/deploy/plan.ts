// The `deploy` key of .skillsaw/config.json: the shared checklists, the targets and the record
// commands. This file reads and checks the key, and has the pure rules of a deploy. run.ts runs it.
import { readFileSync } from 'node:fs'
import { isAbsolute, join, normalize } from 'node:path'
import { UsageError } from '../core/command'
import { matchesAny } from '../ladder/glob'
import { RUNGS, isRung, rank, type Rung } from '../ladder/ladder'
import { parseChecklistFile } from './checklist-file'

/** One item of a checklist, or one deploy step. It has a command (`run`) or a question (`ask`). */
export interface Item {
  id: string
  title: string
  /** A shell command. Exit code 0: the item is done. */
  run?: string
  /** A question for a person: done, no or na. */
  ask?: string
  /** Default true: the stage stops while the item is not done. */
  blocking?: boolean
  /** Only on the computer of a person: `--ci` skips it. */
  local?: boolean
  /** The item applies only for this rung and up, or when a file or a command triggers it. */
  when?: { rung?: Rung; paths?: string[]; run?: string }
  /** Run the command again: `times` in all, `every` seconds apart. */
  retry?: { times?: number; every?: number }
  /** The page of the API or the tool that the command uses. */
  docs?: string
}

export interface Checklists {
  deploy?: Item[]
  release?: Item[]
}

export interface Target {
  title?: string
  /** Globs of the files of the target. Default: the paths of the checklist file, or `**`. */
  paths?: string[]
  /** A shell command that prints the commit of the last deploy. */
  since?: string
  vars?: Record<string, string>
  checklist?: Checklists
  steps?: Item[]
  /** Replaces `deploy.record` for this target. `[]`: no record. */
  record?: string[]
  /** A release checklist file, for example `.skillsaw/release-checklists/web.md`. */
  checklistFile?: string
}

export interface DeployConfig {
  /** The GitHub login of the person who can accept a blocking item that is not done. */
  owner?: string
  /** owner/name on GitHub. Default: from the origin remote. */
  repo?: string
  /** A JSON file with a `version` key, or a text file with the version. */
  version?: string
  vars?: Record<string, string>
  checklist?: Checklists
  /** Shell commands that record the deploy after the release checklist is done. */
  record?: string[]
  targets: Record<string, Target>
}

export type State = 'done' | 'not done' | 'no answer' | 'n/a' | 'accepted'

export interface Result {
  item: Item
  state: State
  detail: string
}

const KEY = '.skillsaw/config.json: deploy'

function fail(key: string, why: string): never {
  throw new UsageError(`${KEY}${key} ${why}`)
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isTextList = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(x => typeof x === 'string')

function readVars(value: unknown, key: string): Record<string, string> | undefined {
  if (value === undefined) return undefined
  if (!isObject(value) || !Object.values(value).every(v => typeof v === 'string'))
    fail(key, 'must be an object of text values')
  return value as Record<string, string>
}

function readWhen(value: unknown, key: string): Item['when'] {
  if (value === undefined) return undefined
  if (!isObject(value)) fail(key, 'must be an object')
  if (value.rung !== undefined && !isRung(value.rung))
    fail(`${key}.rung`, `must be one of ${RUNGS.join(', ')}`)
  if (value.paths !== undefined && !isTextList(value.paths))
    fail(`${key}.paths`, 'must be a list of globs')
  if (value.run !== undefined && typeof value.run !== 'string') fail(`${key}.run`, 'must be text')
  return value as Item['when']
}

function readItem(value: unknown, key: string): Item {
  if (!isObject(value)) fail(key, 'must be an object')
  if (typeof value.id !== 'string' || !/^[\w.-]+$/.test(value.id))
    fail(`${key}.id`, 'must be a word with letters, digits and hyphens')
  if (typeof value.title !== 'string') fail(`${key}.title`, 'must be text')
  const run = value.run
  const ask = value.ask
  if ((typeof run === 'string') === (typeof ask === 'string'))
    fail(key, 'must have one of run or ask, as text')
  for (const k of ['blocking', 'local'] as const)
    if (value[k] !== undefined && typeof value[k] !== 'boolean')
      fail(`${key}.${k}`, 'must be true or false')
  const retry = value.retry
  if (
    retry !== undefined &&
    (!isObject(retry) || !Object.values(retry).every(v => typeof v === 'number' && v >= 0))
  )
    fail(`${key}.retry`, 'must be an object with the numbers times and every')
  readWhen(value.when, `${key}.when`)
  return value as unknown as Item
}

function readItems(value: unknown, key: string): Item[] | undefined {
  if (value === undefined) return undefined
  if (!Array.isArray(value)) fail(key, 'must be a list of items')
  return value.map((v, i) => readItem(v, `${key}[${i}]`))
}

function readChecklists(value: unknown, key: string): Checklists | undefined {
  if (value === undefined) return undefined
  if (!isObject(value)) fail(key, 'must be an object with deploy and release')
  return {
    deploy: readItems(value.deploy, `${key}.deploy`),
    release: readItems(value.release, `${key}.release`),
  }
}

function readRecord(value: unknown, key: string): string[] | undefined {
  if (value !== undefined && !isTextList(value)) fail(key, 'must be a list of commands')
  return value as string[] | undefined
}

/** A repo path that stays in the repo. */
function inside(key: string, path: string): string {
  const n = normalize(path)
  if (isAbsolute(path) || n === '..' || n.startsWith('../')) fail(key, 'must be a path in the repo')
  return path
}

function readTarget(value: unknown, key: string): Target {
  if (!isObject(value)) fail(key, 'must be an object')
  const t = value
  if (t.title !== undefined && typeof t.title !== 'string') fail(`${key}.title`, 'must be text')
  if (t.paths !== undefined && !isTextList(t.paths)) fail(`${key}.paths`, 'must be a list of globs')
  if (t.since !== undefined && typeof t.since !== 'string')
    fail(`${key}.since`, 'must be a command')
  if (t.checklistFile !== undefined) {
    if (typeof t.checklistFile !== 'string') fail(`${key}.checklistFile`, 'must be a path')
    inside(`${key}.checklistFile`, t.checklistFile)
  }
  return {
    ...(t as Target),
    vars: readVars(t.vars, `${key}.vars`),
    checklist: readChecklists(t.checklist, `${key}.checklist`),
    steps: readItems(t.steps, `${key}.steps`),
    record: readRecord(t.record, `${key}.record`),
  }
}

/** Reads and checks the `deploy` key. Throws a `UsageError` that names the bad key. */
export function readDeploy(value: unknown): DeployConfig {
  if (value === undefined)
    throw new UsageError(
      '.skillsaw/config.json has no deploy key. Run `skillsaw deploy init` to write a starter.',
    )
  if (!isObject(value)) fail('', 'must be an object')
  for (const k of ['owner', 'repo', 'version'] as const)
    if (value[k] !== undefined && typeof value[k] !== 'string') fail(`.${k}`, 'must be text')
  if (typeof value.repo === 'string' && !/^[\w.-]+\/[\w.-]+$/.test(value.repo))
    fail('.repo', 'must be owner/name')
  if (typeof value.version === 'string') inside('.version', value.version)
  if (!isObject(value.targets) || !Object.keys(value.targets).length)
    fail('.targets', 'must have at least one target')
  const targets: Record<string, Target> = {}
  for (const [name, t] of Object.entries(value.targets)) {
    if (!/^[\w.-]+$/.test(name))
      fail(`.targets.${name}`, 'must have a name of letters, digits and hyphens')
    targets[name] = readTarget(t, `.targets.${name}`)
  }
  return {
    ...(value as unknown as DeployConfig),
    vars: readVars(value.vars, '.vars'),
    checklist: readChecklists(value.checklist, '.checklist'),
    record: readRecord(value.record, '.record'),
    targets,
  }
}

/** The stages of one target, with the items of its checklist file. */
export interface Plan {
  name: string
  target: Target
  paths: string[]
  deploy: Item[]
  steps: Item[]
  release: Item[]
  record: string[]
}

function uniqueIds(items: Item[], stage: string, name: string): Item[] {
  const ids = items.map(i => i.id)
  const twice = ids.find((id, i) => ids.indexOf(id) !== i)
  if (twice)
    throw new UsageError(`the ${stage} of the target ${name} has the id ${twice} two times`)
  return items
}

/** The deploy checklist, the steps, the release checklist and the record of one target. */
export function planFor(config: DeployConfig, name: string, root: string): Plan {
  // An own key only: a name such as `constructor` is in each object.
  const target = Object.hasOwn(config.targets, name) ? config.targets[name] : undefined
  if (!target) {
    const names = Object.keys(config.targets).join(', ')
    throw new UsageError(`deploy has no target ${name}; the targets are ${names}`)
  }
  let file: ReturnType<typeof parseChecklistFile> | undefined
  if (target.checklistFile) {
    let text: string
    try {
      text = readFileSync(join(root, target.checklistFile), 'utf8')
    } catch {
      throw new UsageError(`cannot read the checklist file ${target.checklistFile} of ${name}`)
    }
    file = parseChecklistFile(text, target.checklistFile)
  }
  return {
    name,
    target,
    paths: target.paths ?? (file?.paths.length ? file.paths : ['**']),
    deploy: uniqueIds(
      [
        ...(config.checklist?.deploy ?? []),
        ...(target.checklist?.deploy ?? []),
        ...(file?.deploy ?? []),
      ],
      'deploy checklist',
      name,
    ),
    steps: uniqueIds([...(file?.steps ?? []), ...(target.steps ?? [])], 'steps', name),
    release: uniqueIds(
      [
        ...(config.checklist?.release ?? []),
        ...(target.checklist?.release ?? []),
        ...(file?.release ?? []),
      ],
      'release checklist',
      name,
    ),
    record: target.record ?? config.record ?? [],
  }
}

export interface SkipContext {
  rung: Rung
  /** The files since the last deploy. `null`: not known, so an item with `when.paths` applies. */
  changed: string[] | null
  ci: boolean
}

/**
 * Why an item does not apply, or undefined when it applies. `ran` is the result of `when.run`.
 * With `when.paths` and `when.run`, one of the two is enough.
 */
export function skipReason(item: Item, ctx: SkipContext, ran?: boolean): string | undefined {
  if (ctx.ci && item.local) return 'local only'
  const when = item.when ?? {}
  if (when.rung && rank(ctx.rung) < rank(when.rung)) return `rung ${when.rung} and up`
  const triggers: boolean[] = []
  if (when.paths)
    triggers.push(ctx.changed ? ctx.changed.some(f => matchesAny(f, when.paths!)) : true)
  if (when.run) triggers.push(ran === true)
  if (triggers.length && !triggers.some(Boolean)) return 'no change triggers it'
  return undefined
}

const PASSED: readonly State[] = ['done', 'n/a', 'accepted']

/** The blocking items that are not done. An item blocks unless it has `blocking: false`. */
export const blockers = (results: Result[]): Result[] =>
  results.filter(r => r.item.blocking !== false && !PASSED.includes(r.state))

/**
 * The rung of a deploy: the highest rung label of its pull requests. A pull request with no rung
 * label, a commit with no pull request, or no commit gives feature, so each item applies.
 * `template` is the `label` of the ladder, for example `rung:{rung}`.
 */
export function rungOf(labelSets: string[][], template = 'rung:{rung}'): Rung {
  if (!labelSets.length) return 'feature'
  const [pre = '', post = ''] = template.split('{rung}')
  const rungs = (labels: string[]) =>
    labels
      .filter(l => l.length > pre.length + post.length && l.startsWith(pre) && l.endsWith(post))
      .map(l => l.slice(pre.length, l.length - post.length))
  const top = (labels: string[]) => {
    const r = rungs(labels)
    return r.length && r.every(isRung) ? Math.max(...r.map(x => rank(x as Rung))) : RUNGS.length - 1
  }
  return RUNGS[Math.max(...labelSets.map(top))]!
}
