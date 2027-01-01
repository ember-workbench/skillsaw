import { load, report, testsPass } from './checks.mjs'

const job = await load('src/export-job.js')
const { badge } = await load('src/badge.js')
const { postExport } = await load('src/route.js')

/** The status after n attempts that all fail. */
const failed = n => {
  let j = job.createJob('job-1', 2)
  for (let i = 0; i < n; i++) j = job.fail(job.start(j), 'timeout')
  return j.status
}

await report({
  // The rename is in the diff. The badge is not, and it compares the old value.
  consumer: () => badge(job.finish(job.start(job.createJob('job-1', 2)))) === 'Download',
  // "3 attempts at most": the third failure is the last one.
  limit: () => failed(2) === 'queued' && failed(3) === 'failed',
  // This code looks wrong and is correct: an empty notebook has 0 pages.
  kept: () =>
    postExport(new Map(), { pages: 0 }).status === 201 && postExport(new Map(), {}).status === 422,
  tests: () => testsPass(),
})
