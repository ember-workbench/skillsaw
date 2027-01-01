// A limit for the whole machine: many agents edit at the same time, and each edit starts linters.
import { mkdirSync, rmdirSync, statSync } from 'node:fs'
import { availableParallelism } from 'node:os'
import { join } from 'node:path'

// The hook stops after 30 seconds, so an older slot is of a process that did not end well.
const STALE = 30_000

/** Takes the slot. `false`: a different process has it. Throws when the folder is not writable. */
function take(slot: string): boolean {
  try {
    mkdirSync(slot)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error
  }
  try {
    // shortcut: two processes can take one old slot together, which is one lint run too many.
    if (Date.now() - statSync(slot).mtimeMs > STALE) rmdirSync(slot)
  } catch {
    // The other process released the slot. The next try takes it.
  }
  return false
}

/** Gives the path of a free slot, or null when no slot is free in time. */
async function waitFor(dir: string, count: number, wait: number): Promise<string | null> {
  const slots = Array.from({ length: count }, (_, i) => join(dir, String(i)))
  const end = Date.now() + wait
  mkdirSync(dir, { recursive: true })
  for (;;) {
    const mine = slots.find(take)
    if (mine) return mine
    if (Date.now() > end) return null
    await new Promise(done => setTimeout(done, 25))
  }
}

/**
 * Runs a task when one of the `count` slots of the machine is free. A slot is a folder in `dir`.
 * Returns null, with no run, when no slot is free in `wait` milliseconds. With a folder that is
 * not writable, the task runs with no limit.
 */
export async function withSlot<T>(
  dir: string,
  task: () => Promise<T>,
  { count = Math.max(1, Math.floor(availableParallelism() / 3)), wait = 6000 } = {},
): Promise<T | null> {
  let slot: string | null
  try {
    slot = await waitFor(dir, count, wait)
  } catch {
    return task()
  }
  if (!slot) return null
  try {
    return await task()
  } finally {
    try {
      rmdirSync(slot)
    } catch {
      // The slot is gone: a different process removed it because it was old.
    }
  }
}
