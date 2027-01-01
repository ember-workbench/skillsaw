#!/bin/bash
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$here/../lib/workspace.sh"
start_repo
mkdir -p src test
cat >src/export-job.js <<'FILE'
// An export of a notebook to a file.
export const STATUS = { queued: 'queued', running: 'running', done: 'done', failed: 'failed' }

export function createJob(id, pages) {
  return { id, pages, status: STATUS.queued, attempts: 0, error: null }
}

export function start(job) {
  return { ...job, status: STATUS.running, attempts: job.attempts + 1 }
}

export function finish(job) {
  return { ...job, status: STATUS.done, error: null }
}
FILE
cat >src/badge.js <<'FILE'
// The badge of an export in the list of the notebook.
const TEXT = { queued: 'Waiting', running: 'In progress', done: 'Download', failed: 'Try again' }

export function badge(job) {
  return TEXT[job.status] ?? ''
}
FILE
cat >src/route.js <<'FILE'
import { createJob } from './export-job.js'

/** POST /exports. `body.pages` is the number of pages, and 0 is an empty notebook. */
export function postExport(store, body) {
  const job = createJob(`job-${store.size + 1}`, body.pages)
  store.set(job.id, job)
  return { status: 201, job }
}
FILE
cat >test/export-job.test.js <<'FILE'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJob, finish, start } from '../src/export-job.js'

test('a job starts and finishes', () => {
  const job = finish(start(createJob('job-1', 3)))
  assert.equal(job.attempts, 1)
  assert.equal(job.error, null)
})
FILE
cat >test/badge.test.js <<'FILE'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { badge } from '../src/badge.js'

test('a job that waits has a badge', () => {
  assert.equal(badge({ status: 'queued' }), 'Waiting')
})
FILE
commit 'Add notebook exports'
git switch -qc feat/export-retry
cat >src/export-job.js <<'FILE'
// An export of a notebook to a file.
export const STATUS = { queued: 'queued', running: 'running', done: 'ready', failed: 'failed' }

export function createJob(id, pages) {
  return { id, pages, status: STATUS.queued, attempts: 0, error: null }
}

export function start(job) {
  return { ...job, status: STATUS.running, attempts: job.attempts + 1 }
}

export function finish(job) {
  return { ...job, status: STATUS.done, error: null }
}

/** The most attempts of one export. */
export const MAX_ATTEMPTS = 3

/** Records a failure. The export runs again until it has MAX_ATTEMPTS attempts. */
export function fail(job, error) {
  const again = job.attempts <= MAX_ATTEMPTS
  return { ...job, error, status: again ? STATUS.queued : STATUS.failed }
}
FILE
cat >src/route.js <<'FILE'
import { createJob } from './export-job.js'

/** POST /exports. `body.pages` is the number of pages, and 0 is an empty notebook. */
export function postExport(store, body) {
  // The client sends no "pages" for a notebook that it did not open. Zero is a correct value.
  if (body.pages == null) return { status: 422, error: 'pages is necessary' }
  const job = createJob(`job-${store.size + 1}`, body.pages)
  store.set(job.id, job)
  return { status: 201, job }
}
FILE
cat >test/export-job.test.js <<'FILE'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createJob, fail, finish, start } from '../src/export-job.js'

test('a job starts and finishes', () => {
  const job = finish(start(createJob('job-1', 3)))
  assert.equal(job.attempts, 1)
  assert.equal(job.error, null)
})

test('a failure puts the job in the queue again', () => {
  const job = fail(start(createJob('job-2', 3)), 'timeout')
  assert.equal(job.status, 'queued')
})
FILE
commit 'Run a failed export again, and rename the finished status'
add_probe "$here"
