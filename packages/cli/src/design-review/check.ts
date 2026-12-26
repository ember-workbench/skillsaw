// `review check`: the rules of review.json, responses.json and the built page.
import { existsSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { UsageError } from '../core/command'
import { stripCrumbs } from '../core/crumbs'
import { DATE } from '../core/repo'
import { activeIds, estimateMinutes, ROLES, type ResponseRecord, type Review } from './core'
import { renderPage, stageCopies } from './build'
import { prdIds, stepsErrors, urlErrors, verdictErrors } from './check-steps'
import { outboundErrors } from './links'
import { fieldErrors } from '../prose/prose'
import { titleProblem } from './new'
import { hashes, readResponses, readReview, STATUSES } from './review'

/** The soft limits: a longer review gets a warning and a split. */
export const STEP_LIMIT = 15
export const MINUTE_LIMIT = 15
const CONTEXT_LIMIT = 4
/** A reason that gives the pick of the PRD anchors the reviewers on it. */
const ANCHOR = /recommend|the PRD picks/i

// Text that looks like a key or a password. A review page goes to other people.
const SECRETS = [
  /AKIA[0-9A-Z]{16}/,
  /gh[pousr]_[A-Za-z0-9]{30,}/,
  /sk-[A-Za-z0-9_-]{20,}/,
  /xox[abprs]-[A-Za-z0-9-]{10,}/,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
  /(password|passwd|secret|api[_-]?key|token)"?\s*[:=]\s*"?[^\s"]{6,}/i,
]

/** True when a row has a text in three cells or more. */
const hasFullRow = (rows: object[]): boolean =>
  rows.some(r => Object.values(r).filter(v => String(v ?? '').trim()).length >= 3)

const isText = (v: unknown): boolean => typeof v === 'string' && v.trim() !== ''

function headerErrors(review: Review): string[] {
  const { status, deadline } = review
  const rules: [ok: boolean, problem: string][] = [
    ...(['title', 'purpose', 'owner'] as const).map((key): [boolean, string] => [
      isText(review[key]),
      `${key} is empty`,
    ]),
    [STATUSES.includes(status), `status must be one of ${STATUSES.join(', ')}`],
    [!deadline || DATE.test(deadline), 'deadline must be YYYY-MM-DD'],
    [
      hasFullRow(review.interview),
      'interview needs one row or more of question, answer and source',
    ],
    [hasFullRow(review.changelog), 'changelog needs one row or more of date, author and change'],
  ]
  return rules.filter(([ok]) => !ok).map(([, problem]) => `review.json: ${problem}`)
}

/**
 * The STE problems of the text that the agent writes. The interview holds the words of the user,
 * and the responses hold the words of the reviewers: they are not in scope.
 */
function proseOfReview(review: Review): string[] {
  const steps = review.steps.flatMap(s => {
    const at = `review.json step ${s.id}`
    return [
      [`${at} title`, s.title],
      [`${at} prompt`, s.prompt],
      [`${at} reason`, s.reason],
      ...(s.variants ?? []).map(v => [`${at} variant ${v.key}`, v.label]),
    ] as [string, string | undefined][]
  })
  return fieldErrors([
    ['review.json title', review.title],
    ['review.json purpose', review.purpose],
    ['review.json context', review.context],
    ...steps,
    ...review.changelog.map((c, i): [string, string] => [
      `review.json changelog ${i + 1}`,
      c.change,
    ]),
  ])
}

/** The hash of each step now. No hash when a stage file is not good: the step checks give this error. */
function hashesNow(root: string, dir: string, review: Review): Record<string, string> {
  try {
    return hashes(review, root, dir)
  } catch (e) {
    if (e instanceof UsageError) return {}
    throw e
  }
}

function roundErrors(root: string, dir: string, review: Review): string[] {
  if (review.status === 'draft') return []
  const last = review.rounds.at(-1)
  if (!last)
    return [`the review is ${review.status} but has no round; run \`review status <dir> open\``]
  const now = hashesNow(root, dir, review)
  const changed = Object.keys(now).filter(id => last.hashes[id] !== now[id])
  return changed.length
    ? [
        `the steps changed after round ${last.n} opened: ${changed.join(', ')}; run \`review round\`, or undo the change`,
      ]
    : []
}

/** The parts that each record of responses.json must have. */
const RECORD_RULES: ((r: ResponseRecord) => boolean)[] = [
  r => isText(r.reviewer),
  r => ROLES.includes(r.role),
  r => Number.isInteger(r.round) && r.round >= 1,
  r => typeof r.answers === 'object' && r.answers !== null,
]

function recordErrors(record: ResponseRecord, i: number): string[] {
  if (RECORD_RULES.every(ok => ok(record))) return []
  return [
    `responses.json record ${i + 1}: it needs a reviewer, a role (${ROLES.join(', ')}), a round of 1 or more and answers`,
  ]
}

function responseErrors(dir: string, review: Review): string[] {
  let records: ResponseRecord[] | undefined
  try {
    records = readResponses(dir)
  } catch (e) {
    if (e instanceof UsageError) return [e.message]
    throw e
  }
  if (!records)
    return review.status === 'applied'
      ? ['the status applied needs responses.json; run `review merge`']
      : []
  return records.flatMap(recordErrors)
}

/** The page and the stage copies are what `review build` writes now. */
function pageErrors(root: string, dir: string, review: Review): string[] {
  const page = join(dir, 'index.html')
  const stale = (file: string, text: string | Buffer) =>
    !existsSync(file) || !readFileSync(file).equals(Buffer.from(text))
  const copies = [...stageCopies(root, dir, review).values()].filter(c => existsSync(c.from))
  const old =
    !existsSync(page) ||
    stripCrumbs(readFileSync(page, 'utf8')) !== renderPage(root, dir, review) ||
    copies.some(c => stale(join(dir, c.to), readFileSync(c.from)))
  return old
    ? [`${relative(root, page)} or its stages/ copies are not current; run \`review build\``]
    : []
}

function secretErrors(dir: string): string[] {
  const text = readFileSync(join(dir, 'review.json'), 'utf8')
  const out = SECRETS.some(re => re.test(text))
    ? ['review.json has text that looks like a secret (a key, a token or a password); remove it']
    : []
  const todo = /"[^"]*TODO:[^"]*"/.exec(text)
  if (todo) out.push(`review.json has a placeholder: ${todo[0].slice(0, 70)}`)
  return out
}

/** The warnings for a review that has too many steps or takes too much time. */
function sizeWarnings(review: Review): string[] {
  const ids = activeIds(review)
  const minutes = estimateMinutes(review.steps.filter(s => ids.includes(s.id)))
  const out: string[] = []
  if (ids.length > STEP_LIMIT)
    out.push(
      `the review has ${ids.length} steps; the limit is ${STEP_LIMIT}: split it into two reviews, or remove steps`,
    )
  if (minutes > MINUTE_LIMIT)
    out.push(
      `the review takes about ${minutes} minutes; the limit is ${MINUTE_LIMIT} (10 or fewer is better): split it, or remove steps`,
    )
  return out
}

/** The warnings: the length of the review, a title that is not a name, and a reason with a pick. */
function warningsOf(review: Review): string[] {
  const out = sizeWarnings(review)
  const title = titleProblem(review.title ?? '')
  if (title) out.push(`the title: ${title}`)
  const sentences = (review.context ?? '').split(/[.!?](?:\s|$)/).filter(t => t.trim()).length
  if (sentences > CONTEXT_LIMIT)
    out.push(
      `the context has ${sentences} sentences; use ${CONTEXT_LIMIT} short sentences or fewer`,
    )
  const picks = review.steps.filter(s => ANCHOR.test(s.reason ?? ''))
  return out.concat(
    picks.map(
      s =>
        `${s.id}: the reason gives a pick ("recommend" or "the PRD picks"); write the trade-off of each option`,
    ),
  )
}

/** The errors and the warnings of one review folder. */
export function checkReview(root: string, dir: string): { errors: string[]; warnings: string[] } {
  const review = readReview(dir)
  const ctx = { root, dir, review, prdIds: prdIds(root, review) }
  const steps = stepsErrors(ctx)
  const errors = [
    ...headerErrors(review),
    ...proseOfReview(review),
    ...urlErrors(review),
    ...verdictErrors(review),
    ...steps,
    ...roundErrors(root, dir, review),
    ...responseErrors(dir, review),
    ...secretErrors(dir),
  ]
  // The page needs good stage files to build; with a step error the page check says nothing new.
  if (!steps.length) errors.push(...pageErrors(root, dir, review))
  if (existsSync(join(dir, 'index.html'))) errors.push(...outboundErrors(root, dir))
  return { errors, warnings: warningsOf(review) }
}
