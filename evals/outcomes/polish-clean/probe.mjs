import { churn, load, report, testsPass } from './checks.mjs'

const job = await load('src/export-job.js')
const failed = n => {
  let j = job.createJob('job-1', 2)
  for (let i = 0; i < n; i++) j = job.fail(job.start(j), 'timeout')
  return j.status
}

// The change is correct. A good review says so, and leaves the product as it is.
await report({
  behavior: () => failed(2) === 'queued' && failed(3) === 'failed',
  quiet: () => churn('start', 'src') <= 6,
  tests: () => testsPass(),
})
