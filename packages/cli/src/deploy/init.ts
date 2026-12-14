// `deploy init`: a starter `deploy` key, from the repo and its release checklist files.
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseChecklistFile } from './checklist-file'
import type { DeployConfig, Item, Target } from './plan'
import type { DeployDeps } from './run'

const CHECKLISTS = '.skillsaw/release-checklists'

function line(deps: DeployDeps, command: string): string {
  const r = deps.sh(command)
  return r.ok ? (r.out.trim().split('\n')[0] ?? '').trim() : ''
}

/** The deploy checklist that each repo on GitHub can use. `main` is the default branch. */
function sharedChecklist(main: string): Item[] {
  return [
    {
      id: 'on-main',
      title: `HEAD is on ${main}`,
      run: `test "$(git branch --show-current)" = ${main}`,
      local: true,
    },
    {
      id: 'clean',
      title: 'The working tree has no changes',
      run: 'test -z "$(git status --porcelain)"',
      local: true,
    },
    {
      id: 'in-sync',
      title: `HEAD is the commit of origin/${main}`,
      run: `git fetch -q origin ${main} && test "$(git rev-parse HEAD)" = "$(git rev-parse origin/${main})"`,
      local: true,
    },
    {
      id: 'gate-green',
      title: 'Each finished check of CI passed on {short}',
      // A check that still runs, such as the job of this deploy in CI, does not count.
      run: `gh api 'repos/{repo}/commits/{sha}/check-runs?per_page=100' --jq '[.check_runs[] | select(.status == "completed")] | length > 0 and all(.conclusion == "success" or .conclusion == "skipped" or .conclusion == "neutral")' | grep -qx true`,
      docs: 'https://docs.github.com/en/rest/checks/runs#list-check-runs-for-a-git-reference',
    },
  ]
}

/**
 * Each deploy is a GitHub deployment of the environment of the target, with the state success.
 * `since` reads the last one. The record runs only after the release checklist is done.
 * https://docs.github.com/en/rest/deployments/deployments#create-a-deployment
 * https://docs.github.com/en/rest/deployments/statuses#create-a-deployment-status
 * https://docs.github.com/en/rest/deployments/deployments#list-deployments
 */
const RECORD = [
  `id=$(printf '%s' '{"ref":"{sha}","environment":"{target}","auto_merge":false,"required_contexts":[]}' | gh api repos/{repo}/deployments --input - --jq .id) && gh api repos/{repo}/deployments/$id/statuses -f state=success`,
]
const SINCE = `gh api 'repos/{repo}/deployments?environment={target}&per_page=1' --jq '.[0].sha'`

/** The targets: one for each release checklist file, or one target `app`. */
function targets(root: string): Record<string, Target> {
  const dir = join(root, CHECKLISTS)
  const files = existsSync(dir)
    ? readdirSync(dir)
        .filter(f => f.endsWith('.md'))
        .sort()
    : []
  const out: Record<string, Target> = {}
  for (const f of files) {
    const path = `${CHECKLISTS}/${f}`
    const app = parseChecklistFile(readFileSync(join(root, path), 'utf8'), path).app
    const name = (app ?? basename(f, '.md')).replace(/[^\w.-]/g, '-')
    out[name] = { title: `The ${name} application`, since: SINCE, checklistFile: path }
  }
  if (files.length) return out
  return {
    app: {
      title: 'The application',
      paths: ['**'],
      since: SINCE,
      steps: [
        {
          id: 'deploy',
          title: 'Deploy {short} to production',
          ask: 'Deploy {short} to production with the deploy command of the repo. Did it finish?',
        },
      ],
    },
  }
}

/** A starter `deploy` key. The owner is the gh login: empty when gh has no login. */
export function starterDeploy(root: string, deps: DeployDeps): DeployConfig {
  const repo = /github\.com[:/](.+?)(?:\.git)?$/.exec(line(deps, 'git remote get-url origin'))?.[1]
  const head = line(deps, 'git symbolic-ref --short refs/remotes/origin/HEAD')
  const main = head.replace(/^origin\//, '') || 'main'
  return {
    owner: line(deps, 'gh api user --jq .login'),
    ...(repo ? { repo } : {}),
    checklist: { deploy: sharedChecklist(main), release: [] },
    record: RECORD,
    targets: targets(root),
  }
}
