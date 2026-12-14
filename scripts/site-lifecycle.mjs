// The lifecycle map of the marketing page: the phases, the skills of each phase, and each step
// of a skill where a person is in the loop.
//
// The steps come from the question bank of each skill (`skills/<name>/reference/interview.md`),
// so the map changes when a bank changes. Two views use the same data:
//
//   <!--@lifecycle kanban-->   one column for each phase, a card for each skill
//   <!--@lifecycle ladder-->   phases, then skills, then steps, from left to right
//
// A phase can have a step that is not a skill (`MANUAL`): the team does it in its own tool. A
// phase on the bench has no skill yet: its skills are in work.
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

/**
 * The phases, in order, and the skills of each. A skill with no bank has `steps` of its own.
 * The fifth item is optional: `{ bench: true }` for a phase whose skills are in work.
 */
export const PHASES = [
  [
    'start',
    'Start',
    'Configure the repo one time, then find each page in one place.',
    ['configure', 'tree'],
  ],
  [
    'plan',
    'Plan',
    'Agree on the feature before the build starts.',
    ['idea', 'tech-tree', 'prd', 'adr', 'design-review', 'switchyard-design'],
  ],
  [
    'track',
    'Track',
    'Put the work in the tracker, in dependency order.',
    ['ticket', 'tickets', 'bug-report', 'triage'],
  ],
  ['build', 'Build', 'Write the code with rules that the agent follows each time.', ['rules']],
  [
    'review',
    'Review',
    'Measure the change, fix the findings, and show the record.',
    ['code-quality', 'review-guide', 'polish-once', 'polish-loop', 'polish-stack', 'pr'],
  ],
  [
    'prove',
    'Prove',
    'Show that each feature works, with real screenshots and real test runs.',
    ['walkthrough', 'qa-steps', 'e2e-tests'],
  ],
  [
    'rollout',
    'Rollout',
    'Plan the release, check each application, then give the feature to users in steps.',
    ['one-pager', 'release-checklist', 'feature-flags'],
  ],
  [
    'measure',
    'Measure',
    'Compare the result of the release with the success measure of the idea.',
    [],
    { bench: true },
  ],
]

/** The guide page and the one-line summary of each skill. */
const SKILLS = {
  configure: [
    'configure',
    'The livery, the folders, the tracker and the design system of the mock-ups.',
  ],
  tree: ['tree', 'One knowledge base of all the pages, with a tree and a breadcrumb.'],
  idea: ['idea', 'The idea in your words, with the blast radius and rough mock-ups.'],
  'tech-tree': ['tech-tree', 'The ideas in tiers: which idea must come before which.'],
  prd: ['prd', 'The requirements, the criteria, the diagrams and the work items.'],
  adr: ['adr', 'One architecture decision: the options, the choice and the reason.'],
  'design-review': ['design-review', 'The verdicts of the team on the options and the mock-ups.'],
  'one-pager': [
    'one-pager',
    'The release plan in your words: the flag, the steps, the rollback, the risks.',
  ],
  'release-checklist': [
    'release-checklist',
    'The checklist of each application, and a check of each release against it.',
  ],
  ticket: ['tickets', 'One ticket: build, decision or tracking, with size and priority.'],
  tickets: ['tickets', 'A set of tickets from a PRD, in one epic, in dependency order.'],
  'bug-report': [
    'bug-report',
    'One bug: the steps, the expected and the actual result, and the severity.',
  ],
  triage: ['triage', 'Each project and epic, worst first, with a verdict that you approve.'],
  rules: ['rules', 'State machines, enum comparisons and clear text, with hints after each edit.'],
  'switchyard-design': [
    'switchyard',
    'A state machine and a page that people use before the build.',
  ],
  'code-quality': ['code-quality', 'Metrics with IDs and limits, on changed code only.'],
  'review-guide': ['review-guide', 'What the reviewers of one area know, in one file.'],
  'polish-once': [
    'polish-once',
    'Four review passes on the diff, one time. Each finding is fixed.',
  ],
  'polish-loop': ['polish-loop', 'The four passes again, until the diff is stable.'],
  'polish-stack': ['polish-stack', 'A stack of pull requests, polished as one change.'],
  pr: ['pr', 'The pull request, with one inline review for each polish round.'],
  walkthrough: [
    'walkthrough',
    'A test script and a help guide from real screenshots, and a video.',
  ],
  'qa-steps': ['qa-steps', 'A check card for each requirement, with Pass, Fail and Blocked.'],
  'e2e-tests': ['e2e-tests', 'A Gherkin scenario for each PRD criterion.'],
}

/**
 * The steps of the loop that are not skills. The team does them in its own tool, so each step
 * is a thing that a person does, with the time to do it.
 */
const MANUAL = {
  'feature-flags': {
    title: 'feature flags',
    lead: 'Turn on the flag for each group of users, in the flag tool of your team.',
    about:
      'The one-pager names the flag and who gets the feature first. The release checklist makes sure that the flag is there and is off. skillsaw does not change a flag.',
    steps: [
      {
        q: 'Turn on the flag for the first group.',
        note: 'The first group of the one-pager: internal users, a percentage, or a group of customers.',
        when: 'The release check says Ready, and the release is in production.',
      },
      {
        q: 'Watch the alarms and the numbers.',
        note: 'The items of "After the release" in the release checklist of the application.',
        when: 'After each change of the flag.',
      },
      {
        q: 'Give the feature to the next group, or turn off the flag.',
        note: 'To turn off the flag is the rollback of each step, until the point of no rollback of the one-pager.',
        when: 'The numbers stay at their usual level. Else, turn off the flag.',
      },
      {
        q: 'Remove the flag and the old code.',
        note: 'Write a ticket for it with the `ticket` skill.',
        when: 'Each user has the feature, and the team keeps it.',
      },
    ],
  },
}

/** Steps that are not in a question bank. */
const EXTRA = {
  rules: [],
  walkthrough: [
    {
      group: 'Before the capture',
      q: 'Do you approve this feature script: the features of the branch and the steps of each?',
      kind: 'approve',
      opts: ['Approve', 'Change it'],
      rule: 'always',
      when: 'Each time. The capture starts only after you approve.',
    },
  ],
}

/**
 * Example answers for the free-text questions. They come from the `switchyard coverage` run that
 * the examples of the site use. The key is the skill and the start of the question.
 */
const SAMPLES = {
  'idea:What is the idea, in your own words?':
    'After a test run, I want to see which states and transitions of each machine no test reached. Today there is no way to know what the tests miss.',
  'idea:Is there anything else to add?': 'The roadmap item is in SWITCHYARD_PLAN.md, at line 241.',
  'one-pager:What is the title?': '🧭 switchyard coverage',
  'one-pager:What is the overall change, and its purpose?':
    'After a test run, a developer runs `switchyard coverage` and sees the states that no test reached and the transitions that no test took, for each machine.',
  'one-pager:Which parts of the codebase are involved?':
    '@switchyard-ts/test writes the report file. @switchyard-ts/cli adds the command and the page.',
  'one-pager:What are the release logistics?':
    'Three slices: the report file, then the text report, then the page. No flag: it is a new command, and no old command changes.',
  'one-pager:Which interface components change?':
    'One new command and one new page. Nothing changes for a user who does not run it.',
  'one-pager:What are the key risks, from security risks to angry users?':
    'Parallel test workers can write data for the same machine at the same time. A slow recorder makes people turn it off.',
  'one-pager:Which migrations are there?':
    'None. The library has no database. The feature adds one new file format.',
  'one-pager:Which infrastructure changes are there?':
    'None. The command is a part of @switchyard-ts/cli, and CI runs the same gate.',
}

const esc = text =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/** Markdown of one table cell to HTML: code and bold only. */
const md = text =>
  esc(text)
    .replace(/`([^`]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')

/** The cells of one table row. A `\|` stays in its cell. */
const cells = line =>
  line
    .trim()
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map(c => c.trim().replace(/\\\|/g, '|'))

/** The options in one Options cell: the bold labels, else the parts between slashes. */
function options(cell) {
  const bold = [...cell.matchAll(/\*\*([^*]+)\*\*/g)].map(m => m[1].replace(/[.:]$/, ''))
  if (bold.length) return bold
  const ticks = [...cell.matchAll(/(?:^|\. )`([^`]+)`:/g)].map(m => m[1])
  if (ticks.length > 1) return ticks
  const cap = o =>
    o
      .trim()
      .replace(/\.$/, '')
      .replace(/^./, c => c.toUpperCase())
  if (/ \/ /.test(cell)) return cell.split(/ \/ /).map(cap)
  if (/; /.test(cell)) return cell.split(/; /).map(cap)
  return []
}

/** The steps of one question bank, in the order that the agent asks them. */
export function bankSteps(skill, text) {
  const steps = []
  let group = ''
  let head = null
  for (const line of text.split('\n')) {
    const h = /^#{2,3} (.+)/.exec(line)
    if (h) {
      group = h[1].replace(/^Question bank$/, '').trim()
      head = null
      continue
    }
    if (!line.startsWith('|')) {
      if (line.trim()) head = null
      continue
    }
    const row = cells(line)
    if (row.every(c => /^:?-+:?$/.test(c))) continue
    if (!head) {
      head = row.map(c => c.toLowerCase())
      continue
    }
    const col = name => {
      const i = head.findIndex(c => c === name)
      return i < 0 ? undefined : row[i]
    }
    const topic = col('topic')
    const q = (col('question') ?? col('example question') ?? '').replace(/^"|"$/g, '')
    if (!q) continue
    const opt = col('options')
    const skip = col('skip when')
    const ask = col('ask when')
    const rule =
      skip === undefined && ask === undefined
        ? 'always'
        : /\*\*Required\.\*\*|^Never\.?$/.test((skip ?? '').trim())
          ? 'required'
          : ask !== undefined
            ? 'ask'
            : 'skip'
    const when = ask ?? (skip ?? '').replace(/\*\*Required\.\*\*\s*/, '').replace(/^Never\.?$/, '')
    const free = opt === undefined && !topic ? true : /free-text field|in your own words/i.test(q)
    const approve = /^(Do you approve|Is this (path|contract map) correct)/.test(q)
    const multi = /^Multi-select/.test(opt ?? '')
    const kind = free ? 'free' : approve ? 'approve' : multi ? 'multi' : 'choice'
    const sampleKey = Object.keys(SAMPLES).find(
      k => k.startsWith(`${skill}:`) && q.startsWith(k.slice(skill.length + 1)),
    )
    steps.push({
      group,
      topic,
      q: q
        .replace(/ Write (it|your answer) in the free-text field\.?/, '')
        .replace(/ Use lower case.*$/, ''),
      kind,
      opts: free
        ? options(opt ?? '').length
          ? options(opt)
          : ['Does not apply', 'Ask me later']
        : approve && !options(opt ?? '').length
          ? ['Yes', 'Change']
          : options(opt ?? ''),
      note: options(opt ?? '').length || free ? '' : (opt ?? '').replace(/^Multi-select\.\s*/, ''),
      rule: topic ? 'always' : rule,
      when: topic ? `Decides: ${col('what the answer decides')}` : when,
      sample: sampleKey ? SAMPLES[sampleKey] : '',
    })
  }
  return steps
}

/** One step of the loop that is not a skill, in the form of a skill with no guide page. */
function manualEntry(name) {
  const { title, lead, about, steps } = MANUAL[name]
  return {
    name,
    title,
    page: null,
    lead,
    about,
    manual: true,
    steps: steps.map(s => ({
      group: '',
      q: s.q,
      kind: 'manual',
      opts: [],
      note: s.note,
      rule: 'when',
      when: s.when,
      sample: '',
    })),
  }
}

/** All phases, with the skills of each and the steps of each skill. */
export function lifecycle(root) {
  return PHASES.map(([id, title, lead, names, { bench = false } = {}]) => ({
    id,
    title,
    lead,
    bench,
    skills: names.map(name => {
      if (MANUAL[name]) return manualEntry(name)
      const path = join(root, 'skills', name, 'reference', 'interview.md')
      const steps = existsSync(path) ? bankSteps(name, readFileSync(path, 'utf8')) : []
      return {
        name,
        title: name,
        page: SKILLS[name][0],
        lead: SKILLS[name][1],
        manual: false,
        steps: [...steps, ...(EXTRA[name] ?? [])],
      }
    }),
  }))
}

const KIND = {
  free: 'Free text',
  choice: 'Pick one',
  multi: 'Pick any',
  approve: 'Approve',
  manual: 'The team does it',
}
const RULE = {
  required: 'Required',
  always: 'Always',
  skip: 'Skipped when',
  ask: 'Asked when',
  when: 'When',
}

/** The "#" link of a part of the ladder, to share it. */
const link = (id, label) =>
  `<a class="section-link" href="#${id}" aria-label="Link to ${esc(label)}">#</a>`

/** One step where a person is in the loop, at full detail. */
function stepView(s, i, skill) {
  // With `skill`, the step has an id and a "#" link. site.js opens the ladder at the step.
  const id = skill ? `lc-${skill}-${i + 1}` : ''
  const answer =
    s.kind === 'free'
      ? `<span class="lc-field" role="textbox" aria-readonly="true" aria-label="Example answer">${md(s.sample || 'Your answer, in your own words.')}</span>
<span class="lc-opts lc-aside">${s.opts.map(o => `<span class="lc-chip">${esc(o)}</span>`).join('')}</span>`
      : s.opts.length
        ? `<ul class="lc-opts lc-${s.kind}">${s.opts
            .map(
              (o, j) =>
                `<li${j === 0 ? ' class="lc-rec"' : ''}><span class="lc-mark" aria-hidden="true"></span>${md(o)}${j === 0 && s.kind !== 'approve' ? '<em>found in the repo</em>' : ''}</li>`,
            )
            .join('')}</ul>`
        : `<p class="lc-note">${md(s.note || 'The options come from what the agent read.')}</p>`
  const rule = ['skip', 'ask', 'when'].includes(s.rule)
    ? `${RULE[s.rule]}: ${md(s.when)}`
    : `${RULE[s.rule]}${s.when ? `. ${md(s.when)}` : ''}`
  return `<li class="lc-step lc-${s.kind}${s.rule === 'required' || s.rule === 'always' ? ' lc-must' : ''}"${id && ` id="${id}"`}>
<span class="lc-num" aria-hidden="true">${i + 1}</span>
<div class="lc-body">
<p class="lc-meta"><span class="lc-kind">${KIND[s.kind]}</span>${s.topic ? ` · ${esc(s.topic)}` : ''}${s.group ? ` · ${esc(s.group)}` : ''}</p>
<p class="lc-q">${md(s.q)}${id && link(id, `step ${i + 1} of ${skill}`)}</p>
${answer}
<p class="lc-rule">${rule}</p>
</div>
</li>`
}

/** The steps of one skill: read, the human steps, write. A step with no skill: the team. */
function stepsView(skill, linked = false) {
  const human = skill.steps.length
    ? skill.steps.map((s, i) => stepView(s, i, linked ? skill.name : '')).join('\n')
    : `<li class="lc-step lc-none"><span class="lc-num" aria-hidden="true">–</span><div class="lc-body"><p class="lc-q">No questions</p><p class="lc-rule">The rules and the hints run on each edit. A person reads the hints in the diff.</p></div></li>`
  const first = skill.manual
    ? `<li class="lc-step lc-agent"><span class="lc-num" aria-hidden="true">↳</span><div class="lc-body"><p class="lc-q">No skill: the team does this step</p><p class="lc-rule">${md(skill.about)}</p></div></li>`
    : `<li class="lc-step lc-agent"><span class="lc-num" aria-hidden="true">↳</span><div class="lc-body"><p class="lc-q">The agent reads the repo first</p><p class="lc-rule">The code, the diff, the linked pages and the config. Each answer that it finds is the first option.</p></div></li>`
  return `<ol class="lc-steps">
${first}
${human}
</ol>`
}

/** The text of a phase on the bench, in place of its skills. */
const BENCH = {
  tag: 'On the bench',
  lead: 'The skills of this phase are in work. No release has them yet.',
  text: 'They will compare the numbers after a release with the success measure of the idea: a usage number, the support tickets, a user quote or the revenue.',
}

const tag = text => `<em class="lc-tag">${esc(text)}</em>`

const count = skill => {
  const n = `${skill.steps.length} ${skill.steps.length === 1 ? 'step' : 'steps'}`
  if (skill.manual) return `${n} for the team`
  const must = skill.steps.filter(s => s.rule === 'required' || s.rule === 'always').length
  const free = skill.steps.filter(s => s.kind === 'free').length
  return `${n}${must ? ` · ${must} always` : ''}${free ? ` · ${free} free text` : ''}`
}

/** The link to the guide page of a skill. A step with no skill has no guide page. */
const guideLink = (s, cls, text) =>
  s.page ? `<a${cls ? ` class="${cls}"` : ''} href="guide/${s.page}.html">${text}</a>` : ''

/** One card of the kanban: a skill, or a step that is not a skill. */
const cardView =
  s => `<details class="lc-card${s.manual ? ' lc-manual' : ''}" data-skill="${s.name}"${s.name === 'one-pager' ? ' data-start' : ''}>
<summary><b>${esc(s.title)}</b><span>${esc(s.lead)}</span><span class="lc-count">${count(s)}</span>${s.manual ? tag('No skill') : ''}
<span class="lc-dots" aria-hidden="true">${s.steps.map(x => `<i class="lc-d-${x.kind}${x.rule === 'required' || x.rule === 'always' ? ' lc-must' : ''}"></i>`).join('')}</span></summary>
${stepsView(s)}
${guideLink(s, 'lc-more', 'The guide, with a real run →')}
<span class="lc-count lc-head">${count(s)}</span>
</details>`

/** One column for each phase. Each skill is a card that opens to its steps. */
export function kanbanView(data) {
  return `<div class="lc-board" data-lifecycle="kanban">
${data
  .map(
    (p, i) => `<section class="lc-col${p.bench ? ' lc-bench' : ''}" aria-labelledby="lc-${p.id}">
<h3 id="lc-${p.id}"><span class="lc-n">${i + 1}</span>${esc(p.title)} <small>${p.skills.length}</small></h3>
<p class="lc-lead">${esc(p.lead)}</p>
${p.bench ? `${tag(BENCH.tag)}\n<p class="lc-lead">${esc(BENCH.lead)} ${esc(BENCH.text)}</p>` : p.skills.map(cardView).join('\n')}
</section>`,
  )
  .join('\n')}
</div>
<div class="lc-detail lc-panel" aria-live="polite"></div>
${legend()}`
}

/** The entry and the panel of a phase on the bench, so that a click on it shows text. */
const benchPick = p =>
  `<li><button type="button" class="lc-pick lc-bench" data-skill="bench-${p.id}"><b>${esc(BENCH.tag)}</b><span>${esc(BENCH.lead)}</span></button></li>`

const benchPanel =
  p => `<section data-skill="bench-${p.id}" class="lc-bench" aria-label="${esc(p.title)}, on the bench">
<header><h3>${esc(p.title)}</h3>${tag(BENCH.tag)}</header>
<ol class="lc-steps">
<li class="lc-step lc-none"><span class="lc-num" aria-hidden="true">–</span><div class="lc-body"><p class="lc-q">${esc(BENCH.lead)}</p><p class="lc-rule">${esc(BENCH.text)}</p></div></li>
</ol>
</section>`

/** Phases, then the skills of a phase, then the steps of a skill, from left to right. */
export function ladderView(data) {
  const first = data[1]
  return `<div class="lc-ladder" data-lifecycle="ladder">
<ol class="lc-rung lc-phases" aria-label="Phases">
${data
  .map(
    (p, i) =>
      `<li><button type="button" class="lc-pick${p.bench ? ' lc-bench' : ''}" data-phase="${p.id}" aria-pressed="${p === first}"><span class="lc-n">${i + 1}</span><b>${esc(p.title)}</b><span>${esc(p.lead)}</span>${p.bench ? tag(BENCH.tag) : ''}</button></li>`,
  )
  .join('\n')}
</ol>
<div class="lc-rung lc-skills">
${data
  .map(
    p => `<ol data-phase="${p.id}" aria-label="Skills of ${esc(p.title)}">
${
  p.bench
    ? benchPick(p)
    : p.skills
        .map(
          s =>
            `<li><button type="button" class="lc-pick${s.manual ? ' lc-manual' : ''}" data-skill="${s.name}"><b>${esc(s.title)}</b><span>${esc(s.lead)}</span><span class="lc-count">${count(s)}</span>${s.manual ? tag('No skill') : ''}</button></li>`,
        )
        .join('\n')
}
</ol>`,
  )
  .join('\n')}
</div>
<div class="lc-rung lc-detail">
${data
  .flatMap(p =>
    p.bench
      ? [benchPanel(p)]
      : p.skills.map(
          s => `<section data-skill="${s.name}" id="lc-${s.name}"${s.manual ? ' class="lc-manual"' : ''} aria-label="Steps of ${esc(s.title)}">
<header><h3>${esc(s.title)}${link(`lc-${s.name}`, `the steps of ${s.title}`)}</h3><span>${count(s)}</span>${s.manual ? tag('No skill') : guideLink(s, '', 'The guide →')}</header>
${stepsView(s, true)}
</section>`,
        ),
  )
  .join('\n')}
</div>
</div>
${legend()}`
}

const legend = () =>
  `<p class="lc-legend"><span><i class="lc-d-choice lc-must"></i>Asked each time</span><span><i class="lc-d-choice"></i>Asked only when the repo does not say</span><span><i class="lc-d-free lc-must"></i>Free text, in your words</span><span><i class="lc-d-approve lc-must"></i>You approve before it acts</span><span><i class="lc-d-manual"></i>The team does it, with no skill</span></p>`

export const lifecycleView = (root, form) =>
  (form === 'ladder' ? ladderView : kanbanView)(lifecycle(root))
