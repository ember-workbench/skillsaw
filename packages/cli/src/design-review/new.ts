// `review new`: makes the folder of a design review, drafts its steps and links the pages back.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { docsDir, loadConfig } from '../core/config'
import { updateIndex } from '../core/index-page'
import { DATE, SLUG } from '../core/repo'
import { buildPageText } from '../one-pager/one-pager'
import { buildPage } from '../prd/build'
import { inside } from '../prd/diagrams'
import { buildReview } from './build'
import type { Review } from './core'
import { onePagerSteps, prdSteps } from './draft'
import { addCardReview, addOnePagerReview, reviewAnchor } from './links'
import { writeReview } from './review'

export interface NewReview {
  slug: string
  title: string
  owner: string
  date: string
  purpose?: string
  deadline?: string
  /** The PRD folder, relative to the repo root, and the decision cards that go into the review. */
  fromPrd?: string
  decisions?: string[]
  /** The one-pager folder. Each screen with two mock-ups or more becomes a step. */
  fromOnePager?: string
}

/** A colon or a dash that starts an explainer: "Name: explainer" or "Name - explainer". */
export const EXPLAINER = /: | [-–—] /

/**
 * Why the title is not a short name, or ''. The title is the name of the page on claude.ai: two to
 * six words, with no explainer.
 */
export function titleProblem(title: string): string {
  if (EXPLAINER.test(title))
    return 'use a short name with no colon and no dash; put the explainer in the purpose'
  const words = title.split(/\s+/).filter(Boolean).length
  return words < 2 || words > 6 ? 'the title is a name of two to six words' : ''
}

const repoPath = (root: string, dir: string) =>
  relative(root, resolve(root, dir)).split(sep).join('/')

function checkNames(o: NewReview): void {
  const title = titleProblem(o.title)
  const rules: [ok: boolean, problem: string][] = [
    [SLUG.test(o.slug), `the slug "${o.slug}" must be lower case words with hyphens`],
    [DATE.test(o.date), `--date "${o.date}" must be YYYY-MM-DD`],
    [!o.deadline || DATE.test(o.deadline), `--deadline "${o.deadline}" must be YYYY-MM-DD`],
    [!o.decisions?.length || !!o.fromPrd, '--decisions needs --from-prd'],
    [!title, `--title "${o.title}": ${title}`],
  ]
  const bad = rules.find(([ok]) => !ok)
  if (bad) throw new UsageError(bad[1])
}

/** The folder of a source is in the repo and has a page. */
function checkSource(root: string, dir: string): void {
  if (!inside(resolve(root, dir), root)) throw new UsageError(`${dir} is outside the repo`)
  if (!existsSync(resolve(root, dir, 'index.html')))
    throw new UsageError(`no page at ${join(dir, 'index.html')}`)
}

function checkArgs(root: string, o: NewReview): string {
  checkNames(o)
  for (const dir of [o.fromPrd, o.fromOnePager]) if (dir) checkSource(root, dir)
  const dir = join(root, docsDir(loadConfig(root), 'design-review'), `${o.date}-${o.slug}`)
  if (existsSync(dir)) throw new UsageError(`${relative(root, dir)} is there already`)
  return dir
}

/** The sources of the review, for `links` of review.json. */
function linksOf(root: string, o: NewReview): Review['links'] {
  return {
    ...(o.fromPrd ? { prd: repoPath(root, o.fromPrd) } : {}),
    ...(o.fromOnePager ? { onePager: repoPath(root, o.fromOnePager) } : {}),
  }
}

function draftReview(root: string, dir: string, o: NewReview): Review {
  const steps = o.fromPrd ? prdSteps(root, o.fromPrd, o.decisions ?? [], dir) : []
  if (o.fromOnePager) steps.push(...onePagerSteps(root, o.fromOnePager, dir))
  return {
    title: o.title,
    purpose: o.purpose || 'TODO: say what the review decides, in one sentence.',
    owner: o.owner,
    ...(o.deadline ? { deadline: o.deadline } : {}),
    status: 'draft',
    ...(o.fromPrd || o.fromOnePager ? { links: linksOf(root, o) } : {}),
    rounds: [],
    steps,
    interview: [],
    changelog: [{ date: o.date, author: o.owner, change: 'Drafted the review.' }],
  }
}

/** The texts of the PRD and the one-pager with the link to the new review, built. Nothing is written. */
function backLinks(root: string, dir: string, o: NewReview, title: string): [string, string][] {
  const page = join(dir, 'index.html')
  const out: [string, string][] = []
  if (o.fromPrd && o.decisions?.length) {
    const file = resolve(root, o.fromPrd, 'index.html')
    let text = readFileSync(file, 'utf8')
    for (const id of o.decisions) text = addCardReview(text, id, reviewAnchor(file, page, title))
    out.push([file, buildPage(text, root, 'prd')])
  }
  if (o.fromOnePager) {
    const file = resolve(root, o.fromOnePager, 'index.html')
    const text = addOnePagerReview(readFileSync(file, 'utf8'), reviewAnchor(file, page, title))
    out.push([file, buildPageText(text, root)])
  }
  return out
}

/**
 * Makes `<docs folder>/<date>-<slug>/` with `review.json` and the built page, and writes the link
 * to the review into the PRD cards and the one-pager. Returns the path of the page.
 *
 * @throws UsageError for a bad name, a page that is there, or a source that is not there.
 */
export function newReview(root: string, o: NewReview): string {
  const dir = checkArgs(root, o)
  const review = draftReview(root, dir, o)
  const links = backLinks(root, dir, o, o.title)
  mkdirSync(dir, { recursive: true })
  let page: string
  try {
    writeReview(dir, review)
    page = buildReview(root, dir)
  } catch (e) {
    // With no folder, the same command can run again after the fix.
    rmSync(dir, { recursive: true, force: true })
    throw e
  }
  for (const [file, text] of links) writeFileSync(file, text)
  if (o.fromPrd) updateIndex(root, 'prd')
  if (o.fromOnePager) updateIndex(root, 'one-pager')
  return page
}
