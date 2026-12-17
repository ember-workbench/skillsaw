import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { deployCommand } from '../../src/commands/deploy'
import type { DeployDeps } from '../../src/deploy/run'

export const SHA = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
export const SINCE = '0123456789abcdef0123456789abcdef01234567'

/** The config of an invented shop: a web target with every kind of item, and a docs target. */
export const CONFIG = {
  ladder: { label: 'size:{rung}' },
  deploy: {
    owner: 'sam',
    repo: 'acme/shop',
    version: 'package.json',
    checklist: {
      deploy: [
        { id: 'clean', title: 'The working tree is clean', run: 'test-clean', local: true },
        { id: 'gate-green', title: 'CI passed on {short}', run: 'gate {sha}' },
        {
          id: 'flag-off',
          title: 'The flag is off',
          ask: 'Is the flag of {tag} off?',
          when: { rung: 'feature' },
        },
      ],
    },
    record: ['record {target} {sha}'],
    targets: {
      web: {
        title: 'The web app at {tag}',
        paths: ['web/**'],
        since: 'last-deploy {target}',
        checklist: {
          deploy: [
            {
              id: 'db',
              title: 'The migration can go back',
              ask: 'Can the migration go back?',
              when: { paths: ['web/db/**'] },
            },
          ],
          release: [
            { id: 'health', title: 'GET /health', run: 'health', retry: { times: 3, every: 2 } },
          ],
        },
        steps: [
          { id: 'build', title: 'Build {short}', run: 'build {short}' },
          { id: 'push', title: 'Push {tag}', run: 'push {tag}' },
        ],
      },
      docs: {
        title: 'The docs',
        paths: ['docs/**'],
        steps: [{ id: 'publish', title: 'Publish', run: 'publish' }],
        record: [],
      },
    },
  },
}

type Answer = { ok: boolean; out?: string } | ((cmd: string) => { ok: boolean; out?: string })

/**
 * A fake shell. Each rule is a command, or the start of one, and its result. The git basics have a
 * default. A command with no rule fails, so a test names each command that it lets pass.
 */
export function fakeShell(rules: Record<string, Answer> = {}) {
  const calls: string[] = []
  const defaults: Record<string, Answer> = {
    'git rev-parse HEAD': { ok: true, out: SHA },
    'git branch --show-current': { ok: true, out: 'main' },
    'git remote get-url origin': { ok: true, out: 'git@github.com:acme/shop.git' },
    'last-deploy web': { ok: true, out: SINCE },
    [`git cat-file -e ${SINCE}^{commit}`]: { ok: true },
    [`git diff --name-only ${SINCE} HEAD`]: { ok: true, out: 'web/app.ts\nREADME.md' },
  }
  const all = { ...defaults, ...rules }
  const sh = (cmd: string) => {
    calls.push(cmd)
    const key = Object.keys(all)
      .filter(k => cmd.startsWith(k))
      .sort((a, b) => b.length - a.length)[0]
    const answer = key === undefined ? { ok: false, out: `no fake for ${cmd}` } : all[key]!
    const r = typeof answer === 'function' ? answer(cmd) : answer
    return { ok: r.ok, out: r.out ?? '' }
  }
  return { sh, calls }
}

export function repo(config: unknown = CONFIG, files: Record<string, string> = {}): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-deploy-'))
  const all = {
    '.skillsaw/config.json': JSON.stringify(config, null, 2),
    'package.json': JSON.stringify({ version: '1.4.0' }),
    ...files,
  }
  for (const [path, text] of Object.entries(all)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  return root
}

export interface Fake {
  rules?: Record<string, Answer>
  env?: Record<string, string>
  /** The answers of a person at the terminal, in order. Absent: no terminal. */
  typed?: string[]
}

/** Runs `skillsaw deploy` with a fake shell, a fake clock and an optional person. */
export async function deploy(root: string, argv: string[], fake: Fake = {}) {
  const shell = fakeShell(fake.rules)
  const slept: number[] = []
  const questions: string[] = []
  const typed = fake.typed ? [...fake.typed] : undefined
  const deps: DeployDeps = {
    sh: cmd => shell.sh(cmd),
    sleep: async ms => {
      slept.push(ms)
    },
    env: fake.env ?? {},
    ...(typed
      ? {
          ask: async (q: string) => {
            questions.push(q)
            return typed.shift()
          },
        }
      : {}),
  }
  const out: string[] = []
  const err: string[] = []
  const code = await deployCommand(() => deps).run(argv, {
    cwd: root,
    out: l => out.push(l),
    err: l => err.push(l),
  })
  return { code, out: out.join('\n'), err: err.join('\n'), calls: shell.calls, slept, questions }
}
