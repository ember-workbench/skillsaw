import { generateKeyPairSync } from 'node:crypto'
import type { Exec } from '../../src/polish/exec'

export const HEAD = '3f9c2ab0e1d2c3b4a5968778695a4b3c2d1e0f9a'

/** A round record of an invented product: two findings on lines of the diff, one in no hunk. */
export const record = () => ({
  round: 2,
  rounds: 5,
  level: 'medium',
  commit: '3f9c2ab',
  head: HEAD,
  score: { before: 71, after: 74 },
  gates: [
    { command: 'pnpm test', result: '212 passed, 0 failed' },
    { command: 'pnpm typecheck', result: 'passed' },
  ],
  findings: [
    {
      pass: 'Code review',
      severity: 'Important',
      file: 'src/jobs/retry.ts',
      line: 42,
      finding: 'The retry count does not go back to zero after a success.',
      remediation: '`finish()` now sets the count to zero. A new test shows the defect.',
      state: 'fixed',
      sha: '3f9c2ab',
      proof: { command: 'pnpm test retry', output: 'expected 0, got 3' },
    },
    {
      pass: 'Code quality',
      severity: 'Important',
      id: 'CQ-CC',
      file: 'src/jobs/queue.ts',
      line: 12,
      finding: '`nextJob` breaks CQ-CC (14).',
      remediation: 'None.',
      state: 'accepted',
      reason: 'each branch is one job state.',
    },
    {
      pass: 'Code quality',
      severity: 'Nit',
      file: 'src/jobs/old.ts',
      line: 3,
      finding: 'The docstring style is not the style of the package.',
      remediation: 'None.',
      state: 'not-fixed',
      reason: 'below the level',
    },
  ],
})

/** The diff of the pull request of `record()`: lines 40 to 44 of retry.ts and 10 to 13 of queue.ts. */
export const DIFF = `diff --git a/src/jobs/retry.ts b/src/jobs/retry.ts
--- a/src/jobs/retry.ts
+++ b/src/jobs/retry.ts
@@ -40,4 +40,5 @@ export class Retry {
 a
 b
+c
 d
 e
diff --git a/src/jobs/queue.ts b/src/jobs/queue.ts
--- a/src/jobs/queue.ts
+++ b/src/jobs/queue.ts
@@ -10,3 +10,4 @@
 a
+b
 c
 d
`

export interface Call {
  cmd: string
  args: string[]
  input?: unknown
  env?: Record<string, string>
}

/**
 * A fake runner of git and gh. `answer` gives the result of one call; the default is success with
 * no output. Each call is recorded, with its JSON input parsed.
 */
export function fakeExec(
  answer: (c: Call) => { code?: number; stdout?: string; stderr?: string } | undefined,
) {
  const calls: Call[] = []
  const exec: Exec = (cmd, args, input, env) => {
    const call = {
      cmd,
      args,
      ...(input === undefined ? {} : { input: JSON.parse(input) }),
      ...(env ? { env } : {}),
    }
    calls.push(call)
    const a = answer(call) ?? {}
    return { code: a.code ?? 0, stdout: a.stdout ?? '', stderr: a.stderr ?? '' }
  }
  return { exec, calls }
}

/** An RSA key of a test GitHub App. */
export const { privateKey: KEY, publicKey: PUBLIC } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
})

/** A fake GitHub API: the app is installed on acme/widget as installation 77. */
export function fakeFetch(over: (url: string) => Response | undefined = () => undefined) {
  const calls: { url: string; init: RequestInit }[] = []
  const fetch = (async (url: string, init: RequestInit = {}) => {
    calls.push({ url, init })
    const o = over(url)
    if (o) return o
    if (url === 'https://api.github.com/repos/acme/widget/installation')
      return new Response('{"id":77}')
    if (url === 'https://api.github.com/app/installations/77/access_tokens')
      return new Response('{"token":"ghs_secret"}', { status: 201 })
    return new Response('{"message":"Not Found"}', { status: 404 })
  }) as typeof globalThis.fetch
  return { fetch, calls }
}

/** `record()` with each optional part: notes, guides, the checks, verify and the stop line. */
export const fullRecord = () => ({
  ...record(),
  report: 'docs/quality/2026-12-02-jobs-retry/index.html',
  notes: [
    'One finding of round 1 is accepted in accepted.json, and this round does not show it again.',
  ],
  stop: 'The loop stopped after round 2: the next round has nothing to fix.',
  guides: ['REVIEW.md', 'src/jobs/REVIEW.md'],
  passes: [
    { pass: 'Simplify', checked: 'The new helpers and the round 1 fixes.' },
    {
      pass: 'Code quality',
      checked: 'The code-quality Review role. The measure found one broken limit.',
    },
    { pass: 'Code review', checked: 'The retry and the queue, against both REVIEW.md guides.' },
    { pass: 'Security review', checked: 'The new code adds no request and no secret.' },
  ],
  verify: { by: 'a read-only subagent', result: 'corrected', notes: ['One count was false.'] },
})
