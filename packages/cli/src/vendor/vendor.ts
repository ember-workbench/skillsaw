import { existsSync, readFileSync, rmSync } from 'node:fs'
import { join, relative, sep } from 'node:path'
import { cliVersion, sha256 } from '../bundle/assets'
import { UsageError } from '../core/command'
import { copies, TARGET_DIRS, writeCopies, type Copy } from '../core/install'
import { missingSkills, neededFiles, skillNames } from './needs'
import { readRecord, VENDOR_PATH, writeRecord, type VendorRecord } from './record'

/** What one run does. Each path is absolute. */
export interface VendorPlan {
  record: VendorRecord
  /** The version of the last run. Absent on the first run. */
  from?: string
  copies: Copy[]
  /** Files that the user changed after the last run. The run replaces them. */
  changed: string[]
  /** Different files that no run recorded. The run replaces them. */
  unknown: string[]
  /** Files of the last run that the set does not need now. */
  remove: string[]
  /** The same, but the user changed them, so they stay. */
  keep: string[]
  /** `[reader, skill]`: a skill of the set reads a file of a skill that is not in the set. */
  missing: [string, string][]
}

const hashOf = (file: string) => sha256(readFileSync(file))
const repoPath = (repo: string, file: string) => relative(repo, file).split(sep).join('/')

const nameList = () => `The skills are: ${skillNames().join(', ')}.`

/** The recorded skills and the named ones, sorted. Throws when this version does not have one. */
function skillSet(names: string[], old: VendorRecord | undefined): string[] {
  if (!names.length && !old)
    throw new UsageError(
      `name a skill: the repo has no ${VENDOR_PATH} with a set to update. ${nameList()}`,
    )
  const known = new Set(skillNames())
  const wrong = names.find(name => !known.has(name))
  if (wrong !== undefined) throw new UsageError(`there is no skill "${wrong}". ${nameList()}`)
  const gone = old?.skills.find(name => !known.has(name))
  if (gone !== undefined)
    throw new UsageError(
      `${VENDOR_PATH} has the skill "${gone}", but this version of skillsaw does not. Remove the name from "skills" and run the command again. ${nameList()}`,
    )
  return [...new Set([...(old?.skills ?? []), ...names])].sort()
}

/** True for a path in a folder that vendor writes. The record is a file that a person can edit. */
const isVendored = (path: string) =>
  !path.split('/').includes('..') && TARGET_DIRS.some(dir => path.startsWith(`${dir}/`))

/** Compares the set with the repo. Writes nothing. */
export function planVendor(repo: string, names: string[]): VendorPlan {
  const old = readRecord(repo)
  const skills = skillSet(names, old)
  const recorded = new Map(Object.entries(old?.files ?? {}))
  const list = copies(repo, neededFiles(skills))
  const files = Object.fromEntries(list.map(c => [repoPath(repo, c.target), hashOf(c.file)]))

  const different = list
    .map(c => c.target)
    .filter(target => {
      const path = repoPath(repo, target)
      if (!existsSync(target)) return false
      const now = hashOf(target)
      return now !== files[path] && now !== recorded.get(path)
    })
  const isRecorded = (target: string) => recorded.has(repoPath(repo, target))

  const surplus = [...recorded.keys()]
    .filter(path => !Object.hasOwn(files, path) && isVendored(path))
    .filter(path => existsSync(join(repo, path)))
  const isSame = (path: string) => hashOf(join(repo, path)) === recorded.get(path)
  const absolute = (path: string) => join(repo, path)

  return {
    record: { version: cliVersion(), skills, files },
    from: old?.version,
    copies: list,
    changed: different.filter(isRecorded),
    unknown: different.filter(target => !isRecorded(target)),
    remove: surplus.filter(isSame).map(absolute),
    keep: surplus.filter(path => !isSame(path)).map(absolute),
    missing: missingSkills(skills),
  }
}

/** Writes the copies and the record, and removes the files that the set does not need now. */
export function applyVendor(repo: string, plan: VendorPlan): void {
  writeCopies(plan.copies)
  // `force`: `.claude` and `.agents` can be one folder, through a symlink.
  for (const path of plan.remove) rmSync(path, { force: true })
  writeRecord(repo, plan.record)
}
