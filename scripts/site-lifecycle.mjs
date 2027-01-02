// The lifecycle map of the marketing page: the phases, the skills of each phase, and each step
// of a skill where a person is in the loop.
//
// The steps come from the question bank of each skill (`skills/<name>/reference/interview.md`),
// so the map changes when a bank changes. Two views use the same data:
//
//   <!--@lifecycle kanban-->     one column for each phase, a card for each skill
//   <!--@lifecycle ladder-->     phases, then skills, then steps, from left to right
//   <!--@lifecycle workflows-->  three workflows (a feature, a quick win, a bug report), then
//                                the stops of each, then the steps, in the form of the ladder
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
    ['configure', 'feature', 'quick-win', 'bug', 'next', 'tree', 'publish'],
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
    ['bug-report', 'ticket', 'tickets', 'triage'],
  ],
  [
    'build',
    'Build',
    'Write the code: a test first for each criterion, and rules that the agent follows each time.',
    [
      'quick',
      'repro',
      'implement',
      'build-component',
      'build-backend',
      'build-integration',
      'rules',
    ],
  ],
  [
    'review',
    'Review',
    'Measure the change, fix the findings, and show the record.',
    [
      'code-quality',
      'review-guide',
      'polish-once',
      'polish-loop',
      'polish-stack',
      'pr',
      'remediate-comments',
      'lessons',
    ],
  ],
  [
    'prove',
    'Prove',
    'Show that each feature works, with real screenshots and real test runs.',
    ['walkthrough', 'qa-steps', 'e2e-tests', 'test-audit'],
  ],
  [
    'rollout',
    'Rollout',
    'Plan the release, check before and after the deploy, then give the feature to users in steps.',
    ['one-pager', 'land', 'deploy:check', 'deploy:run', 'release-checklist', 'feature-flags'],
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
  feature: ['feature', 'Start a feature: the check that it is one, then the idea.'],
  'quick-win': ['quick-win', 'Start a small change on the change ladder.'],
  bug: ['bug', 'Start a bug: the report, then the test that fails.'],
  next: ['next', 'The status of a feature or a bug, and the skill of its next step.'],
  publish: ['publish', 'One page as a Notion page or a Linear document, with a link back.'],
  idea: ['idea', 'The idea in your words, with the blast radius and rough mock-ups.'],
  'tech-tree': ['tech-tree', 'The ideas in tiers: which idea must come before which.'],
  prd: ['prd', 'The requirements, the criteria, the diagrams and the work items.'],
  adr: ['adr', 'One architecture decision: the options, the choice and the reason.'],
  'design-review': ['design-review', 'The verdicts of the team on the options and the mock-ups.'],
  'one-pager': [
    'one-pager',
    'The release plan in your words: the flag, the steps, the rollback, the risks.',
  ],
  land: [
    'land',
    'A verifier that did not write the code runs each change. Then the stack merges from the bottom up.',
  ],
  'deploy:check': [
    'deploy',
    'Before the code goes out: the database, the settings, CI and the flag.',
  ],
  'deploy:run': ['deploy', 'The steps of the target, in order, after your yes.'],
  'release-checklist': [
    'release-checklist',
    'After the deploy: the health checks, the errors and the Q/A steps. It must pass before the flag.',
  ],
  'bug-report': [
    'bug-report',
    'The bug in the words of the reporter, with the screenshots, the video and the logs.',
  ],
  repro: ['repro', 'One test that fails with the symptom, before the fix.'],
  quick: ['quick', 'The change ladder: Patch, Fix or Win, and only the steps of the rung.'],
  implement: [
    'implement',
    'Each acceptance criterion with a test first. The full gate before each push.',
  ],
  'build-component': [
    'build-component',
    'One reusable component with its harness and each of its states.',
  ],
  'build-backend': [
    'build-backend',
    'One unit of the back end. The data model is separate from the endpoints.',
  ],
  'build-integration': [
    'build-integration',
    'One flow of the user, proved through harnesses from the screen to the database.',
  ],
  ticket: ['tickets', 'One ticket: build, decision or tracking, with size and priority.'],
  tickets: ['tickets', 'A set of tickets from a PRD, in one epic, in dependency order.'],
  triage: ['triage', 'Each project and epic, worst first, with a verdict that you approve.'],
  rules: ['rules', 'State machines, enum comparisons and clear text, with hints after each edit.'],
  'switchyard-design': [
    'switchyard',
    'A state machine and a page that people use before the build.',
  ],
  'code-quality': ['code-quality', 'Metrics with IDs and limits, on changed code only.'],
  'review-guide': [
    'review-guide',
    'What the reviewers of one area know, in one file. A hint names it to the coder.',
  ],
  'polish-once': [
    'polish-once',
    'Four review passes on the diff, one time. Each finding is fixed.',
  ],
  'polish-loop': ['polish-loop', 'The four passes again, until the diff is stable.'],
  'polish-stack': ['polish-stack', 'A stack of pull requests, polished as one change.'],
  pr: ['pr', 'The pull request, with one inline review for each polish round.'],
  'remediate-comments': [
    'remediate-comments',
    'Each review comment gets a verdict, a fix in its own commit and a reply.',
  ],
  lessons: [
    'lessons',
    'The mistakes that come back, each with a type, a lint or a test that stops it.',
  ],
  walkthrough: [
    'walkthrough',
    'A test script and a help guide from real screenshots, and a video.',
  ],
  'qa-steps': ['qa-steps', 'A check card for each requirement, with Pass, Fail and Blocked.'],
  'e2e-tests': [
    'e2e-tests',
    'A Gherkin scenario for each PRD criterion, on local, test, staging and production.',
  ],
  'test-audit': ['test-audit', 'The tests that stay green when the product is broken.'],
}

/** A part of one skill: the steps of one group of its bank, with a title of its own. */
const PARTS = {
  'deploy:check': { skill: 'deploy', group: 'The deploy checklist', title: 'deploy checklist' },
  'deploy:run': { skill: 'deploy', group: 'The deploy of the code', title: 'deploy code' },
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
      'The one-pager names the flag and who gets the feature first. The deploy checklist makes sure that the flag is there and is off. skillsaw does not change a flag.',
    steps: [
      {
        q: 'Turn on the flag for the first group.',
        note: 'The first group of the one-pager: internal users, a percentage, or a group of customers.',
        when: 'The release checklist of the deploy says Done.',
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
  'bug-report:What is the title?':
    '🐞 the search box of the site is empty when the page opens from a file',
  'bug-report:What happened, in your own words?':
    'I opened site/index.html from the file system to check a change. The top bar has no search box. The console says `Access to script at file:///…/vendor/scribe-palette/palette.js from origin null has been blocked by CORS policy`.',
  'bug-report:What did you expect to happen, in your own words?':
    'The search box shows in the top bar, as it does on ember-workbench.dev/skillsaw/.',
  'bug-report:Which steps make it happen?':
    '1. Run `pnpm site`. 2. Open site/index.html from the file system in Chromium. 3. Look at the top bar, next to the theme button.',
  'bug-report:Do you have screenshots?': {
    text: 'The top bar from the file, and the same bar over http, side by side.',
    files: ['nav-from-file.png', 'nav-over-http.png'],
  },
  'bug-report:Do you have a screen recording or a video link?': {
    text: 'A recording of the page from the file: the search box never loads.',
    files: ['search-box-missing.webm'],
  },
  'bug-report:Do you have logs, console output or a network capture?': {
    text: 'The console of the page: two errors, both about palette.js.',
    files: ['console.log'],
  },
  'bug-report:Where did it happen?':
    'The built site of the branch, Chromium 158 on Linux. The page is a local file.',
  'bug-report:Which account or role did you use, and which feature flags were on?':
    'No account and no flags: the site is static.',
  'bug-report:How often does it happen': 'Always from a file. Never over http or https.',
  'bug-report:Who does it stop, and how badly?':
    'Only a person who checks a site change from the file system. The rest of the page works.',
  'bug-report:Is there a way around it, in your own words?':
    'Yes. Serve the folder over http, for example `python3 -m http.server -d site`.',
  'bug-report:Is there anything else to add?':
    'The palette loads as a module script. A browser gives a file the origin null, and it refuses a module script from that origin.',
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
    .replace(/`(?:(?:\.\.\/)+(?=procedures\/))?([^`]+)`/g, '<code>$1</code>')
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
    const sample = sampleKey ? SAMPLES[sampleKey] : ''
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
      sample: typeof sample === 'string' ? sample : sample.text,
      files: typeof sample === 'string' ? [] : sample.files,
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
      files: [],
    })),
  }
}

/** One entry of the map: a skill, a part of a skill, or a step that is not a skill. */
function entry(root, name) {
  if (MANUAL[name]) return manualEntry(name)
  const part = PARTS[name]
  const skill = part?.skill ?? name
  const path = join(root, 'skills', skill, 'reference', 'interview.md')
  const steps = existsSync(path) ? bankSteps(skill, readFileSync(path, 'utf8')) : []
  return {
    name,
    title: part?.title ?? name,
    page: SKILLS[name][0],
    lead: SKILLS[name][1],
    manual: false,
    steps: [...(part ? steps.filter(s => s.group === part.group) : steps), ...(EXTRA[name] ?? [])],
  }
}

/** All phases, with the skills of each and the steps of each skill. */
export function lifecycle(root) {
  return PHASES.map(([id, title, lead, names, { bench = false } = {}]) => ({
    id,
    title,
    lead,
    bench,
    skills: names.map(name => entry(root, name)),
  }))
}

/**
 * The three workflows of the change ladder, each with its rung. Each stop is an entry of the map
 * with the note of its workflow in place of its lead.
 */
const FLOWS = [
  [
    'feature',
    'A new feature',
    'Feature',
    'The full chain: the plan, the tickets, the code, the reviews and the proof. Then the six steps of the rollout.',
    [
      ['feature', 'One command starts the feature. It looks for open work first.'],
      ['idea', 'The idea in your words. The change is too large for the ladder.'],
      ['prd', 'The requirements and the work items, from the idea.'],
      ['tickets', 'One small ticket for each component, back-end unit and integration.'],
      [
        'implement',
        'A failing test, the code and a commit for each criterion. The full gate before each push.',
      ],
      ['build-component', 'The small reusable parts first. No screen uses them yet.'],
      ['build-backend', 'The data model, then the contract, then each operation.'],
      ['build-integration', 'One flow that joins the parts, compared with its design.'],
      ['pr', 'One pull request for each ticket, on the branch of the ticket before it.'],
      [
        'polish-stack',
        'The full stack as one change, with the contracts between the layers checked.',
      ],
      [
        'remediate-comments',
        'One commit and one reply for each review comment of the team. You approve the push.',
      ],
      ['qa-steps', 'A check card for each requirement, for the tester.'],
      ['one-pager', 'The flag, the release steps and the rollback, in your words.'],
      [
        'land',
        'Each layer runs on a fresh verifier, then merges: the bottom one first, with green checks.',
      ],
      ['deploy:check', 'The flag is there and off. Each database item blocks.'],
      ['deploy:run', 'The migrations first, then the code.'],
      ['release-checklist', 'The health checks, an hour of low errors, and the Q/A steps.'],
      ['feature-flags', 'Only after the release checklist says Done.'],
    ],
  ],
  [
    'quick-win',
    'A quick win',
    'Win',
    'A small new behavior. The test first, one polish, a changeset, then the deploy with its two checklists.',
    [
      [
        'quick-win',
        'One command starts the change. A bug or a large change goes to its own process.',
      ],
      ['quick', 'The ladder says Win: 120 lines in 4 files, and no rule moves it up.'],
      ['pr', 'The pull request, with the label rung:win.'],
      ['polish-once', 'One round at medium.'],
      ['land', 'One verifier, green checks, then the merge.'],
      ['deploy:check', 'CI passed. No migration, so the database items skip.'],
      ['deploy:run', 'The steps of the target, after your yes.'],
      ['release-checklist', 'The health checks, and an hour of low errors.'],
    ],
  ],
  [
    'bug',
    'A bug report',
    'Fix',
    'From the words and the files of the reporter to a test that fails, the fix and the deploy.',
    [
      ['bug', 'One command starts the bug. It looks for a report of the same bug first.'],
      [
        'bug-report',
        'Thirteen free-text questions. Each answer can be a screenshot, a video or a log.',
      ],
      ['repro', 'One test that fails with the symptom of the bug page.'],
      ['quick', 'The ladder says Fix. A migration or auth moves it to Win.'],
      ['pr', 'The pull request, with the label rung:fix.'],
      ['polish-once', 'One round at medium.'],
      ['land', 'A verifier does the steps of the report again. Then the merge.'],
      ['deploy:check', 'CI passed. The items of the rung Fix run.'],
      ['deploy:run', 'The steps of the target, after your yes.'],
      ['release-checklist', 'A smoke test on the deploy. Then the bug page says Released.'],
    ],
  ],
]

/**
 * The workflows. Each one has the phases of the map that its stops are in, in the order of the
 * map, and each phase keeps its number on the map.
 */
export function workflows(root) {
  return FLOWS.map(([id, title, rung, lead, stops]) => {
    const phases = []
    for (const [name, note] of stops) {
      const at = PHASES.findIndex(([, , , names]) => names.includes(name))
      if (at < 0) throw new Error(`The stop ${name} of ${id} is in no phase of the map`)
      const [phase, phaseTitle, phaseLead] = PHASES[at]
      if (phases.at(-1)?.id !== phase)
        phases.push({ id: phase, n: at + 1, title: phaseTitle, lead: phaseLead, skills: [] })
      phases.at(-1).skills.push({ ...entry(root, name), key: `${id}/${name}`, lead: note })
    }
    return { id, title, rung, lead, phases }
  })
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

/** The kind of an attached file, from its extension: an image, a video, or text. */
const fileKind = name =>
  /\.(png|jpe?g|gif|webp|svg)$/i.test(name)
    ? 'image'
    : /\.(mp4|webm|mov)$/i.test(name)
      ? 'video'
      : 'text'

/** The files that the person attached to an answer. */
const filesView = (files = []) =>
  files.length
    ? `<span class="lc-files">${files.map(f => `<span class="lc-file lc-file-${fileKind(f)}"><span class="lc-file-kind">${fileKind(f)}</span>${esc(f)}</span>`).join('')}</span>`
    : ''

/** The "#" link of a part of the ladder, to share it. */
const link = (id, label) =>
  `<a class="section-link" href="#${id}" aria-label="Link to ${esc(label)}">#</a>`

/** One step where a person is in the loop, at full detail. */
function stepView(s, i, skill, stem = skill) {
  // With `skill`, the step has an id and a "#" link. site.js opens the ladder at the step.
  const id = skill ? `lc-${stem}-${i + 1}` : ''
  const answer =
    s.kind === 'free'
      ? `<span class="lc-field" role="textbox" aria-readonly="true" aria-label="Example answer">${md(s.sample || 'Your answer, in your own words.')}</span>${filesView(s.files)}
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

/** The skills that ask their free-text questions before they read the code. */
const ASKS_FIRST = ['bug-report']

/** The steps of one skill: read, the human steps, write. A step with no skill: the team. */
function stepsView(skill, stem = '') {
  const human = skill.steps.length
    ? skill.steps.map((s, i) => stepView(s, i, stem && skill.name, stem)).join('\n')
    : `<li class="lc-step lc-none"><span class="lc-num" aria-hidden="true">–</span><div class="lc-body"><p class="lc-q">No questions</p><p class="lc-rule">The rules and the hints run on each edit. A person reads the hints in the diff.</p></div></li>`
  const first = skill.manual
    ? `<li class="lc-step lc-agent"><span class="lc-num" aria-hidden="true">↳</span><div class="lc-body"><p class="lc-q">No skill: the team does this step</p><p class="lc-rule">${md(skill.about)}</p></div></li>`
    : ASKS_FIRST.includes(skill.name)
      ? `<li class="lc-step lc-agent"><span class="lc-num" aria-hidden="true">↳</span><div class="lc-body"><p class="lc-q">The agent asks first, then reads the repo</p><p class="lc-rule">Your answers tell it where to read. Then it reads the code and the version, and marks each fact that it adds with its source.</p></div></li>`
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

/**
 * Phases, then the skills of a phase, then the steps of a skill, from left to right. The
 * workflows use the same form: a workflow, then its stops, then the steps of a stop.
 */
export function ladderView(
  data,
  { label = 'Phases', start = data[1], cls = '', level = 3, legend: withLegend = true } = {},
) {
  const key = s => s.key ?? s.name
  // The id stem of a skill: its key, with "-" for the "/" of a workflow stop.
  const stem = s => key(s).replace(/\//g, '-')
  const h = `h${level}`
  return `<div class="lc-ladder${cls}" data-lifecycle="ladder">
<ol class="lc-rung lc-phases" aria-label="${esc(label)}">
${data
  .map(
    (p, i) =>
      `<li><button type="button" class="lc-pick${p.bench ? ' lc-bench' : ''}" data-phase="${p.id}" aria-pressed="${p === start}"><span class="lc-n">${p.n ?? i + 1}</span><b>${esc(p.title)}</b><span>${esc(p.lead)}</span>${p.bench ? tag(BENCH.tag) : ''}</button></li>`,
  )
  .join('\n')}
</ol>
<div class="lc-rung lc-skills">
${data
  .map(
    p => `<ol data-phase="${p.id}" aria-label="${p.skills[0]?.key ? 'Stops' : 'Skills'} of ${esc(p.title)}">
${
  p.bench
    ? benchPick(p)
    : p.skills
        .map(
          s =>
            `<li><button type="button" class="lc-pick${s.manual ? ' lc-manual' : ''}" data-skill="${key(s)}"><b>${esc(s.title)}</b><span>${esc(s.lead)}</span><span class="lc-count">${count(s)}</span>${s.manual ? tag('No skill') : ''}</button></li>`,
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
          s => `<section data-skill="${key(s)}" id="lc-${stem(s)}"${s.manual ? ' class="lc-manual"' : ''} aria-label="Steps of ${esc(s.title)}">
<header><${h}>${esc(s.title)}${link(`lc-${stem(s)}`, `the steps of ${s.title}`)}</${h}><span>${count(s)}</span>${s.manual ? tag('No skill') : guideLink(s, '', 'The guide →')}</header>
${stepsView(s, stem(s))}
</section>`,
        ),
  )
  .join('\n')}
</div>
</div>
${withLegend ? legend() : ''}`
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/**
 * The three workflows, one map for each, in the form of the skills map: the phases of the
 * workflow, its stops, then the steps of a stop. The first phase of each map is open.
 */
const flowView = f => `<div class="lc-flow" id="workflow-${f.id}">
<div class="lc-flow-head">
<div class="lc-flow-title"><h3 id="workflow-${f.id}-title">${esc(f.title)}</h3>${tag(`Rung: ${f.rung}`)}<span class="lc-count">${plural(f.phases.length, 'phase')} · ${plural(
  f.phases.reduce((n, p) => n + p.skills.length, 0),
  'stop',
)}</span></div>
<p>${esc(f.lead)}</p>
</div>
${ladderView(f.phases, {
  label: `Phases of ${f.title}`,
  start: f.phases[0],
  cls: ' lc-flows',
  level: 4,
  legend: false,
})}
</div>`

export const workflowsView = root => `${workflows(root).map(flowView).join('\n')}
${legend()}`

/**
 * The type of work, as tabs above the skills map: All skills (the full map), then one map for
 * each workflow. The tabs of `site.js` switch the panels. One legend serves the four maps.
 */
export const tabsView = root => {
  const flows = workflows(root)
  const panes = [
    {
      id: 'all',
      title: 'All skills',
      note: 'The full map',
      body: ladderView(lifecycle(root), { legend: false }),
    },
    ...flows.map(f => ({ id: f.id, title: f.title, note: `Rung: ${f.rung}`, body: flowView(f) })),
  ]
  return `<div class="lc-work" data-tabs>
<div role="tablist" aria-label="The type of work">
${panes
  .map(
    (p, i) =>
      `<button type="button" role="tab" id="work-${p.id}" aria-controls="work-${p.id}-panel" aria-selected="${i === 0}">${esc(p.title)}<span>${esc(p.note)}</span></button>`,
  )
  .join('\n')}
</div>
${panes
  .map(
    (p, i) =>
      `<div role="tabpanel" id="work-${p.id}-panel" aria-labelledby="work-${p.id}"${i ? ' hidden' : ''}>
${p.body}
</div>`,
  )
  .join('\n')}
</div>
${legend()}`
}

const legend = () =>
  `<p class="lc-legend"><span><i class="lc-d-choice lc-must"></i>Asked each time</span><span><i class="lc-d-choice"></i>Asked only when the repo does not say</span><span><i class="lc-d-free lc-must"></i>Free text, in your words</span><span><i class="lc-d-approve lc-must"></i>You approve before it acts</span><span><i class="lc-d-manual"></i>The team does it, with no skill</span></p>`

export const lifecycleView = (root, form) =>
  form === 'tabs'
    ? tabsView(root)
    : form === 'workflows'
      ? workflowsView(root)
      : (form === 'ladder' ? ladderView : kanbanView)(lifecycle(root))
