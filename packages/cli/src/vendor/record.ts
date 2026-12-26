import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { UsageError } from '../core/command'

/** The record of the vendored skills, relative to the repo root. A team commits it. */
export const VENDOR_PATH = '.skillsaw/vendor.json'

export interface VendorRecord {
  /** The version of the CLI that wrote the files. */
  version: string
  /** The skills that the user named. */
  skills: string[]
  /** The sha256 of each file as the CLI wrote it, so the next run finds a file that the user changed. */
  files: Record<string, string>
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v)

const isRecord = (v: unknown): v is VendorRecord =>
  isObject(v) &&
  typeof v.version === 'string' &&
  Array.isArray(v.skills) &&
  v.skills.every(s => typeof s === 'string') &&
  isObject(v.files) &&
  Object.values(v.files).every(hash => typeof hash === 'string')

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}

/** The record of the repo, or `undefined` when it has none. */
export function readRecord(repo: string): VendorRecord | undefined {
  const file = join(repo, VENDOR_PATH)
  if (!existsSync(file)) return undefined
  const record = parse(readFileSync(file, 'utf8'))
  if (!isRecord(record))
    throw new UsageError(
      `${VENDOR_PATH} is not a valid record: it needs "version", "skills" (a list) and "files" (an object)`,
    )
  return record
}

export function writeRecord(repo: string, record: VendorRecord): void {
  const file = join(repo, VENDOR_PATH)
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, JSON.stringify(record, null, 2) + '\n')
}
