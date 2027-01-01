import type { Thresholds } from './spec'

export type Direction = 'UP' | 'DOWN' | 'SAME' | 'NEW'
export const FN_KEYS = ['cc', 'floc', 'param', 'nest'] as const
export type FnKey = (typeof FN_KEYS)[number]

/** One function, as lizard measures it. */
export interface Fn {
  name: string
  line: number
  end: number
  /** Code lines: no blank lines, no comment lines. */
  floc: number
  cc: number
  param: number
  nest: number
  /** True for a `<template>` of a `.gts` or `.gjs` file: its code lines have the limit `tfloc`. */
  template?: true
  /** The metrics that are not in the health of the function and break no limit (`exempt.ts`). */
  exempt?: FnKey[]
}

/** The 0-100 score of one value: 100 at half of the limit, 50 at the limit, 0 at two times the limit. */
export function score(value: number, limit: number): number {
  const target = limit / 2
  if (value <= target) return 100
  if (value <= limit) return 100 - (50 * (value - target)) / (limit - target)
  return Math.max(0, 50 - (50 * (value - limit)) / limit)
}

/** The limits of one function. */
export const limitsOf = (fn: Fn, t: Thresholds): Thresholds =>
  fn.template ? { ...t, floc: t.tfloc } : t

/**
 * The score of one metric of a function. An exempt metric has the score 100. A parameter list
 * within its limit also has the score 100: the list is the interface of the function, and a
 * change of it breaks the callers. Above the limit it has the usual score.
 */
function metricHealth(fn: Fn, key: FnKey, t: Thresholds): number {
  if (fn.exempt?.includes(key)) return 100
  const limit = limitsOf(fn, t)[key]
  return key === 'param' && fn.param <= limit ? 100 : score(fn[key], limit)
}

/** The score of the worst metric of a function, with that metric and its value. */
export function fnHealth(fn: Fn, t: Thresholds): { health: number; key: FnKey; value: number } {
  return FN_KEYS.map(key => ({
    health: metricHealth(fn, key, t),
    key,
    value: fn[key],
  })).reduce((a, b) => (b.health < a.health ? b : a))
}

const mean = (items: { weight: number; value: number }[]) =>
  items.reduce((sum, i) => sum + i.weight * i.value, 0) /
  items.reduce((sum, i) => sum + i.weight, 0)
const round1 = (n: number) => Math.round(n * 10) / 10

/**
 * The score of a file: the mean of its functions, weighted by code lines. The length of the file
 * is not in the score: CQ-LOC reports it. As a cap, it hid each change of a function in a long
 * file, and a split of a large function lowered the score because the split adds lines.
 */
export function fileHealth(fns: Fn[] | undefined, t: Thresholds): number | undefined {
  if (!fns) return undefined
  return fns.length ? changeHealth(fns.map(fn => ({ fn, t }))) : 100
}

/** The weighted mean of the functions of a change, by code lines. `undefined` with none. */
export function changeHealth(fns: { fn: Fn; t: Thresholds }[]): number | undefined {
  if (!fns.length) return undefined
  return round1(
    mean(fns.map(({ fn, t }) => ({ weight: Math.max(1, fn.floc), value: fnHealth(fn, t).health }))),
  )
}

/**
 * UP or DOWN for a change of one point or more, else SAME. With no score before (new code only):
 * NEW, because there is nothing to compare. With no score after: SAME.
 */
export function direction(before: number | undefined, after: number | undefined): Direction {
  if (after === undefined) return 'SAME'
  if (before === undefined) return 'NEW'
  const delta = Math.round(after) - Math.round(before)
  return delta >= 1 ? 'UP' : delta <= -1 ? 'DOWN' : 'SAME'
}
