import { dirname } from 'node:path'
import { parseArgs } from '../core/args'
import type { Command } from '../core/command'
import { openWork, workOf, type Work } from '../tree/tree'

const USAGE = `skillsaw next [<page>] [--json]

  Print the steps of the process of one feature or one bug, and the step to do next. The steps
  come from the facts of the repo: the pages of the feature and their statuses, the tickets of
  the work items, and the pull requests of the polish ladders. No skill writes them.

  With no page, print each feature and each bug that has a next step, oldest first: the page
  that shows its status, its title, its owner and its next step.

  <page>    A key, a folder or a file of the idea, the bug report, or each other page of the
            feature. The idea page and the bug report show the same steps as a row at the top.
  --json    Print the data as JSON: the steps, each with its state (done, current, todo or
            skipped), its skill, a note and the path of its page. While Build is the next
            step, "build" has the waves: the tickets that can build at the same time, with the
            limit (build.parallel) and the models of \`skillsaw agents\`.`

const dir = (path: string | undefined) => (path ? dirname(path) : '')

function lines(w: Work): string[] {
  const width = Math.max(...w.steps.map(s => s.title.length))
  const next = w.next
  return [
    `${w.title} (${w.process})  ${dir(w.path)}  owner: ${w.owner}`,
    ...w.steps.map(s => `  ${s.state.padEnd(8)} ${s.title.padEnd(width)}  ${s.note}`.trimEnd()),
    next
      ? `Next: ${next.title}, with the ${next.skill} skill${next.path ? `, on ${dir(next.path)}` : ''}`
      : 'Each step is done.',
    ...waveLines(w.build),
  ]
}

const names = (tickets: { id: string }[]) => tickets.map(t => t.id).join(', ')

/** The tickets that can build now, and the ones that no wave can take. */
function waveLines(build: Work['build']): string[] {
  if (!build) return []
  const [now, ...later] = build.waves
  const rest = later.length ? `, then ${later.map(names).join(' | ')}` : ''
  return [
    ...(now ? [`Wave: ${names(now)} (limit ${build.parallel})${rest}`] : []),
    ...build.stuck.map(
      t => `Stuck: ${t.id} waits for ${t.waitsFor.map(k => k.split('#')[1]).join(', ')}`,
    ),
  ]
}

/** The lines of each feature and each bug that has a next step. */
function openLines(open: Work[]): string[] {
  if (!open.length) return ['no open work']
  return open.map(
    w => `${dir(w.path)}  ${w.title}  ${w.owner}  next: ${w.next!.title} (${w.next!.skill})`,
  )
}

export const command: Command = {
  name: 'next',
  usage: USAGE,
  summary: 'The steps of a feature or a bug, and the next step: next [<page>] [--json]',
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['json'] })
    const json = args.flags.json === true
    const page = args.positionals[0]
    if (page) {
      const work = workOf(io.cwd, page)
      io.out(json ? JSON.stringify(work, null, 2) : lines(work).join('\n'))
      return 0
    }
    const open = openWork(io.cwd)
    if (json) io.out(JSON.stringify(open, null, 2))
    else for (const line of openLines(open)) io.out(line)
    return 0
  },
}
