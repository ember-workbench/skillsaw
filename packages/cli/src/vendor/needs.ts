// The payload files that a set of skills needs. A skill names its rules and procedures in its text,
// so the text is the source: there is no list to keep current.
import { readFileSync } from 'node:fs'
import { basename, dirname, join, relative, sep } from 'node:path'
import { allPayloadFiles, payloadDir } from '../core/install'

/** The path of a payload file, with `/`: `skills/adr/SKILL.md`. */
const payloadPath = (file: string) => relative(payloadDir(), file).split(sep).join('/')

/** The skill of a file in `skills/`, else `undefined`. */
function skillOf(file: string): string | undefined {
  const [dir, name] = payloadPath(file).split('/')
  return dir === 'skills' ? name : undefined
}

const inFolder = (dir: string) => (file: string) => payloadPath(file).startsWith(`${dir}/`)

/** The names of the skills that this version of the CLI has. */
export function skillNames(): string[] {
  const names = allPayloadFiles().flatMap(file => skillOf(file) ?? [])
  return [...new Set(names)].sort()
}

/** The skills in the `skills:` list of the front matter of an agent. */
function agentSkills(text: string): string[] {
  const front = /^---\n([\s\S]*?)\n---/.exec(text)?.[1] ?? ''
  const list = /^skills:\n((?: +- .+\n?)+)/m.exec(front)?.[1] ?? ''
  return [...list.matchAll(/- (.+)/g)].map(m => m[1]!.trim())
}

/** True when an agent uses a skill of the set, and no skill that is not in the set. */
function usesOnly(agent: string, skills: ReadonlySet<string>): boolean {
  const used = agentSkills(readFileSync(agent, 'utf8'))
  return used.length > 0 && used.every(name => skills.has(name))
}

/** The names of the Markdown files in a text: `state-machines.md` of `rules/state-machines.md`. */
const markdownNames = (text: string) => new Set(text.match(/[\w-]+\.md\b/g) ?? [])

/**
 * The files of the skills, the agents that use them, and each rule and procedure that one of these
 * files names. A rule or a procedure can name more of them, so the search follows each one.
 */
export function neededFiles(skills: readonly string[]): Set<string> {
  const names = new Set(skills)
  const all = allPayloadFiles()
  const shared = all.filter(file => inFolder('rules')(file) || inFolder('procedures')(file))
  const needed = new Set([
    ...all.filter(file => names.has(skillOf(file) ?? '')),
    ...all.filter(inFolder('agents')).filter(file => usesOnly(file, names)),
  ])
  // A Set gives the files that the loop adds too.
  for (const file of needed) {
    const cited = markdownNames(readFileSync(file, 'utf8'))
    for (const other of shared) if (cited.has(basename(other))) needed.add(other)
  }
  return needed
}

/**
 * The skills that are not in the set, but that have a file that a skill of the set reads by its
 * path (`../ticket/reference/trackers.md`). Each one is `[reader, skill]`.
 */
export function missingSkills(skills: readonly string[]): [string, string][] {
  const all = new Set(allPayloadFiles())
  const found = new Map<string, [string, string]>()
  for (const file of all) {
    const reader = skillOf(file)
    if (!reader || !skills.includes(reader)) continue
    for (const [path] of readFileSync(file, 'utf8').matchAll(/(?:\.\.\/)+[\w./-]+/g)) {
      const cited = join(dirname(file), path)
      const skill = all.has(cited) ? skillOf(cited) : undefined
      if (skill && !skills.includes(skill)) found.set(`${reader} ${skill}`, [reader, skill])
    }
  }
  return [...found.values()]
}
