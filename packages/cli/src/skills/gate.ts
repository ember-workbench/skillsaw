// The skill gate: Claude Code hooks that stop a new file until the agent opens the skill that the
// repo requires for it. The rules are in `skills.require` of `.skillsaw/config.json`.
import {
  accessSync, appendFileSync, constants, existsSync, mkdirSync, readFileSync, realpathSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { CONFIG_PATH, readRaw } from '../core/config'
import { repoRoot } from '../core/repo'
import { matchesAny } from '../ladder/glob'

/** One rule: a new file that matches `files`, and does not match `ignore`, needs `skill`. */
export interface SkillRule {
  skill: string
  files: string[]
  ignore: string[]
}

const record = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, unknown>) : {}
const text = (v: unknown): string => (typeof v === 'string' ? v : '')
const isGlobs = (v: unknown): v is string[] =>
  Array.isArray(v) && v.every(g => typeof g === 'string' && g !== '')

const SKILL_NAME = /^[\w./-]+(:[\w./-]+)*$/
/** A user can write a skill as the command that starts it: `/skillsaw:pr`. */
const skillName = (v: unknown): string => text(v).replace(/^\//, '')
const onlyKeys = (v: object, keys: string[]) => Object.keys(v).every(k => keys.includes(k))

function skillRule(value: unknown, i: number): SkillRule {
  const rule = record(value)
  const { files, ignore = [] } = rule
  const skill = skillName(rule.skill)
  const valid = SKILL_NAME.test(skill) && onlyKeys(rule, ['skill', 'files', 'ignore'])
  if (!valid || !isGlobs(files) || !files.length || !isGlobs(ignore))
    throw new UsageError(
      `${CONFIG_PATH}: skills.require[${i}] needs "skill" (a name) and "files" (a list of globs). "ignore" is a list of globs. No other key is permitted`,
    )
  return { skill, files, ignore }
}

/** The rules of the repo at `root`. A bad rule is a `UsageError`. */
export function skillRules(root: string): SkillRule[] {
  const skills = readRaw(root)?.skills ?? {}
  const { require: list = [] } = record(skills)
  if (skills !== record(skills) || !onlyKeys(skills, ['require']) || !Array.isArray(list))
    throw new UsageError(`${CONFIG_PATH}: skills must be { "require": [ … ] }`)
  return list.map(skillRule)
}

// A file system can give an accent as its own character, and a config usually does not.
const nfc = (s: string) => s.normalize('NFC')
export const ruleMatches = (rule: SkillRule, file: string): boolean =>
  matchesAny(nfc(file), rule.files.map(nfc)) && !matchesAny(nfc(file), rule.ignore.map(nfc))

/** `skillsaw:pr` and `pr` are the same skill. `skillsaw:pr` and `acme:pr` are not. */
function sameSkill(a: string, b: string): boolean {
  const [x, y] = [a.split(':'), b.split(':')]
  return x.at(-1) === y.at(-1) && (x.length === 1 || y.length === 1 || a === b)
}

/** The file with the skills that one agent of one session opened. Empty: the event names no session. */
function openedFile(event: Record<string, unknown>): string {
  const id = (v: unknown) => text(v).replace(/[^\w-]/g, '_')
  const session = id(event.session_id)
  return session && join(tmpdir(), `skillsaw-skills-${session}`, id(event.agent_id) || 'main')
}

/** The skill that the event opens, or an empty string. */
function openedSkill(event: Record<string, unknown>): string {
  if (event.hook_event_name === 'UserPromptExpansion') return skillName(event.command_name)
  if (event.hook_event_name !== 'PostToolUse') return ''
  const input = record(event.tool_input)
  if (event.tool_name === 'Skill') return skillName(input.skill)
  // An agent with no Skill tool can only read the file of the skill.
  return /([^\\/]+)[\\/]SKILL\.md$/.exec(text(input.file_path))?.[1] ?? ''
}

/** The root of the repo of `path`, and `path` relative to it. The folder of a new file can be absent. */
function inRepo(path: string): { root: string; file: string } {
  let dir = dirname(path)
  while (!existsSync(dir) && dir !== dirname(dir)) dir = dirname(dir)
  // `native` also gives the letter case of the disk, as git does.
  const folder = realpathSync.native(dir)
  const root = realpathSync.native(repoRoot(folder))
  const real = join(folder, relative(dir, path))
  return { root, file: relative(root, real).split(sep).join('/') }
}

/**
 * The file of a skill in the repo, the home folder or this plugin, for an agent with no Skill tool.
 * Undefined: the skill is in a different place, for example in a different plugin.
 */
export function skillFile(root: string, skill: string): string | undefined {
  const [name, plugin] = skill.split(':').reverse()
  const own = !plugin || plugin === 'skillsaw' ? process.env.CLAUDE_PLUGIN_ROOT : undefined
  const dirs = plugin ? [own] : [join(root, '.claude'), join(homedir(), '.claude'), own]
  return dirs.map(d => d && join(d, 'skills', name!, 'SKILL.md')).find(f => f && existsSync(f))
}

/** The reason to stop the write of a new file, or an empty string. */
function stopReason(event: Record<string, unknown>): string {
  const given = text(record(event.tool_input).file_path)
  const store = openedFile(event)
  if (!given || !store) return ''
  const path = resolve(text(event.cwd), given)
  if (existsSync(path)) return ''
  const { root, file } = inRepo(path)
  const rules = skillRules(root).filter(rule => ruleMatches(rule, file))
  if (!rules.length) return ''
  const opened = existsSync(store) ? readFileSync(store, 'utf8').split('\n') : []
  const missing = [...new Set(rules.map(r => r.skill))].filter(
    skill => !opened.some(o => sameSkill(o, skill)),
  )
  if (!missing.length) return ''
  const names = missing.map(s => `\`${s}\``).join(', ')
  const paths = missing.map(s => skillFile(root, s)).filter(Boolean)
  // Without a record the agent can never pass, so an error here permits the write.
  mkdirSync(dirname(store), { recursive: true })
  accessSync(dirname(store), constants.W_OK)
  return [
    `skillsaw: ${file} is a new file. This repo requires a skill for it: ${names} (skills.require in ${CONFIG_PATH}).`,
    'Start the skill now and do its procedure. Then write the file again.',
    ...(paths.length ? [`If you have no Skill tool, read ${paths.join(' and ')}.`] : []),
    'If the skill is not available, stop and tell the user. Do not make the file in a different way.',
  ].join('\n')
}

function answer(event: Record<string, unknown>): object | null {
  if (event.hook_event_name === 'PreToolUse') {
    const permissionDecisionReason = stopReason(event)
    if (!permissionDecisionReason) return null
    const hookEventName = 'PreToolUse'
    return {
      hookSpecificOutput: { hookEventName, permissionDecision: 'deny', permissionDecisionReason },
    }
  }
  const [skill, store] = [openedSkill(event), openedFile(event)]
  if (skill && store) {
    mkdirSync(dirname(store), { recursive: true })
    appendFileSync(store, `${skill}\n`)
  }
  return null
}

/**
 * The answer to one Claude Code event, as JSON, or an empty string. It records each skill that
 * opens, and stops the write of a new file that needs a skill. An error, for example a bad config,
 * gives a warning to the user, and the write continues.
 */
export function gateAnswer(input: string): string {
  let event: Record<string, unknown>
  try {
    event = record(JSON.parse(input))
  } catch {
    return ''
  }
  try {
    const out = answer(event)
    return out ? JSON.stringify(out) : ''
  } catch (e) {
    const systemMessage = `skillsaw: the skill gate did not run. ${(e as Error).message}`
    return JSON.stringify({ systemMessage })
  }
}
