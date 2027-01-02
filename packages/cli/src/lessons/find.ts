// The past mistakes of a repo, for `lessons find`: the findings of the polish rounds and the review
// comments of people. It puts together what has the same metric or the same review guide. The agent
// reads the rest and puts together what has the same cause.
import { existsSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import type { Exec } from '../polish/exec'
import { api } from '../polish/post'
import { readRecord } from '../polish/record'
import type { RestComment } from '../remediate/threads'
import { ladderContext } from '../tree/tree'

/** One mistake that a review found. */
export interface Mistake {
  /** The branch or the pull request where it was: two mistakes of one change count one time. */
  change: string
  from: 'polish' | 'comment'
  severity?: string
  /** A metric ID, the name of a review guide, or the pass. */
  rule?: string
  file: string
  line?: number
  text: string
  url?: string
}

export interface Group {
  rule: string
  changes: string[]
  mistakes: Mistake[]
}

export interface Found {
  /** The mistakes with the same metric or guide in `min` changes or more, the most frequent first. */
  groups: Group[]
  /** Each other mistake. The agent finds the ones with the same cause. */
  rest: Mistake[]
}

interface Finding {
  pass: string
  severity: string
  id?: string
  file: string
  line?: number
  finding: string
}

/** The metric or the guide of a finding. The four passes are not a rule: they say who looked. */
const ruleOf = (f: Finding) => f.id ?? (/^Guide: (\S+)/.exec(f.pass)?.[0] || undefined)

const mistake = (change: string, f: Finding): Mistake => {
  const rule = ruleOf(f)
  return {
    change,
    from: 'polish',
    severity: f.severity,
    ...(rule ? { rule } : {}),
    file: f.file,
    ...(f.line === undefined ? {} : { line: f.line }),
    text: f.finding,
  }
}

const POLISH = '.skillsaw/polish'
const slug = (branch: string) => branch.replace(/[^A-Za-z0-9._-]/g, '-')

/** The findings of each round record on this machine. A file that is not a good record is left out. */
function fromRecords(root: string): Mistake[] {
  const dir = join(root, POLISH)
  if (!existsSync(dir)) return []
  return readdirSync(dir, { withFileTypes: true })
    .filter(d => d.isDirectory())
    .flatMap(d =>
      readdirSync(join(dir, d.name))
        .filter(f => /^round-\d+\.record\.json$/.test(f))
        .sort()
        .flatMap(f => {
          try {
            return readRecord(join(dir, d.name, f)).findings.map(x => mistake(d.name, x))
          } catch {
            return []
          }
        }),
    )
}

/** The findings of the ladders in tree.json. They are in the repo, so each machine has them. */
const fromLadders = (root: string): Mistake[] =>
  Object.values(ladderContext(root).tree.artifacts ?? {}).flatMap(l =>
    l.rungs.flatMap(r => (r.findings ?? []).map(f => mistake(slug(l.branch), f))),
  )

/** A comment that a skill or a polish round wrote: its finding comes from the record. */
const OURS = /<!-- skillsaw:|🪚 skillsaw review|^(🔴|🟠|🟡) \*\*/u

/** The last review comments of people and bots, the first one of each thread. */
function fromComments(exec: Exec, repo: string, count: number): Mistake[] {
  const out: RestComment[] = []
  for (let page = 1; out.length < count; page++) {
    const path = `repos/${repo}/pulls/comments?sort=created&direction=desc&per_page=100&page=${page}`
    const part = (api(exec, 'GET', path) ?? []) as RestComment[]
    out.push(...part)
    if (part.length < 100) break
  }
  return out
    .slice(0, count)
    .filter(c => !c.in_reply_to_id && !OURS.test(c.body))
    .map(c => ({
      change: `#${/\/pull\/(\d+)/.exec(c.html_url ?? '')?.[1] ?? '?'}`,
      from: 'comment',
      file: c.path ?? '',
      ...(typeof c.line === 'number' ? { line: c.line } : {}),
      text: c.body.replace(/\s+/g, ' ').trim().slice(0, 500),
      ...(c.html_url ? { url: c.html_url } : {}),
    }))
}

/** A finding that stays open is in the record of each round: it counts one time for its change. */
const same = (m: Mistake) => [m.change, m.rule ?? '', m.file, m.text.slice(0, 120)].join('\n')

/** The mistakes with no copy. The first one wins: a record has the full text, and a ladder a short one. */
function unique(all: Mistake[]): Mistake[] {
  const seen = new Set<string>()
  return all.filter(m => !seen.has(same(m)) && seen.add(same(m)))
}

/** Puts together the mistakes with the same rule in `min` changes or more. */
export function groupMistakes(all: Mistake[], min: number): Found {
  const byRule = new Map<string, Mistake[]>()
  for (const m of all) if (m.rule) byRule.set(m.rule, [...(byRule.get(m.rule) ?? []), m])
  const groups = [...byRule]
    .map(([rule, mistakes]) => ({
      rule,
      changes: [...new Set(mistakes.map(m => m.change))],
      mistakes,
    }))
    .filter(g => g.changes.length >= min)
    .sort((a, b) => b.changes.length - a.changes.length || a.rule.localeCompare(b.rule))
  const grouped = new Set(groups.map(g => g.rule))
  return { groups, rest: all.filter(m => !m.rule || !grouped.has(m.rule)) }
}

/** The mistakes of the repo. `comments` is the number of review comments to read, or 0. */
export function findMistakes(
  exec: Exec,
  root: string,
  o: { min: number; comments: number; repo: string | undefined },
): Found {
  const comments = o.comments && o.repo ? fromComments(exec, o.repo, o.comments) : []
  return groupMistakes(unique([...fromRecords(root), ...fromLadders(root), ...comments]), o.min)
}
