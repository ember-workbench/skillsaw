// The files of one design review folder: `review.json` (the source), `responses.json` (the merged
// answers, written at close) and `index.html` (built from the two).
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { inside } from '../prd/diagrams'
import type { ResponseRecord, Review, Stage, Step } from './core'

export const STATUSES = ['draft', 'open', 'closed', 'applied']
export const STATUS_TEXT: Record<string, string> = {
  draft: 'Draft',
  open: 'Open',
  closed: 'Closed',
  applied: 'Applied',
}

/** The folder of a review from the folder, its `index.html` or its `review.json`. */
export function reviewFolder(root: string, path: string): string {
  const full = resolve(root, path)
  const dir = existsSync(full) && statSync(full).isDirectory() ? full : dirname(full)
  if (!existsSync(join(dir, 'review.json'))) {
    throw new UsageError(`${path} is not a design review: no review.json in ${dir}`)
  }
  return dir
}

/** The id of a review: the name of its folder. */
export const reviewId = (dir: string): string => basename(dir)

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch (e) {
    throw new UsageError(`${file} is not valid JSON: ${(e as Error).message}`)
  }
}

const LISTS = ['rounds', 'steps', 'interview', 'changelog']

/** Reads `review.json`. The lists that are absent become empty lists. */
export function readReview(dir: string): Review {
  const value = readJson(join(dir, 'review.json'))
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new UsageError(`${join(dir, 'review.json')} must be a JSON object`)
  }
  const r = value as Record<string, unknown>
  const lists = LISTS.map(key => [key, r[key] ?? []] as const)
  const bad = lists.find(([, list]) => !Array.isArray(list))
  if (bad) throw new UsageError(`${join(dir, 'review.json')}: ${bad[0]} must be a list`)
  return { ...r, ...Object.fromEntries(lists) } as unknown as Review
}

export function writeReview(dir: string, review: Review): void {
  writeFileSync(join(dir, 'review.json'), JSON.stringify(review, null, 2) + '\n')
}

/** The records of `responses.json`, or undefined when the file is not there. */
export function readResponses(dir: string): ResponseRecord[] | undefined {
  const file = join(dir, 'responses.json')
  if (!existsSync(file)) return undefined
  const value = readJson(file) as { records?: unknown }
  if (!Array.isArray(value?.records)) throw new UsageError(`${file} must have a "records" list`)
  return value.records as ResponseRecord[]
}

export function writeResponses(dir: string, records: ResponseRecord[]): void {
  const text = JSON.stringify({ review: reviewId(dir), records }, null, 2) + '\n'
  writeFileSync(join(dir, 'responses.json'), text)
}

export const IMAGE = /\.(png|jpe?g|gif|webp|svg)$/i

/** True for a stage that shows a file of the repo: a mockup or an image. */
export const isFileStage = (s: Stage | undefined): s is Stage & { src: string } =>
  !!s && (s.kind === 'mockup' || s.kind === 'image') && typeof s.src === 'string' && !!s.src

/** Why the file of a stage has the wrong type for its kind, or ''. */
export function stageTypeProblem(stage: Stage, path: string): string {
  if (stage.kind === 'mockup' && !path.endsWith('.html'))
    return 'a mockup stage must be an .html page'
  if (stage.kind === 'image' && !IMAGE.test(path))
    return 'an image stage must be png, jpg, gif, webp or svg'
  return ''
}

/**
 * The file of a mockup or image stage, absolute. Throws when the file, or the target of a link,
 * is outside the repo: the build copies it, and the hash reads it. Throws for a file in `stages/`.
 */
export function stageFile(root: string, dir: string, src: string): string {
  const file = resolve(dir, src.split('#')[0]!)
  const [real, base] = existsSync(file)
    ? [realpathSync(file), realpathSync(root)]
    : [file, resolve(root)]
  if (!inside(real, base)) throw new UsageError(`the stage file ${src} is outside the repo`)
  // The build removes stages/ before it writes the copies: a source there would be lost.
  if (inside(file, join(dir, 'stages')))
    throw new UsageError(`the stage file ${src} is in stages/, which the build writes; move it`)
  return file
}

/** The value with the keys of each object in order, so the order of the keys in review.json gives the same hash. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical)
  if (typeof value !== 'object' || value === null) return value
  const obj = value as Record<string, unknown>
  return Object.fromEntries(
    Object.keys(obj)
      .sort()
      .map(k => [k, canonical(obj[k])]),
  )
}

/**
 * A short hash of the content of a step: its JSON and, with `at`, the bytes of its mock-up and
 * image files. A new round shows only the steps whose hash changed.
 */
export function stepHash(step: Step, at?: { root: string; dir: string }): string {
  const hash = createHash('sha256').update(JSON.stringify(canonical(step)))
  for (const v of step.variants ?? []) {
    const file = at && isFileStage(v.stage) ? stageFile(at.root, at.dir, v.stage.src) : ''
    if (file && existsSync(file)) hash.update(readFileSync(file))
  }
  return hash.digest('hex').slice(0, 12)
}

/** The hash of each step, by id. `dir` is the review folder: the stage files are in the hash. */
export function hashes(review: Review, root: string, dir: string): Record<string, string> {
  return Object.fromEntries(review.steps.map(s => [s.id, stepHash(s, { root, dir })]))
}
