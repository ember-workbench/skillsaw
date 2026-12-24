// The rules of the steps of a design review: types, variants, stages, verdict sets and evidence.
import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { parse } from '../core/html'
import { SLUG } from '../core/repo'
import { DEFAULT_VERDICTS, linkOk, setName, type Review, type Stage, type Step } from './core'
import { stageFile, stageTypeProblem } from './review'

export const TYPES = ['compare', 'pick', 'rank', 'scale', 'text']
const STAGES = ['mockup', 'image', 'url', 'text', 'code', 'mermaid']
const URL_OK = /^(https:\/\/[^\s"'<>]+|http:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/[^\s"'<>]*)?)$/
const PATH_LINE = /^([\w.@/-]+\.[\w]+):(\d+)$/
const PRD_ID = /^(DEC|FR|NFR)-\d+$/
const HTTPS = /^https:\/\/[^\s"'<>]+$/

/** The variant keys of a compare step make one set: now and proposed, one proposal, or A to D in order. */
function keysOk(keys: string[]): boolean {
  const k = keys.join(',')
  if (['now', 'proposed', 'now,proposed', 'proposed,now', 'proposal'].includes(k)) return true
  return k === ['A', 'B', 'C', 'D'].slice(0, keys.length).join(',')
}

/** Context of the step checks: the repo, the review folder and the linked PRD text. */
export interface StepCtx {
  root: string
  dir: string
  review: Review
  prdIds: Set<string> | undefined
}

function stageErrors(
  c: StepCtx,
  who: string,
  stage: Stage | undefined,
  compare: boolean,
): string[] {
  if (!stage) return compare ? [`${who}: each variant of a compare step needs a stage`] : []
  if (!STAGES.includes(stage.kind))
    return [`${who}: the stage kind must be one of ${STAGES.join(', ')}`]
  if (stage.kind === 'url')
    return URL_OK.test(stage.src ?? '')
      ? []
      : [`${who}: a url stage must be https, or http://localhost`]
  if (stage.kind !== 'mockup' && stage.kind !== 'image') {
    return stage.text?.trim() ? [] : [`${who}: a ${stage.kind} stage needs text`]
  }
  return fileStageErrors(c, who, stage)
}

/** The file of a stage, or the error of a file outside the repo. */
function fileOrError(c: StepCtx, src: string): { file?: string; error?: string } {
  try {
    return { file: stageFile(c.root, c.dir, src) }
  } catch (e) {
    if (e instanceof UsageError) return { error: e.message }
    throw e
  }
}

/** A mockup or image stage: the file is in the repo and has the right type. */
function fileStageErrors(c: StepCtx, who: string, stage: Stage): string[] {
  const path = (stage.src ?? '').split('#')[0]!
  const { file, error } = fileOrError(c, stage.src ?? '')
  if (error) return [`${who}: ${error}`]
  if (!path || !existsSync(file!) || !statSync(file!).isFile())
    return [`${who}: the stage file ${path} is missing`]
  const problem = stageTypeProblem(stage, path)
  return problem ? [`${who}: ${problem}`] : []
}

/** The errors of the links of the header: `repoUrl` and the published link are https. */
export function urlErrors(review: Review): string[] {
  const bad = (v: unknown) => v !== undefined && !HTTPS.test(String(v))
  return [
    ...(bad(review.repoUrl) ? ['review.json: repoUrl must be an https URL'] : []),
    ...(review.published && bad(review.published.url ?? '')
      ? ['review.json: published.url must be an https URL']
      : []),
  ]
}

/**
 * The links that the page opens and that are not https, http to localhost, or relative: the
 * evidence links and the url stages. `build` refuses a review with one.
 */
export function linkErrors(review: Review): string[] {
  return urlErrors(review).concat(
    review.steps.flatMap(step => {
      const urls = (step.variants ?? []).filter(v => v.stage?.kind === 'url').map(v => v.stage!.src)
      return badLinks(step, urls)
    }),
  )
}

/** The errors of the evidence links of a step and of the other links that it gives. */
function badLinks(step: Step, more: unknown[] = []): string[] {
  const hrefs = [...(step.evidence ?? []).map(e => e.href).filter(h => h !== undefined), ...more]
  return hrefs
    .filter(href => !linkOk(href))
    .map(href => `${step.id}: the link ${String(href)} must be https, http://localhost or relative`)
}

function evidenceErrors(c: StepCtx, step: Step): string[] {
  return (step.evidence ?? []).flatMap(({ ref }) => {
    const m = PATH_LINE.exec(ref)
    if (m) {
      const file = join(c.root, m[1]!)
      if (!existsSync(file) || !statSync(file).isFile()) return [`${step.id}: ${ref}: no such file`]
      const lines = readFileSync(file, 'utf8').replace(/\n$/, '').split('\n').length
      return Number(m[2]) > lines ? [`${step.id}: ${ref}: the file has ${lines} lines`] : []
    }
    if (!PRD_ID.test(ref)) return []
    if (!c.prdIds) return [`${step.id}: ${ref}: links.prd names no PRD, so the id cannot be found`]
    return c.prdIds.has(ref) ? [] : [`${step.id}: ${ref} is not in the linked PRD`]
  })
}

function choiceListErrors(step: Step): string[] {
  if (step.type !== 'pick' && step.type !== 'rank') return []
  const list = step.choices ?? []
  const ok =
    list.length >= 2 &&
    list.length <= 8 &&
    new Set(list).size === list.length &&
    list.every(c => c.trim())
  return ok ? [] : [`${step.id}: a ${step.type} step needs 2 to 8 different choices`]
}

function compareErrors(c: StepCtx, step: Step): string[] {
  const out: string[] = []
  const variants = step.variants ?? []
  if (variants.length < 1 || variants.length > 4)
    out.push(`${step.id}: a compare step needs 1 to 4 variants`)
  else if (!keysOk(variants.map(v => v.key))) {
    out.push(`${step.id}: the variant keys must be now and proposed, proposal, or A to D in order`)
  }
  if (!step.reason?.trim()) out.push(`${step.id}: a proposed change needs a reason`)
  const name = setName(step)
  const sets = { ...DEFAULT_VERDICTS, ...c.review.verdicts }
  if (name !== 'options' && !Object.hasOwn(sets, name)) {
    out.push(`${step.id}: the verdict set "${name}" is not there`)
  }
  return out
}

function stepErrors(c: StepCtx, step: Step): string[] {
  const out: string[] = []
  if (!SLUG.test(step.id ?? ''))
    out.push(`step "${step.id}": the id must be lower case words with hyphens`)
  if (!TYPES.includes(step.type))
    out.push(`${step.id}: the type must be one of ${TYPES.join(', ')}`)
  for (const key of ['section', 'title', 'prompt'] as const) {
    if (!step[key]?.trim()) out.push(`${step.id}: ${key} is empty`)
  }
  const variants = step.variants ?? []
  if (step.type === 'compare') out.push(...compareErrors(c, step))
  else if (variants.length > 4) out.push(`${step.id}: a step has 4 variants or fewer`)
  for (const v of variants)
    out.push(...stageErrors(c, `${step.id}/${v.key}`, v.stage, step.type === 'compare'))
  out.push(...choiceListErrors(step), ...evidenceErrors(c, step))
  out.push(...badLinks(step))
  return out
}

/** The errors of the custom verdict sets. */
export function verdictErrors(review: Review): string[] {
  return Object.entries(review.verdicts ?? {}).flatMap(([name, list]) => {
    if (!Array.isArray(list) || list.length < 2 || list.length > 6)
      return [`verdicts.${name} needs 2 to 6 choices`]
    const ids = list.map(c => c.id)
    const ok =
      new Set(ids).size === ids.length && list.every(c => SLUG.test(c.id ?? '') && c.label?.trim())
    return ok ? [] : [`verdicts.${name}: each choice needs a unique id and a label`]
  })
}

/** The ids of the elements of the PRD that `links.prd` names, or undefined. */
export function prdIds(root: string, review: Review): Set<string> | undefined {
  const file = review.links?.prd && resolve(root, review.links.prd, 'index.html')
  if (!file || !existsSync(file)) return undefined
  const ids = parse(readFileSync(file, 'utf8'))
    .findAll()
    .map(n => n.attrs.id)
  return new Set(ids.filter((id): id is string => !!id))
}

/** The errors of all steps. */
export function stepsErrors(c: StepCtx): string[] {
  const steps = c.review.steps
  if (!steps.length) return ['review.json needs one step or more']
  const ids = steps.map(s => s.id)
  const twice = [...new Set(ids.filter((id, i) => ids.indexOf(id) !== i))]
  return [
    ...twice.map(id => `the step id ${id} is there two times`),
    ...steps.flatMap(s => stepErrors(c, s)),
  ]
}
