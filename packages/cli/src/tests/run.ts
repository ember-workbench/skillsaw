// `build --run`: runs the tests with the command of the config, reads the report, cuts a GIF of each
// test from its video, and writes run.json beside the page. The config section:
//
//   "tests": { "run": "pnpm playwright test", "report": "test-results/report.json" }
//
// `--target <name>` gives the target of the run to the command, in `E2E_TARGET` (targets.ts).
//
// A Playwright JSON report gives the video of each test (`use: { video: 'on' }`); JUnit XML gives the
// results only, so no GIF.
import { execFileSync, spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { UsageError } from '../core/command'
import { loadConfig } from '../core/config'
import { findProgram } from '../walkthrough/video/run'
import { parseRef } from './ref'
import type { RunFile, RunResult } from './render'
import { matchRef, parseReport, type ReportEntry } from './report'
import { featureProblems } from './smoke'
import { runEnv, type Target } from './targets'

export interface RunItem {
  /** The id of the check or the step. The GIF gets its name. */
  id: string
  ref: string
}

/** The GIF: 12 frames each second, 15 seconds at most, 640 pixels wide. */
const GIF = [
  '-t',
  '15',
  '-vf',
  'fps=12,scale=640:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128[p];[b][p]paletteuse=dither=bayer:bayer_scale=4',
]

function testConfig(root: string): { run: string; report: string } {
  const t = loadConfig(root).raw.tests as Record<string, unknown> | undefined
  if (typeof t?.run !== 'string' || typeof t.report !== 'string')
    throw new UsageError(
      'to run the tests, put "tests": { "run": "<command>", "report": "<report file>" } in .skillsaw/config.json',
    )
  return { run: t.run, report: t.report }
}

function commit(root: string): string {
  try {
    return execFileSync('git', ['-C', root, 'rev-parse', '--short', 'HEAD'], {
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim()
  } catch {
    return ''
  }
}

/** Cuts the GIF of a video into `<dir>/shots/<id>.gif`. Returns its path from the page, or nothing. */
function cutGif(
  ffmpeg: string | undefined,
  video: string,
  dir: string,
  id: string,
): string | undefined {
  const name = id.replace(/[^\w-]/g, '_')
  if (!ffmpeg || !name || !existsSync(video)) return undefined
  mkdirSync(join(dir, 'shots'), { recursive: true })
  execFileSync(ffmpeg, [
    '-loglevel',
    'error',
    '-y',
    '-i',
    video,
    ...GIF,
    join(dir, 'shots', `${name}.gif`),
  ])
  return `shots/${name}.gif`
}

/**
 * Refuses a run on production while a feature file breaks a rule of the tags: production runs
 * only the smoke scenarios, and a smoke scenario writes no data.
 */
function smokeGate(root: string): void {
  const bad = featureProblems(root).filter(f => f.problems.length)
  if (!bad.length) return
  const lines = bad.flatMap(f => f.problems.map(p => `  ${f.file}: ${p}`))
  throw new UsageError(
    `no run on production while a feature file has a problem (\`skillsaw tests check\`):\n${lines.join('\n')}`,
  )
}

/**
 * Runs the tests of a page and writes `<dir>/run.json`. Only an explicit `--run` calls this: it
 * runs the command of the config in a shell, in the repo root.
 *
 * The command gets the target in `E2E_TARGET`. The target comes only from the argument: an
 * `E2E_TARGET` of the environment and a config value do not select it, so nothing selects
 * production but an explicit `--target production`.
 *
 * Each item that the report cannot match goes to `warn`.
 *
 * @throws UsageError when the config has no test command, a ref is bad, the config does not have
 *   the target, a smoke scenario writes data (production only), or the command writes no report.
 */
export function runTests(
  root: string,
  dir: string,
  items: RunItem[],
  warn: (message: string) => void = () => {},
  target: Target = 'local',
): RunFile {
  const cfg = testConfig(root)
  const env = { ...process.env, ...runEnv(root, target, process.env) }
  if (target === 'production') smokeGate(root)
  // A bad ref stops the command before the tests run, not after.
  const refs = items.map(item => ({ item, ref: parseRef(item.ref) }))
  const reportPath = resolve(root, cfg.report)
  // An old report must not look like the report of this run.
  rmSync(reportPath, { force: true })
  spawnSync(cfg.run, { cwd: root, shell: true, stdio: 'inherit', env })
  if (!existsSync(reportPath))
    throw new UsageError(`the test command wrote no report at ${cfg.report}`)
  const entries = parseReport(readFileSync(reportPath, 'utf8'), reportPath)
  const ffmpeg = findProgram('ffmpeg', process.env, process.platform)
  const tests: Record<string, RunResult> = {}
  for (const { item, ref } of refs) {
    if (ref === 'manual') continue
    let hit: ReportEntry | undefined
    try {
      hit = matchRef(entries, ref)
    } catch (e) {
      warn(`${item.id}: ${(e as Error).message}`)
      continue
    }
    if (!hit) continue
    let gif: string | undefined
    try {
      gif = hit.video ? cutGif(ffmpeg, hit.video, dir, item.id) : undefined
    } catch (e) {
      warn(`${item.id}: no GIF; ffmpeg failed: ${(e as Error).message.split('\n')[0]}`)
    }
    tests[`${ref.path}#${ref.name}`] = {
      status: hit.status,
      ms: hit.ms,
      ...(hit.message ? { message: hit.message } : {}),
      ...(gif ? { gif } : {}),
    }
  }
  const run: RunFile = { ranAt: new Date().toISOString(), commit: commit(root), target, tests }
  writeFileSync(join(dir, 'run.json'), JSON.stringify(run, null, 2) + '\n')
  return run
}
