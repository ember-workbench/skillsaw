// `review merge` and `review progress`: read response files and write `responses.json`.
// Who wrote a file decides what it can say:
//   - `responses/*.json` come from reviewers (the owner copies them from a branch or a mail). Each
//     record is a typed name, `name:<name>`. A file there cannot give a claude.ai user id.
//   - The files that the agent gives on the command line: a downloaded record, a list of them, or
//     an export of the claude.ai `responses` collection, `[{ id, data: { role, rounds } }]`. The
//     reviewer of an export document is its document id, which the db rules verify.
//   - `--snapshot`: the `results/all` document that the owner page writes at the close. Only the
//     owner and the editors can write it, so its records keep their ids.
import { existsSync, mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, relative, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { buildReview } from './build'
import {
  cleanRecord,
  latest,
  ROLES,
  timeOk,
  type Answer,
  type ResponseRecord,
  type Review,
} from './core'
import { readResponses, readReview, reviewId, writeResponses } from './review'

type Obj = Record<string, unknown>
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v)

/** reviewer: a file of `responses/`. agent: a file that the agent gives to the command. */
export type Channel = 'reviewer' | 'agent'

export interface MergeOptions {
  /** Response or export files of the agent, relative to the repo root. */
  files?: string[]
  /** The `results/all` document of the claude.ai page, written at the close. */
  snapshot?: string
  /** The close time. Default: `closedAt` of the snapshot. */
  closedAt?: string
  /** Merge while a round is open. */
  forceOpen?: boolean
  /** Write "Reviewer 1…n" in place of ids and names. */
  anonymous?: boolean
}

const MAX_BYTES = 2 * 1024 * 1024
const MAX_DEPTH = 4
const DOC_ID = /^[A-Za-z0-9_-]+$/
const USER_ID = /^u_[A-Za-z0-9]{6,}$/
const FILE_NAME = /^[a-z0-9-]+\.json$/

/** One thing in the input that can be a record. `doc` is set for an export document. */
type Cand = { doc?: string; body: unknown }

/** Each thing in the input that can be a record, before the checks. */
function candidates(input: unknown, depth: number): Cand[] | undefined {
  if (depth > MAX_DEPTH) return undefined
  if (Array.isArray(input)) return input.flatMap(i => candidates(i, depth + 1) ?? [{ body: i }])
  return isObj(input) ? objectCandidates(input, depth) : undefined
}

/** The records of one object: a list under a known key, an export document, or one record. */
function objectCandidates(input: Obj, depth: number): Cand[] | undefined {
  for (const key of ['docs', 'documents', 'items', 'records']) {
    if (Array.isArray(input[key])) return candidates(input[key], depth + 1)
  }
  const doc = [input.id ?? input.doc_id].find(id => typeof id === 'string') ?? ''
  if (isObj(input.data)) return [{ doc, body: input.data }]
  if (isObj(input.rounds)) return [{ doc, body: input }]
  return 'answers' in input && 'round' in input ? [{ body: input }] : undefined
}

const text = (v: unknown): string => (typeof v === 'string' ? v : '')

/** Why the parts of a record are not good, or ''. */
function partsProblem(c: Obj): string {
  if (!ROLES.includes(String(c.role)))
    return `the role "${String(c.role)}" is not one of ${ROLES.join(', ')}`
  if (!Number.isInteger(c.round) || (c.round as number) < 1) return 'the round must be 1 or more'
  return isObj(c.answers) ? '' : 'the record has no answers'
}

/** The checks of the form of a record. The caller gives `reviewer` and `signedIn`. */
function toRecord(c: Obj): ResponseRecord | string {
  const reviewer = text(c.reviewer).trim()
  if (!reviewer) return 'a record has no reviewer'
  const problem = partsProblem(c)
  if (problem) return `${reviewer}: ${problem}`
  return {
    reviewer,
    role: String(c.role),
    round: c.round as number,
    answers: c.answers as Record<string, Answer>,
    updated: text(c.updated),
  }
}

/** A record of a response file: always a typed name, never a signed-in reviewer. */
function typedRecord(c: Obj): ResponseRecord | string {
  if (c.signedIn === true)
    return `${String(c.reviewer)}: a response file cannot give signedIn: true; a signed-in reviewer comes only from the claude.ai export`
  const name = text(c.reviewer)
    .replace(/^\s*name:/, '')
    .trim()
  if (USER_ID.test(name))
    return `${name}: a response file cannot give a claude.ai user id as the reviewer; it is skipped`
  const r = toRecord({ ...c, reviewer: name && `name:${name}` })
  return typeof r === 'string' ? r : { ...r, signedIn: false }
}

/** The records of one export document, one for each round. The reviewer is the document id. */
function docRecords(id: string | undefined, d: Obj): (ResponseRecord | string)[] {
  if (!id || !DOC_ID.test(id))
    return [
      'an export document has no document id: write each document as { "id": "<doc id>", "data": { … } }; it is skipped',
    ]
  const said =
    d.reviewer !== undefined && d.reviewer !== id
      ? [
          `${id}: the document says the reviewer is "${String(d.reviewer)}"; the document id is used`,
        ]
      : []
  const rounds = Object.entries(isObj(d.rounds) ? d.rounds : {}).map(([n, r]) => {
    const round = isObj(r) ? r : {}
    const rec = toRecord({ ...round, reviewer: id, role: d.role, round: Number(n) })
    return typeof rec === 'string' ? rec : { ...rec, signedIn: true }
  })
  return [...said, ...rounds]
}

function fromCandidate(c: Cand, o: { id?: string; channel: Channel }): (ResponseRecord | string)[] {
  if (!isObj(c.body)) return ['a list item is not an object']
  if ('doc' in c) {
    return o.channel === 'agent'
      ? docRecords(c.doc, c.body)
      : [
          'an export document is accepted only from a file that the agent gives to `review merge`, not from responses/; it is skipped',
        ]
  }
  const review = text(c.body.review)
  if (o.id && review !== o.id && typeof c.body.review === 'string')
    return [`${String(c.body.reviewer)}: the record is for the review "${review}"; it is skipped`]
  return [typedRecord(c.body)]
}

/** The records of one parsed response file, and a warning for each part that is not a record. */
export function normalize(
  input: unknown,
  o: { id?: string; channel: Channel } = { channel: 'agent' },
): { records: ResponseRecord[]; warnings: string[] } {
  const found = candidates(input, 0)
  if (!found)
    return {
      records: [],
      warnings: ['the file is not a response file, a list of them or a responses export'],
    }
  const records: ResponseRecord[] = []
  const warnings: string[] = []
  for (const r of found.flatMap(c => fromCandidate(c, o))) {
    if (typeof r === 'string') warnings.push(r)
    else records.push(r)
  }
  return { records, warnings }
}

function readJsonFile(root: string, path: string): unknown {
  if (statSync(path).size > MAX_BYTES)
    throw new UsageError(`${relative(root, path)} is larger than 2 MB; it is not a response file`)
  try {
    return JSON.parse(readFileSync(path, 'utf8'))
  } catch (e) {
    throw new UsageError(`${relative(root, path)} is not valid JSON: ${(e as Error).message}`)
  }
}

/** The response files of `<dir>/responses/`. */
export function responseFiles(dir: string): string[] {
  const folder = join(dir, 'responses')
  if (!existsSync(folder)) return []
  return readdirSync(folder)
    .filter(n => n.endsWith('.json'))
    .sort()
    .map(n => join(folder, n))
}

interface Input {
  file: string
  records: ResponseRecord[]
}

/** Reads the files of `responses/` and the files of the agent. */
function readInputs(root: string, dir: string, files: string[], warnings: string[]): Input[] {
  const id = reviewId(dir)
  const own = responseFiles(dir).filter(p => {
    const ok = FILE_NAME.test(basename(p))
    if (!ok)
      warnings.push(
        `${basename(p)}: the file name must be a reviewer slug (a-z, 0-9 and hyphens) and .json; the file is skipped`,
      )
    return ok
  })
  const given = files.map(f => resolve(root, f))
  const read = (path: string, channel: Channel): Input => {
    const out = normalize(readJsonFile(root, path), { id, channel })
    warnings.push(...out.warnings.map(w => `${basename(path)}: ${w}`))
    return { file: basename(path), records: out.records }
  }
  return [...own.map(p => read(p, 'reviewer')), ...given.map(p => read(p, 'agent'))]
}

/** A warning for each typed reviewer that two files or more give. The newest record still wins. */
function sameReviewer(inputs: Input[], warnings: string[]): void {
  const files = new Map<string, Set<string>>()
  for (const { file, records } of inputs) {
    for (const r of records.filter(x => !x.signedIn)) {
      files.set(r.reviewer, (files.get(r.reviewer) ?? new Set()).add(file))
    }
  }
  for (const [reviewer, set] of files) {
    if (set.size > 1)
      warnings.push(
        `${reviewer} is in ${set.size} files (${[...set].join(', ')}): make sure that it is one person; the newest record wins`,
      )
  }
}

/** The records and the close time of a `results/all` snapshot. */
function readSnapshot(
  root: string,
  path: string,
  warnings: string[],
): { records: ResponseRecord[]; closedAt?: string } {
  const value = readJsonFile(root, resolve(root, path))
  if (!isObj(value) || !Array.isArray(value.records))
    throw new UsageError(`${path} is not a results/all snapshot: it needs a "records" list`)
  const records: ResponseRecord[] = []
  for (const c of value.records) {
    const r = snapshotRecord(c)
    if (typeof r === 'string') warnings.push(`${basename(path)}: ${r}`)
    else records.push(r)
  }
  const { closedAt } = value
  return { records, closedAt: typeof closedAt === 'string' ? closedAt : undefined }
}

/** One record of a snapshot. It keeps its `signedIn`: only the owner and the editors write it. */
function snapshotRecord(c: unknown): ResponseRecord | string {
  if (!isObj(c)) return 'a snapshot record is not an object'
  const r = toRecord(c)
  return typeof r === 'string' || c.signedIn !== true ? r : { ...r, signedIn: true }
}

/** Drops each export record that is not from before the close: a reviewer can write after it. */
function beforeClose(records: ResponseRecord[], closedAt: string | undefined, warnings: string[]) {
  if (closedAt === undefined) return records
  if (!timeOk(closedAt, Infinity))
    throw new UsageError(`the close time "${closedAt}" is not an ISO time`)
  const closed = Date.parse(closedAt)
  return records.filter(r => {
    const ok = !r.signedIn || timeOk(r.updated, closed)
    if (!ok)
      warnings.push(
        `${r.reviewer} round ${r.round}: the record is from after the close (${r.updated || 'no time'}); it is dropped`,
      )
    return ok
  })
}

/** Each record with only its valid answers. A record of an unknown role is dropped. */
function cleanAll(review: Review, records: ResponseRecord[], warnings: string[]): ResponseRecord[] {
  const now = Date.now()
  return records.flatMap(r => {
    const { record, dropped } = cleanRecord(review, r, now)
    const what = record ? 'the answer is dropped' : 'the record is dropped'
    warnings.push(...dropped.map(d => `${r.reviewer}: ${d}; ${what}`))
    return record ? [record] : []
  })
}

/** All records: `responses.json`, the snapshot and the files, checked. Writes nothing. */
function collect(root: string, dir: string, review: Review, o: MergeOptions) {
  const warnings: string[] = []
  const inputs = readInputs(root, dir, o.files ?? [], warnings)
  sameReviewer(inputs, warnings)
  const snap = o.snapshot ? readSnapshot(root, o.snapshot, warnings) : undefined
  const incoming = beforeClose(
    inputs.flatMap(i => i.records),
    o.closedAt ?? snap?.closedAt,
    warnings,
  )
  const all = [...(readResponses(dir) ?? []), ...(snap?.records ?? []), ...incoming]
  const read = inputs.length + (snap ? 1 : 0)
  return { records: cleanAll(review, all, warnings), warnings, read }
}

const ANON = /^Reviewer (\d+)$/

/**
 * Replaces each id and name with "Reviewer <n>". The map from the reviewers to the numbers is in
 * `.skillsaw/private/`, which has a `.gitignore` of its own, so it never goes into git.
 */
function anonymize(root: string, dir: string, records: ResponseRecord[]): ResponseRecord[] {
  const priv = join(root, '.skillsaw', 'private')
  const file = join(priv, 'design-review', `${reviewId(dir)}.json`)
  const map = new Map<string, string>(
    existsSync(file)
      ? Object.entries(JSON.parse(readFileSync(file, 'utf8')) as Obj).map(([k, v]) => [
          k,
          String(v),
        ])
      : [],
  )
  const numbers = [...map.values(), ...records.map(r => r.reviewer)].map(n =>
    Number(ANON.exec(n)?.[1] ?? 0),
  )
  let next = Math.max(0, ...numbers)
  const out = records.map(r => {
    if (ANON.test(r.reviewer)) return r
    if (!map.has(r.reviewer)) map.set(r.reviewer, `Reviewer ${++next}`)
    return { ...r, reviewer: map.get(r.reviewer)! }
  })
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(join(priv, '.gitignore'), '*\n')
  writeFileSync(file, JSON.stringify(Object.fromEntries(map), null, 2) + '\n')
  return out
}

const OPEN =
  'the review is open: `review merge` writes the answers of the open round into responses.json, which anyone with access to the repo can read. Use `review progress` while it is open, or close the review first. --force-open merges anyway.'

/**
 * Merges `responses.json`, the files of `responses/`, `files` and the snapshot into
 * `responses.json`: the newest record of each reviewer and round wins. Builds the page again.
 */
export function mergeResponses(
  root: string,
  dir: string,
  o: MergeOptions = {},
): { records: ResponseRecord[]; warnings: string[]; read: number } {
  const review = readReview(dir)
  if (review.status === 'open' && !o.forceOpen) throw new UsageError(OPEN)
  const c = collect(root, dir, review, o)
  const named = o.anonymous || review.anonymousInRepo ? anonymize(root, dir, c.records) : c.records
  const { records, replaced } = latest(named)
  for (const r of replaced) {
    c.warnings.push(
      `${r.reviewer} round ${r.round}: the newer answers replace ${r.steps.join(', ')}`,
    )
  }
  writeResponses(dir, records)
  buildReview(root, dir)
  return { records, warnings: c.warnings, read: c.read }
}

/** The newest records of all inputs, for the progress. Writes nothing. */
export function progressRecords(
  root: string,
  dir: string,
  files: string[],
): { review: Review; records: ResponseRecord[]; warnings: string[] } {
  const review = readReview(dir)
  const c = collect(root, dir, review, { files })
  return { review, records: latest(c.records).records, warnings: c.warnings }
}
