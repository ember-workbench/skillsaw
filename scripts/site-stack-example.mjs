// Writes the stack report example of the site, with the CLI of this repo.
//
//   pnpm build && node scripts/site-stack-example.mjs
//
// Output: site/examples/polish-stack/ledger.json, the ledger of an invented stack run, and
//         site/examples/polish-stack/stack-report/index.html, what `polish stack report --out`
//         writes from it.
//
// All the data is invented. Shelfmark is the invented library app of the guide page
// `polish-stack`. No run made the ledger or the round records. So the script makes a scratch git
// repo with the four branches of the stack, and the CLI reads the size of each pull request and
// the push command from it. The commit dates of the scratch repo are fixed. The page has the date
// of the day of the build.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const dest = join(root, 'site/examples/polish-stack')
const cli = join(root, 'packages/cli/dist/cli.js')

function git(cwd, ...args) {
  const r = spawnSync('git', args, {
    cwd,
    encoding: 'utf8',
    env: {
      ...process.env,
      GIT_AUTHOR_NAME: 'skillsaw example',
      GIT_AUTHOR_EMAIL: 'example@example.com',
      GIT_COMMITTER_NAME: 'skillsaw example',
      GIT_COMMITTER_EMAIL: 'example@example.com',
      GIT_AUTHOR_DATE: '2026-12-10T12:00:00Z',
      GIT_COMMITTER_DATE: '2026-12-10T12:00:00Z',
    },
  })
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${r.stderr}`)
  return r.stdout.trim()
}

function skillsaw(cwd, ...args) {
  const r = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    // The ceiling stops git at the scratch repo. With no gh, the CLI reads only git.
    env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(cwd) },
  })
  if (r.status !== 0) throw new Error(`skillsaw ${args.join(' ')} failed:\n${r.stdout}${r.stderr}`)
  return r.stdout.trim()
}

const lines = n => Array.from({ length: n }, (_, i) => `line ${i + 1}\n`).join('')

/** One commit on the current branch: each file with its count of lines. */
function commit(repo, message, files) {
  for (const [file, n] of Object.entries(files)) {
    mkdirSync(dirname(join(repo, file)), { recursive: true })
    writeFileSync(join(repo, file), lines(n))
  }
  git(repo, 'add', '-A')
  git(repo, 'commit', '-q', '-m', message)
}

// The stack, bottom up: the pull request, its title and the files that it adds.
const STACK = [
  {
    branch: 'holds-model',
    pr: 21,
    title: 'Add the Hold model and its states',
    files: { 'server/holds/models.py': 84, 'server/holds/migrations/0001_hold.py': 31 },
  },
  {
    branch: 'holds-api',
    pr: 22,
    title: 'Add the routes of the holds',
    files: { 'server/holds/routes.py': 96, 'server/holds/tests/test_routes.py': 120 },
  },
  {
    branch: 'holds-queue',
    pr: 23,
    title: 'Show the place in the queue',
    files: {
      'server/holds/queue.py': 44,
      'web/holds/queue.ts': 132,
      'web/holds/queue.test.ts': 88,
    },
  },
  {
    branch: 'holds-filter',
    pr: 24,
    title: 'Filter the queue page by status',
    files: { 'web/holds/filter.ts': 58, 'web/holds/filter.test.ts': 47 },
  },
]
const heads = repo =>
  Object.fromEntries(STACK.map(s => [s.branch, git(repo, 'rev-parse', s.branch)]))

/** The scratch repo: the stack on `main`, each branch pushed to a bare remote. */
function scratch() {
  const repo = mkdtempSync(join(tmpdir(), 'skillsaw-stack-'))
  const remote = mkdtempSync(join(tmpdir(), 'skillsaw-stack-remote-'))
  git(remote, 'init', '-q', '--bare')
  git(repo, 'init', '-q', '-b', 'main')
  git(repo, 'config', 'user.name', 'Shelfmark team (invented)')
  git(repo, 'config', 'user.email', 'example@example.com')
  git(repo, 'remote', 'add', 'origin', remote)
  writeFileSync(join(repo, '.gitignore'), '.skillsaw/\n')
  commit(repo, 'base', { 'README.md': 1 })
  for (const s of STACK) {
    git(repo, 'checkout', '-q', '-b', s.branch)
    commit(repo, s.title, s.files)
  }
  git(repo, 'push', '-q', 'origin', 'main', ...STACK.map(s => s.branch))
  return { repo, remote }
}

/** The fixes of round 1: one commit in #22 and one in #23, then the restack of the upper branches. */
function round1(repo, start) {
  git(repo, 'checkout', '-q', 'holds-api')
  commit(repo, 'Keep the status filter, and give a cursor', {
    'server/holds/routes.py': 99,
    'server/holds/tests/test_routes.py': 141,
  })
  git(repo, 'rebase', '-q', '--onto', 'holds-api', start['holds-api'], 'holds-queue')
  commit(repo, 'Send the cursor in loadMore', {
    'web/holds/queue.ts': 133,
    'web/holds/queue.test.ts': 97,
  })
  git(repo, 'rebase', '-q', '--onto', 'holds-queue', start['holds-queue'], 'holds-filter')
}

const finding = (file, line, text, remediation, state = 'fixed', reason) => ({
  pass: 'Code review',
  severity: 'Important',
  file,
  line,
  finding: text,
  remediation,
  state,
  ...(reason ? { reason } : {}),
})

/** The round records of the run: `[branch, round, the fields that are not the same in each one]`. */
const RECORDS = [
  ['holds-model', 1, { commit: null, score: { before: 88, after: 88 } }],
  [
    'holds-api',
    1,
    {
      score: { before: 74, after: 83 },
      reviewer: 'openai/gpt-5.5',
      authors: ['anthropic'],
      findings: [
        finding(
          'server/holds/routes.py',
          42,
          'The route ignores the `status` filter when the page is 2 or more.',
          'Keep the filter in the query of the next page.',
        ),
        finding(
          'server/holds/routes.py',
          57,
          '`next` is a page number, so a list that changes can show a hold two times.',
          'Give a cursor in `next`.',
        ),
        finding(
          'server/holds/routes.py',
          71,
          'The route has no limit for the page size.',
          'Add a limit.',
          'accepted',
          'The limit is in the gateway.',
        ),
      ],
    },
  ],
  [
    'holds-queue',
    1,
    {
      score: { before: 69, after: 76 },
      reviewer: 'openai/gpt-5.5',
      authors: ['anthropic'],
      findings: [
        finding(
          'web/holds/queue.ts',
          88,
          '`loadMore` sends `next` as a page number.',
          'Send `next` as the cursor.',
        ),
      ],
    },
  ],
  ['holds-filter', 1, { commit: null, score: { before: 91, after: 91 }, authors: ['anthropic'] }],
  ['holds-api', 2, { commit: null, score: { before: 83, after: 83 }, reviewer: 'openai/gpt-5.5' }],
  [
    'holds-queue',
    2,
    { commit: null, score: { before: 76, after: 76 }, reviewer: 'openai/gpt-5.5' },
  ],
  ['holds-filter', 2, { commit: null, score: { before: 91, after: 91 } }],
]

function writeRecords(repo) {
  for (const [branch, round, fields] of RECORDS) {
    const head = git(repo, 'rev-parse', branch)
    const record = {
      round,
      rounds: 5,
      level: 'medium',
      // The fix commit of round 1 is the head of the branch.
      commit: head.slice(0, 9),
      head,
      gates: [{ command: 'make test', result: 'passed' }],
      // The example run used `report=repo`. The top pull request has no report: an empty state.
      ...(branch === 'holds-filter' ? {} : { report: `quality/2026-12-10-${branch}` }),
      findings: [],
      ...fields,
    }
    const file = join(repo, '.skillsaw/polish', branch, `round-${round}.record.json`)
    mkdirSync(dirname(file), { recursive: true })
    writeFileSync(file, `${JSON.stringify(record, null, 2)}\n`)
  }
}

/** The ledger at the end of round 2: the stack is stable. */
const ledger = waves => ({
  version: 1,
  trunk: 'main',
  round: 2,
  rounds: 5,
  branches: STACK.map((s, i) => ({
    branch: s.branch,
    base: STACK[i - 1]?.branch ?? 'main',
    pr: s.pr,
    title: s.title,
  })),
  waves,
  contracts: [
    {
      id: 'C-1',
      kind: 'enum',
      name: '`HoldStatus`',
      owner: 'holds-model',
      users: ['holds-api', 'holds-filter'],
      where: 'server/holds/models.py',
      note: 'The values are `waiting`, `ready` and `expired`.',
    },
    {
      id: 'C-2',
      kind: 'response shape',
      name: '`GET /api/holds`',
      owner: 'holds-api',
      users: ['holds-queue', 'holds-filter'],
      where: 'server/holds/routes.py',
      note: 'The users read `items` and `next`.',
      changed: [1],
    },
    {
      id: 'C-3',
      kind: 'error code',
      name: '`409 hold_exists`',
      owner: 'holds-api',
      users: ['holds-queue'],
      where: 'server/holds/routes.py',
    },
    {
      id: 'C-4',
      kind: 'query parameter',
      name: '`status`',
      owner: 'holds-api',
      users: ['holds-filter'],
      where: 'server/holds/routes.py',
    },
  ],
  messages: [
    {
      id: 'M-1',
      round: 1,
      type: 'finding',
      from: 'holds-filter',
      to: ['holds-api'],
      file: 'server/holds/routes.py',
      line: 42,
      text: 'The route ignores the `status` filter when the page is 2 or more.',
      decision: 'D-1',
      state: 'closed',
      fixedIn: 'holds-api',
    },
    {
      id: 'M-2',
      round: 1,
      type: 'contract-change',
      from: 'holds-api',
      to: ['holds-queue', 'holds-filter'],
      contract: 'C-2',
      text: '`next` changes from a page number to a cursor.',
      decision: 'D-2',
      state: 'closed',
    },
    {
      id: 'M-3',
      round: 1,
      type: 'restack',
      from: 'holds-api',
      to: ['holds-queue', 'holds-filter'],
      text: 'The files `server/holds/routes.py` and its test changed below.',
      state: 'closed',
    },
    {
      id: 'M-4',
      round: 1,
      type: 'finding',
      from: 'seam',
      to: ['holds-model'],
      file: 'server/holds/models.py',
      line: 18,
      text: 'The value `expired` has no label for the filter.',
      decision: 'D-3',
      state: 'refused',
    },
  ],
  decisions: [
    {
      id: 'D-1',
      round: 1,
      question: 'Do you approve the fix of the `status` filter in #22?',
      effect: 'One line and one test change in #22. #23 and #24 get a restack.',
      branches: ['holds-api', 'holds-queue', 'holds-filter'],
      state: 'approved',
    },
    {
      id: 'D-2',
      round: 1,
      question: 'Do you approve the change of `next` to a cursor?',
      effect: 'The route changes in #22. One line and one test change in #23. #24 does not change.',
      branches: ['holds-api', 'holds-queue', 'holds-filter'],
      state: 'approved',
    },
    {
      id: 'D-3',
      round: 1,
      question: 'Do you approve a label for `expired` in #21?',
      effect: 'One line changes in #21. The three upper branches get a restack.',
      branches: ['holds-model', 'holds-api', 'holds-queue', 'holds-filter'],
      state: 'refused',
    },
  ],
})

const { repo, remote } = scratch()
try {
  const start = heads(repo)
  round1(repo, start)
  writeRecords(repo)
  // The livery of the invented app, so the page does not have the brand of a real product.
  writeFileSync(
    join(repo, '.skillsaw/config.json'),
    `${JSON.stringify({ livery: { name: 'Shelfmark', accent: '#0f766e', accentDark: '#5eead4' } }, null, 2)}\n`,
  )
  const file = '.skillsaw/polish/stack-holds-filter/ledger.json'
  mkdirSync(dirname(join(repo, file)), { recursive: true })
  const text = `${JSON.stringify(
    ledger([
      { round: 1, start },
      { round: 2, start: heads(repo) },
    ]),
    null,
    2,
  )}\n`
  writeFileSync(join(repo, file), text)
  skillsaw(repo, 'polish', 'stack', 'check')
  rmSync(dest, { recursive: true, force: true })
  console.log(skillsaw(repo, 'polish', 'stack', 'report', '--out', join(dest, 'stack-report')))
  writeFileSync(join(dest, 'ledger.json'), text)
} finally {
  rmSync(repo, { recursive: true, force: true })
  rmSync(remote, { recursive: true, force: true })
}
