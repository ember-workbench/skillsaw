// The interview map of the landing page: the people, the skills, the sources and the result of
// nine real runs. The panel at its side has the three parts of the interview of one run: found
// in the repo, skipped by a rule, and asked the person.
//
// The counts and the examples come from the records in site/examples/interviews/. MAP_RUNS has
// only what a record does not say as data: the result, the people, and the kinds of its sources.
import { PHASES } from './site-lifecycle.mjs'

const PEOPLE = {
  you: 'You, the owner',
  team: 'Your team, as reviewers',
  tester: 'The tester, as a reader',
}

const SOURCES = {
  code: 'Code and git',
  docs: 'Docs and plan files',
  pages: 'Pages of earlier steps',
  earlier: 'Earlier interviews',
  config: 'Config and rules',
  web: 'The web',
}

/**
 * The runs, in the order of the map. `sources` is a summary of the `source` texts of the record.
 * `examples` gives the entries of a part to show, when the first two are not the clearest.
 */
export const MAP_RUNS = [
  {
    skill: 'prd',
    record: 'prd',
    result: 'PRD page',
    people: ['you'],
    sources: ['code', 'docs', 'pages', 'earlier', 'web'],
  },
  {
    skill: 'adr',
    record: 'adr',
    result: 'ADR page',
    people: ['you'],
    sources: ['code', 'docs', 'earlier', 'config'],
  },
  {
    skill: 'design-review',
    record: 'design-review',
    result: 'Review page with the verdicts',
    people: ['you', 'team'],
    sources: ['pages', 'earlier', 'config'],
  },
  {
    skill: 'code-quality',
    record: 'code-quality',
    result: 'Quality report',
    people: ['you'],
    sources: ['code', 'docs'],
  },
  {
    skill: 'review-guide',
    record: 'review-guide-starter',
    anchor: 'iv-review-guide-starter-panel-0',
    result: 'Review guide file',
    people: ['you'],
    sources: ['code', 'config'],
    note: 'This run was in an invented Django app.',
    noneAsked:
      'No person was at the console, so this run asked nothing. It used its recommended option for each required question, and recorded each one as an assumption.',
  },
  {
    skill: 'polish-loop',
    record: 'polish-loop',
    result: 'Round records and fixes',
    people: ['you'],
    sources: ['earlier'],
    examples: { found: [0, 3] },
  },
  {
    skill: 'pr',
    record: 'pr',
    result: 'Pull request text and reviews',
    people: ['you'],
    sources: ['code', 'earlier', 'config'],
    examples: { found: [3, 4], skipped: [1, 2] },
  },
  {
    skill: 'walkthrough',
    record: 'walkthrough',
    result: 'Walkthrough page',
    people: ['you', 'tester'],
    sources: ['code', 'docs', 'earlier'],
  },
  {
    skill: 'one-pager',
    record: 'feature-one-pager',
    result: 'One-pager',
    people: ['you'],
    sources: ['code', 'docs', 'config'],
    note: 'This run used an earlier version of the skill.',
    examples: { skipped: [2, 4] },
  },
]

/** The count of one part (`found`, `skipped` or `asked`) in all the runs of the map. */
export const mapTotal = (read, part) =>
  MAP_RUNS.reduce((n, r) => n + read(r.record)[part].length, 0)

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** One chip for each person or source. site.js marks the chips of the selected run. */
const chips = (names, key) =>
  Object.entries(names)
    .map(([id, name]) => {
      const runs = MAP_RUNS.filter(r => r[key].includes(id)).map(r => r.skill)
      return `<li class="imap-chip" data-runs="${runs.join(' ')}">${name}</li>`
    })
    .join('\n')

/** The values of each run in one line. The line needs a script, so it starts hidden. */
const perRun = text => MAP_RUNS.map(r => `<span data-for="${r.skill}">${text(r)}</span>`).join('')

const band = (name, lead, body) =>
  `<div class="imap-band">\n<p class="imap-name"><b>${name}</b> ${lead}</p>\n${body}\n</div>`

const flow = (to, text) => `<p class="imap-flow ${to}" data-flow hidden>${perRun(text)}</p>`

/**
 * The map. `read` gives the interview record of a name, and `inline` makes HTML from one line
 * of its text.
 */
export function interviewMap(read, inline) {
  const records = new Map(MAP_RUNS.map(r => [r.skill, read(r.record)]))
  const count = (run, part) => records.get(run.skill)[part].length

  const skills = PHASES.map(([, title, , names]) => {
    const buttons = MAP_RUNS.filter(r => names.includes(r.skill)).map(r => {
      const said = `${r.skill}: ${plural(count(r, 'found'), 'answer')} found, ${plural(count(r, 'skipped'), 'question')} skipped, ${plural(count(r, 'asked'), 'question')} asked.`
      return `<button type="button" data-run="${r.skill}" data-said="${said}" aria-controls="imap-${r.skill}" aria-pressed="${r === MAP_RUNS[0]}">${r.skill}</button>`
    })
    return buttons.length && `<li><span>${title}</span><div>${buttons.join('')}</div></li>`
  }).filter(Boolean)

  const part = (run, name, title, entry, none = '') => {
    const all = records.get(run.skill)[name]
    const shown = (run.examples?.[name] ?? [0, 1]).map(i => all[i]).filter(Boolean)
    const body = shown.length
      ? `<ul>\n${shown.map(e => `<li><p class="imap-q">${inline(e.question)}</p>${entry(e)}</li>`).join('\n')}\n</ul>`
      : `<p class="imap-none">${none}</p>`
    return `<section class="imap-part ${name}">
<h4><b class="imap-n">${all.length}</b> ${title}</h4>
${body}
</section>`
  }

  const panels = MAP_RUNS.map(
    run => `<article class="imap-run" id="imap-${run.skill}" data-for="${run.skill}">
<header><h3>/skillsaw:${run.skill}</h3><a href="guide/${run.skill}.html#${run.anchor ?? 'interview'}">See the full record<span class="sr-only"> of ${run.skill}</span></a></header>
<div class="imap-parts">
${part(run, 'found', 'Found in the repo', e => `<p>${inline(e.answer)}</p><p class="imap-src">From ${inline(e.source)}</p>`)}
${part(run, 'skipped', 'Skipped by a rule', e => `<p>${inline(e.why)}</p>`)}
${part(run, 'asked', 'Asked the person', e => `<p><span class="sr-only">Answer: </span><strong>${inline(e.answer)}</strong></p>`, run.noneAsked)}
</div>${run.note ? `\n<p class="small">${run.note}</p>` : ''}
</article>`,
  )

  const results = MAP_RUNS.map(
    r => `<li class="imap-chip is-on" data-for="${r.skill}">${r.result}</li>`,
  )

  return `<div class="imap" data-interview-map>
<div class="imap-map">
${band('People', 'They answer, review or read', `<ul class="imap-chips">\n${chips(PEOPLE, 'people')}\n</ul>`)}
${flow('up asked', r => `${plural(count(r, 'asked'), 'question')} asked`)}
${band('Skills', 'Select one to see its run', `<ul class="imap-skills">\n${skills.join('\n')}\n</ul>`)}
${flow('up found', r => `${plural(count(r, 'found'), 'answer')} found, ${plural(count(r, 'skipped'), 'question')} skipped`)}
${band('Sources', 'The agent reads them first', `<ul class="imap-chips">\n${chips(SOURCES, 'sources')}\n</ul>`)}
<p class="imap-flow down">The skill makes</p>
${band('Result', 'People read it', `<ul class="imap-chips">\n${results.join('\n')}\n</ul>`)}
</div>
<div class="imap-panel">
${panels.join('\n')}
</div>
<p class="sr-only" role="status"></p>
</div>`
}
