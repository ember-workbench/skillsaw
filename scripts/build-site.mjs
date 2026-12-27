// Builds the pages of the site from their sources.
//
//   node scripts/build-site.mjs
//
// Sources:  site/_src/pages/**/*.html   the text of each page, with `<!--@name args-->` directives
//           site/examples/interviews/   the interview record of each example run
//           site/examples/pr/           the pull request text and the round comments
//           site/examples/review-guide/ a review, and the example run of each starter
//           skills/review-guide/starters/   the text of each starter
//           skills/README.md            the table of the config keys
// Output:   site/index.html, site/guide/*.html, site/sitemap.xml, site/llms.txt,
//           site/workbench-footer.css, workbench-landing.css and workbench-guide.css (copies of
//           the CSS of the kit in scripts/workbench-footer/)
//
// The output is committed, because GitHub Pages publishes site/ with no build step. The pages
// use no `fetch`, so they also work from `file://`. Two runs give the same bytes. The build
// highlights each code block (scripts/highlight.mjs), so a page loads no highlighter.
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { highlight, highlightBlocks } from './highlight.mjs'
import { interviewMap, mapTotal } from './site-interview-map.mjs'
import { lifecycleView } from './site-lifecycle.mjs'
import { renderFooter, renderHeader } from './workbench-footer/footer.mjs'

const ORIGIN = 'https://ember-workbench.dev/skillsaw/'
const GITHUB = 'https://github.com/ember-workbench/skillsaw'
const NPM = 'https://www.npmjs.com/package/@skillsaw/cli'

// The guide, in reading order. A group is one heading of the side menu.
const GUIDE = [
  [
    'Start',
    ['index', 'configure', 'feature', 'quick-win', 'bug', 'next', 'tree', 'publish', 'templates'],
  ],
  ['Plan', ['idea', 'tech-tree', 'prd', 'adr', 'design-review']],
  ['Track', ['bug-report', 'ticket', 'tickets', 'triage']],
  [
    'Build',
    ['quick', 'repro', 'implement', 'build-component', 'build-backend', 'build-integration'],
  ],
  [
    'Review',
    [
      'code-quality',
      'review-guide',
      'polish-once',
      'polish-loop',
      'polish-stack',
      'pr',
      'remediate-comments',
    ],
  ],
  ['Prove', ['walkthrough', 'qa-steps', 'e2e-tests']],
  ['Rollout', ['one-pager', 'deploy', 'release-checklist']],
  ['More', ['rules', 'switchyard']],
]
const GUIDE_PAGES = GUIDE.flatMap(([, names]) => names)

const esc = text =>
  String(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')

/**
 * Text with backticks, `**`, links and the tags `<sub>` and `<br>` of a GitHub review body, to
 * safe HTML. A link or a tag in backticks stays text. Each other tag stays text.
 */
export function inline(text) {
  const code = []
  return esc(text)
    .replace(/`([^`]+)`/g, (_, c) => `\u0000${code.push(c) - 1}\u0000`)
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(
      /\[((?:\\.|[^\]\\])+)\]\((https?:\/\/[^\s)]+)\)/g,
      (_, label, url) => `<a href="${url}">${label.replace(/\\([[\]])/g, '$1')}</a>`,
    )
    .replace(/&lt;(\/?)sub&gt;/g, '<$1sub>')
    .replace(/&lt;br&gt;/g, '<br>')
    .replace(
      /\u0000(\d+)\u0000/g,
      (_, i) => `<code>${code[i].replace(/^(\.\.\/)+(?=procedures\/)/, '')}</code>`,
    )
}

/**
 * Each h2 and h3 of a guide page gets an id and a link to itself (BRAND.md section 12). The link
 * holds the heading text, so the search index and a screen reader get the text with no "#".
 */
export function anchorHeadings(html) {
  const ids = new Set([...html.matchAll(/\bid="([^"]+)"/g)].map(m => m[1]))
  const unique = base => {
    let id = base
    for (let n = 2; ids.has(id); n++) id = `${base}-${n}`
    ids.add(id)
    return id
  }
  return html.replace(
    /<h([23])((?: id="([^"]+)")?)>([\s\S]*?)<\/h\1>/g,
    (all, level, attr, id, text) => {
      const slug = text
        .replace(/<[^>]+>/g, '')
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '')
      id ??= unique(slug || 'section')
      return `<h${level} id="${id}"><a class="anchor" href="#${id}">${text}</a></h${level}>`
    },
  )
}

// The cells of one Markdown table row. A `|` in backticks is not a cell border.
function cells(row) {
  const out = ['']
  let code = false
  for (const ch of row.trim().replace(/^\||\|$/g, '')) {
    if (ch === '`') code = !code
    if (ch === '|' && !code) out.push('')
    else out[out.length - 1] += ch
  }
  return out.map(c => c.trim())
}

const tableRows = text =>
  text
    .split('\n')
    .filter(l => l.startsWith('|') && !/^\|[\s|:-]+\|$/.test(l))
    .map(cells)

/**
 * The Markdown of the pull request text and the round comments, to HTML.
 * shortcut: headings, paragraphs, lists, task lists, tables, rules and the details block of a
 * review body only, with no line that is an HTML comment; add code fences when a source file
 * uses them.
 */
export function markdown(text) {
  const blocks = []
  for (const line of text.split('\n')) {
    const last = blocks[blocks.length - 1]
    const item = /^- (?:\[([ x])\] )?(.*)$/.exec(line)
    const heading = /^(#+) (.*)$/.exec(line)
    const details = /^<details><summary>(.*)<\/summary>$/.exec(line.trim())
    if (!line.trim()) blocks.push(null)
    // GitHub shows no HTML comment, such as the polish marker of a review body.
    else if (/^<!--.*-->$/.test(line.trim())) continue
    else if (details)
      blocks.push({ type: 'raw', html: `<details><summary>${inline(details[1])}</summary>` }, null)
    else if (line.trim() === '</details>') blocks.push({ type: 'raw', html: '</details>' }, null)
    else if (/^-{3,}$/.test(line.trim())) blocks.push({ type: 'raw', html: '<hr>' }, null)
    else if (heading) blocks.push({ type: 'h', level: heading[1].length, text: heading[2] }, null)
    else if (line.startsWith('|')) {
      if (last?.type === 'table') last.rows.push(line)
      else blocks.push({ type: 'table', rows: [line] })
    } else if (item) {
      const entry = { task: item[1], text: item[2] }
      if (last?.type === 'ul') last.items.push(entry)
      else blocks.push({ type: 'ul', items: [entry] })
    } else if (last?.type === 'ul') last.items[last.items.length - 1].text += ` ${line.trim()}`
    else if (last?.type === 'p') last.text += ` ${line.trim()}`
    else blocks.push({ type: 'p', text: line.trim() })
  }
  return blocks
    .filter(Boolean)
    .map(b => {
      if (b.type === 'raw') return b.html
      if (b.type === 'h') {
        const tag = b.level === 2 ? 'h5' : 'h4'
        return `<${tag}>${inline(b.text)}</${tag}>`
      }
      if (b.type === 'p') return `<p>${inline(b.text)}</p>`
      if (b.type === 'ul') {
        const items = b.items.map(i => {
          const cls = i.task === undefined ? '' : ` class="task${i.task === 'x' ? ' done' : ''}"`
          return `<li${cls}>${inline(i.text)}</li>`
        })
        return `<ul>\n${items.join('\n')}\n</ul>`
      }
      const [head, ...rows] = tableRows(b.rows.join('\n'))
      return table(head, rows)
    })
    .join('\n')
}

function table(head, rows) {
  const tr = (row, tag) => `<tr>${row.map(c => `<${tag}>${inline(c)}</${tag}>`).join('')}</tr>`
  return `<div class="table-wrap" tabindex="0" role="group" aria-label="Table"><table>
<thead>${tr(head, 'th')}</thead>
<tbody>
${rows.map(r => tr(r, 'td')).join('\n')}
</tbody>
</table></div>`
}

// Tabs. With no script, each panel shows below the others.
function tabs(id, label, panels, first = 0) {
  const buttons = panels.map(
    ([name], i) =>
      `<button type="button" role="tab" id="${id}-tab-${i}" aria-controls="${id}-panel-${i}" aria-selected="${i === first}">${name}</button>`,
  )
  const bodies = panels.map(
    ([, html], i) =>
      `<div role="tabpanel" id="${id}-panel-${i}" aria-labelledby="${id}-tab-${i}" tabindex="0">\n${html}\n</div>`,
  )
  return `<div class="tabs" data-tabs>
<div role="tablist" aria-label="${esc(label)}">
${buttons.join('\n')}
</div>
${bodies.join('\n')}
</div>`
}

const label = (name, n) => `${name} <span class="count">${n}</span>`

function askedCard(q, n, total) {
  if (!q.options)
    return `<article class="q">
<p class="q-head">${q.header ? `<span class="chip">${inline(q.header)}</span> ` : ''}<span class="q-n">Question ${n} of ${total}</span></p>
<p class="q-text">${inline(q.question)}</p>
<ul class="opts">
<li class="opt is-chosen"><span class="radio" aria-hidden="true"></span><div><p class="opt-name"><strong>${inline(q.answer)}</strong> <span class="badge chosen">Chosen</span></p><p>The options of this question are not recorded. This is the answer of the owner.</p></div></li>
</ul>
${q.note ? `<p class="q-note"><strong>Note.</strong> ${inline(q.note)}</p>` : ''}
</article>`
  const clean = text => text.replace(/ \(Recommended\)$/, '')
  const recommended = q.recommendedAsShown ?? clean(q.options.find(o => o.recommended)?.label ?? '')
  const chosen = q.options.some(o => clean(o.label) === q.answer) && !q.freeText
  const options = q.options.map(o => {
    const name = clean(o.label)
    const rec = name === recommended
    const on = chosen && name === q.answer
    const cls = ['opt', rec && 'is-rec', on && 'is-chosen'].filter(Boolean).join(' ')
    return `<li class="${cls}"><span class="radio" aria-hidden="true"></span><div><p class="opt-name"><strong>${inline(name)}</strong>${rec ? ' <span class="badge rec">Recommended</span>' : ''}${on ? ' <span class="badge chosen">Chosen</span>' : ''}</p><p>${inline(o.description)}</p></div></li>`
  })
  if (!chosen)
    options.push(
      `<li class="opt other is-chosen"><span class="radio" aria-hidden="true"></span><div><p class="opt-name"><strong>Other</strong> <span class="badge chosen">Chosen</span></p><p class="typed">${inline(q.answer)}</p><p>The maintainer typed this answer. It is not one of the options.</p></div></li>`,
    )
  const extra = [
    q.effect &&
      `<p class="effect"><strong>How this answer changed later questions.</strong> ${inline(q.effect)}</p>`,
    q.note && `<p class="q-note"><strong>Note.</strong> ${inline(q.note)}</p>`,
  ].filter(Boolean)
  return `<article class="q">
<p class="q-head">${q.header ? `<span class="chip">${inline(q.header)}</span> ` : ''}<span class="q-n">Question ${n} of ${total}</span></p>
<p class="q-text">${inline(q.question)}</p>
<ul class="opts">
${options.join('\n')}
</ul>
${extra.join('\n')}
</article>`
}

/** The interactive view of one interview record. */
export function interviewView(run, firstTab = 0) {
  // Two runs of one skill on one page: the second one has its own `id`.
  const id = `iv-${run.id ?? run.skill}`
  const found = run.found.map(
    f =>
      `<li><p class="f-q">${inline(f.question)}</p><p class="f-a">${inline(f.answer)}</p><p class="f-src"><span>Source</span> ${inline(f.source)}</p></li>`,
  )
  const skipped = run.skipped.map(
    s => `<li><p class="f-q">${inline(s.question)}</p><p class="f-why">${inline(s.why)}</p></li>`,
  )
  const asked = run.asked.map((q, i) => askedCard(q, i + 1, run.asked.length))
  const context = [
    run.case && `<p class="iv-note"><strong>Case.</strong> ${inline(run.case)}</p>`,
    run.note && `<p class="iv-note"><strong>Note.</strong> ${inline(run.note)}</p>`,
  ].filter(Boolean)
  return `<div class="iv">
<div class="iv-request"><p class="iv-who">The request</p><p>${inline(run.request)}</p></div>
${context.join('\n')}
${tabs(
  id,
  'The interview',
  [
    [
      label('Found', found.length),
      `<p class="iv-lead">The agent found these answers in the repo. It did not ask these questions.</p>\n<ul class="facts">\n${found.join('\n')}\n</ul>`,
    ],
    [
      label('Skipped', skipped.length),
      `<p class="iv-lead">A skip rule of the question bank removed these questions.</p>\n<ul class="facts">\n${skipped.join('\n')}\n</ul>`,
    ],
    [
      label('Asked', asked.length),
      `<p class="iv-lead">${!run.asked.length ? 'The agent asked no question.' : run.asked.every(q => q.options) ? 'The maintainer saw these questions. The first option is the recommended one.' : 'The owner answered these questions. The run did not record their options.'}</p>\n${asked.join('\n')}`,
    ],
    [
      label('Assumptions', run.assumptions.length),
      `<p class="iv-lead">The agent recorded these assumptions. Nobody answered them.</p>\n<ul class="assume">\n${run.assumptions.map(a => `<li>${inline(a)}</li>`).join('\n')}\n</ul>`,
    ],
  ],
  firstTab,
)}
</div>`
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

/** One question of the agent in the chat, with its options, and the answer of the user. */
function chatAsk(q) {
  const clean = text => text.replace(/ \(Recommended\)$/, '')
  const head = q.header ? `<p class="chip">${inline(q.header)}</p>` : ''
  let opts = ''
  let typed = !q.options
  if (q.options) {
    const recommended =
      q.recommendedAsShown ?? clean(q.options.find(o => o.recommended)?.label ?? '')
    typed = !!q.freeText || !q.options.some(o => clean(o.label) === q.answer)
    const items = q.options.map(o => {
      const name = clean(o.label)
      const rec = name === recommended
      const chosen = !typed && name === q.answer
      return `<li class="chat-opt${rec ? ' is-rec' : ''}"${chosen ? ' data-chosen' : ''}><b>${inline(name)}</b>${rec ? ' <small>Recommended</small>' : ''}<span>${inline(o.description)}</span></li>`
    })
    opts = `\n<ol class="chat-opts">\n${items.join('\n')}\n</ol>`
  }
  const answerClass = q.options && typed ? 'msg user is-typed' : 'msg user'
  const effect = q.effect
    ? `\n<li class="msg agent note"><p><strong>This answer changed the later questions.</strong> ${inline(q.effect)}</p></li>`
    : ''
  return `<li class="msg agent ask">${head}<p>${inline(q.question)}</p>${opts}</li>
<li class="${answerClass}"><p>${inline(q.answer)}</p></li>${effect}`
}

/** A real interview as a chat. site.js plays it; with no script, the chat shows in full. */
export function chatView(run) {
  const shown = run.found.slice(0, 3)
  const more = run.found.length - shown.length
  const found = `<li class="msg agent"><p>I read the repo first. I found ${plural(run.found.length, 'answer')} in the repo, so I do not ask those questions:</p>
<ul class="chat-found">
${shown.map(f => `<li><b>${inline(f.question)}</b> ${inline(f.answer)}</li>`).join('\n')}
</ul>${more > 0 ? `\n<p class="chat-more">and ${more} more</p>` : ''}</li>`
  const skip = run.skipped[0]
  const skipped = run.skipped.length
    ? `<li class="msg agent"><p>A skip rule removed ${plural(run.skipped.length, 'question')}. For example: <b>${inline(skip.question)}</b> ${inline(skip.why)}</p></li>`
    : ''
  const asked = run.asked.length
    ? run.asked.map(chatAsk).join('\n')
    : '<li class="msg agent"><p>I asked nothing: the caller gave each answer.</p></li>'
  const end = `<li class="msg agent"><p>I recorded ${plural(run.assumptions.length, 'assumption')} and wrote the page. The page keeps each question, answer and source.</p></li>`
  return `<figure class="chat" data-chat aria-label="The interview of a real run of ${esc(run.skill)}, as a chat">
<figcaption class="chat-bar"><span class="chat-dots" aria-hidden="true"><i></i><i></i><i></i></span><span class="chat-title">/skillsaw:${esc(run.skill)} · a real run</span><button type="button" class="chat-play" data-chat-play hidden>Show all</button></figcaption>
<ol class="chat-log" tabindex="0" aria-live="off">
<li class="msg user"><p>${inline(run.request)}</p></li>
${[found, skipped, asked, end].filter(Boolean).join('\n')}
</ol>
</figure>`
}

function commandsView(run) {
  const lines = run.commands.map(c => {
    // A note of the run: a comment, a remark in brackets, or a `---` line between two parts.
    if (/^(?:#|\(|---)/.test(c)) return `<span class="c">${esc(c)}</span>`
    const [, cmd, note = ''] = /^(.*?)(\s{2,}[#(].*)?$/.exec(c)
    return `<span class="p" aria-hidden="true">$ </span>${highlight(cmd)}${note && `<span class="c">${esc(note)}</span>`}`
  })
  const scratch = run.commands.some(c => c.includes('<S>') || c.includes('<out>'))
    ? '\n<p class="small"><code>&lt;S&gt;</code> and <code>&lt;out&gt;</code> are the scratch folders of the run.</p>'
    : ''
  return `<pre class="term" tabindex="0" role="group" aria-label="The commands of the run"><code>${lines.join('\n')}</code></pre>${scratch}`
}

const TYPES = { vtt: 'text/vtt', png: 'image/png', json: 'application/json' }

/** A file as a `data:` URI. A `track` with a file URL does not load from `file://`. */
export function dataUri(name, bytes) {
  return `data:${TYPES[name.split('.').pop()]};base64,${bytes.toString('base64')}`
}

/** The rows of the config table in skills/README.md whose key starts with one of `prefixes`. */
export function configKeys(readme, prefixes) {
  const part = readme.slice(readme.indexOf('## Config keys'))
  const [head, ...rows] = tableRows(part.slice(0, part.indexOf('\n\n', part.indexOf('\n|'))))
  const keep = rows.filter(r => prefixes.some(p => r[0].replace(/`/g, '').startsWith(p)))
  if (!keep.length) throw new Error(`no config key starts with ${prefixes.join(', ')}`)
  return table(head, keep)
}

// The first run had a defect in the base score. Each page that shows a score says so.
const RECOMPUTED = `<p class="callout">
<strong>These scores were computed again.</strong> The first run showed 63, then 68, then 74.
The direction of the report changed from DOWN to UP between two runs with the same base.
This was a defect in the base score. The set of functions for the score before changed with
each head, so the base was 70, 70 and 48. After the fix, the base score is 63 at each point,
and the scores are 64, 69 and 74. The findings and the fixes are from the first rounds.
</p>`

// One row for each quality report, from the history file of the run.
function historyView(history) {
  const names = ['Review', 'After round 1', 'After round 2']
  return table(
    ['Point', 'Head', 'Health', 'Direction', 'Important', 'Nit', 'Good', 'Accepted'],
    history.runs.map((r, i) => [
      names[i] ?? r.id,
      `\`${r.head.slice(0, 7)}\``,
      String(r.score),
      r.direction,
      String(r.important),
      String(r.nit),
      String(r.good),
      String(r.accepted),
    ]),
  )
}

// The site address of the example pages. A review links its quality report with it.
const SITE = 'https://ember-workbench.dev/skillsaw/'

/** A review guide file: the frontmatter as it is in the file, then the guide text as a page. */
export function guideView(source) {
  const [, front, text] = /^(---\n[\s\S]*?\n---)\n([\s\S]*)$/.exec(source)
  return `<div class="install">
  <pre><code>${esc(front)}</code></pre>
</div>
<div class="review">
<div class="review-body md">\n${markdown(text)}\n</div>
</div>`
}

// The starters of the review-guide skill, in the order of the page.
const STARTERS = [
  'django',
  'django-package',
  'django-migrations',
  'rails',
  'rails-engine',
  'rails-migrations',
  'ember',
  'ember-addon',
  'react',
]
const STARTER_DIR = 'skills/review-guide/starters'

/** Each starter: its name, its globs and its section headings, from its file. */
export function starterRows(root) {
  const files = readdirSync(join(root, STARTER_DIR)).filter(f => f.endsWith('.md'))
  const unknown = files.filter(f => !STARTERS.includes(f.slice(0, -3)))
  if (unknown.length) throw new Error(`a starter is not in STARTERS: ${unknown.join(', ')}`)
  return STARTERS.map(name => {
    const source = readFileSync(join(root, STARTER_DIR, `${name}.md`), 'utf8')
    const [, front, text] = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(source)
    return {
      name,
      paths: [...front.matchAll(/^ {2}- '(.+)'$/gm)].map(m => m[1]),
      sections: [...text.matchAll(/^## (.+)$/gm)].map(m => m[1]),
    }
  })
}

/** The Markdown of one section of a starter: its heading and the text below it. */
export function starterSection(root, name, heading) {
  const source = readFileSync(join(root, STARTER_DIR, `${name}.md`), 'utf8')
  const start = source.indexOf(`\n## ${heading}\n`)
  if (start === -1) throw new Error(`starter ${name}: no section "${heading}"`)
  const end = source.indexOf('\n## ', start + 1)
  return source.slice(start + 1, end === -1 ? undefined : end).trim()
}

// What each starter covers, in one sentence.
const STARTER_COVERS = {
  django:
    'The Python code of a Django app, with Django REST framework: models, views, serializers, forms, signals, tasks, the admin and the URLs.',
  'django-package':
    'The Python code of a package that Django projects install: startup, settings, models, more than one database, and async.',
  'django-migrations':
    'The migration files of a Django app. A migration has its own risks, so it has its own guide and its own reviewer.',
  rails:
    'The Ruby code and the views of a Rails app: models, controllers, jobs, mailers, helpers, the routes and `lib/`.',
  'rails-engine':
    'The Ruby code of a gem or an engine that Rails apps install: load order, code reload, the namespace, threads and migrations.',
  'rails-migrations':
    'The migration files of a Rails app, in `db/migrate/`. The lines about locks are for PostgreSQL.',
  ember:
    'The components, routes, services and templates of an Ember app, in `.gts`, `.gjs`, TypeScript, JavaScript and `.hbs` files.',
  'ember-addon':
    'The components, modifiers, helpers and services of an addon that Ember apps install: the public API, cleanup, server rendering and accessibility.',
  react:
    'The components and the hooks of a React app. One section is for a framework with server components, server actions or route handlers.',
}

const EXAMPLE_DIR = 'site/examples/review-guide/starters'

const DIFF_TYPE = { '+': 'add', '-': 'del', ' ': 'ctx' }

/**
 * The files of a unified diff. Each file has its path and its lines. A line has a type (`hunk`,
 * `ctx`, `add` or `del`) and its text. A line of the new file also has its number, `n`.
 */
export function diffFiles(text) {
  const files = []
  let n = 0
  for (const line of text.replace(/\n$/, '').split('\n')) {
    const file = /^diff --git a\/.+ b\/(.+)$/.exec(line)
    if (file) {
      files.push({ path: file[1], lines: [] })
      continue
    }
    const lines = files[files.length - 1]?.lines
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line)
    if (hunk) {
      if (!lines) throw new Error('a diff has a hunk before the first file')
      n = Number(hunk[1])
      lines.push({ type: 'hunk', text: line })
      continue
    }
    // The header lines of a file (`---`, `+++`) are before its first hunk.
    // An editor can remove the space of a context line that has no text.
    const type = DIFF_TYPE[line[0] ?? ' ']
    if (!type || !lines?.length) continue
    lines.push(
      type === 'del' ? { type, text: line.slice(1) } : { type, text: line.slice(1), n: n++ },
    )
  }
  return files
}

/**
 * The example of one starter: the files of its change, and the record of the area review
 * (`findings.json`). A starter with no example gives `undefined`.
 */
export function starterExample(root, name) {
  const dir = join(root, EXAMPLE_DIR, name)
  if (!existsSync(join(dir, 'findings.json'))) return undefined
  const review = JSON.parse(readFileSync(join(dir, 'findings.json'), 'utf8'))
  if (!Array.isArray(review.notFlagged)) throw new Error(`starter ${name}: no notFlagged list`)
  // The severity goes into a class name, so it is one of the two that a guide gives.
  const wrong = review.findings.find(f => !['Important', 'Nit'].includes(f.severity))
  if (wrong)
    throw new Error(`starter ${name}: the severity "${wrong.severity}" is not one of a guide`)
  return { files: diffFiles(readFileSync(join(dir, 'change.diff'), 'utf8')), review }
}

const DIFF_MARK = { add: '+', del: '-', ctx: ' ' }

const MARK_WORD = { hit: 'Finding. ', clear: 'Not flagged. ' }

// One file of a change. `marks` gives the lines that the review names, each with a list:
// `hit` for a finding, `clear` for a "Do not flag" item. A mark is a colour and a word for a
// screen reader. Not a `pre`: the build highlights each `pre` as a command.
function diffView(file, marks, lines = file.lines) {
  const rows = lines.map(l => {
    if (l.type === 'hunk') return `<span class="dl hunk">${esc(l.text)}</span>`
    const on = (l.n !== undefined && marks.get(`${file.path}:${l.n}`)) || []
    const words = on.map(m => `<span class="sr-only">${MARK_WORD[m]}</span>`).join('')
    return `<span class="dl ${[l.type, ...on.map(m => `is-${m}`)].join(' ')}"><span class="dn">${l.n ?? ''}</span>${words}<span class="dm">${DIFF_MARK[l.type]}</span>${esc(l.text)}</span>`
  })
  return `<figure class="diff">
<figcaption><code>${esc(file.path)}</code></figcaption>
<div class="diff-code" tabindex="0" role="group" aria-label="The change to ${esc(file.path)}">${rows.join('')}</div>
</figure>`
}

const severity = (name, text = name) => `<span class="sev ${name.toLowerCase()}">${text}</span>`

// One finding of an area review, or one "Do not flag" item that the reviewer left.
function findingView(f) {
  const head = f.severity ? severity(f.severity) : severity('clear', 'No finding')
  const body = f.severity
    ? `<p>${inline(f.finding)}</p>\n<p class="finding-do"><strong>What to do.</strong> ${inline(f.remediation)}</p>`
    : `<p>${inline(f.text)}</p>`
  return `<li class="finding${f.severity ? '' : ' is-clear'}">
<p class="finding-head">${head} <span class="finding-sec">${esc(f.section)}</span> <code>${esc(f.path)}:${f.line}</code></p>
${body}
</li>`
}

// The marks of each line that a review names. One line can have the two marks.
function marksOf(review) {
  const marks = new Map()
  const add = (f, mark) => {
    const key = `${f.path}:${f.line}`
    const on = marks.get(key) ?? []
    if (!on.includes(mark)) marks.set(key, [...on, mark])
  }
  for (const f of review.findings) add(f, 'hit')
  for (const f of review.notFlagged) add(f, 'clear')
  return marks
}

/** The example of a starter: the change, then each finding of the area review. */
export function exampleView({ files, review }) {
  const marks = marksOf(review)
  const n = review.findings.length
  return `<div class="xr">
<p class="xr-head"><span class="chip">A real run</span> <strong>${inline(review.title)}.</strong> ${inline(review.summary)} The product is ${inline(review.product)}.</p>
<div class="xr-cols">
<div class="xr-change">
<h4>The change</h4>
${files.map(f => diffView(f, marks)).join('\n')}
</div>
<div class="xr-found">
<h4>The area review: ${plural(n, 'finding')}, and ${plural(review.notFlagged.length, 'item')} that it did not flag</h4>
<ol class="findings">
${[...review.findings, ...review.notFlagged].map(findingView).join('\n')}
</ol>
<p class="small">${inline(review.reviewer)} The text of each finding is the text of the reviewer. A "No finding" item is a case that the reviewer checked and did not record: the report of the reviewer named it.</p>
</div>
</div>
</div>`
}

/** Finding `i` of the example of a starter, with the lines of the change around it. */
export function findingExampleView({ files, review }, i) {
  const f = review.findings[i]
  if (!f) throw new Error(`the example of ${review.starter} has no finding ${i}`)
  const file = files.find(x => x.path === f.path)
  const at = file?.lines.findIndex(l => l.n === f.line) ?? -1
  if (at === -1) throw new Error(`${review.starter}: ${f.path}:${f.line} is not in the change`)
  const lines = file.lines.slice(Math.max(at - 3, 0), at + 5).filter(l => l.type !== 'hunk')
  return `<div class="xr xr-one">
${diffView(file, new Map([[`${f.path}:${f.line}`, ['hit']]]), lines)}
<ol class="findings">
${findingView(f)}
</ol>
</div>`
}

/**
 * The sections of a guide, each with its severity. `sections` has the heading and the text of
 * each one. A heading with no severity gives a Nit ("Severity" in guide-format.md), unless
 * each line of its list has its own severity.
 */
export function sectionList(sections) {
  const items = sections.map(([heading, text]) => {
    const [, title, sev] = /^(.*?)(?: \((Important|Nit)\))?$/.exec(heading)
    // One list item can have two lines of text: join them before the test.
    const lines = text
      .replace(/\n {2,}/g, ' ')
      .split('\n')
      .filter(l => l.startsWith('- '))
    const each = lines.length > 0 && lines.every(l => /\((Important|Nit)\)\.?$/.test(l))
    const badge = sev ? severity(sev) : each ? severity('lines', 'On each line') : severity('Nit')
    return `<li>${esc(title)} ${badge}</li>`
  })
  return `<ul class="starter-sections">\n${items.join('\n')}\n</ul>`
}

/**
 * The starters: one tab for each starter, with what it covers, its globs, its sections, its
 * example run and its full text.
 */
function startersView(root) {
  const rows = starterRows(root)
  const read = name => readFileSync(join(root, STARTER_DIR, `${name}.md`), 'utf8')
  const panels = rows.map(r => {
    const example = starterExample(root, r.name)
    return [
      r.name,
      [
        `<p class="starter-covers">${inline(STARTER_COVERS[r.name])}</p>`,
        `<p class="starter-files"><strong>Files.</strong> ${r.paths.map(p => `<code>${esc(p)}</code>`).join(' ')}</p>`,
        sectionList(
          r.sections.map(h => [h, starterSection(root, r.name, h).split('\n').slice(1).join('\n')]),
        ),
        example
          ? exampleView(example)
          : '<p class="small">This starter has no example run on this page.</p>',
        `<details class="starter-text">\n<summary>The full text of <code>${r.name}.md</code></summary>\n${guideView(read(r.name))}\n</details>`,
      ].join('\n'),
    ]
  })
  return tabs('starters', 'The starters', panels)
}

/** Inline comment `i` of a review plan, with its reply, as one item of a list of threads. */
export function reviewThread(plan, i) {
  const c = plan.review.comments[i]
  const reply = plan.replies.find(r => r.comment === i)
  return `<li class="thread">
<p class="thread-file"><code>${esc(c.path)}</code> line ${c.line}</p>
<div class="thread-msg md">\n${markdown(c.body)}\n</div>${
    reply ? `\n<div class="thread-msg reply md">\n${markdown(reply.body)}\n</div>` : ''
  }
</li>`
}

/**
 * A plan of `polish review --out` as a pull request review: the body, then one thread for each
 * inline comment, with the reply of the round below it. `base` is the way from the page to the
 * site root. It makes the report link work in a local copy of the site.
 */
export function reviewView(plan, base = '../') {
  const site = SITE.replace(/\./g, '\\.')
  // A Markdown link to the site points into the site; a URL in the text becomes a link.
  const link = html =>
    html
      .replaceAll(new RegExp(`href="${site}`, 'g'), `href="${base}`)
      .replaceAll(new RegExp(`${site}([^\\s<"]+)`, 'g'), (_, path) => {
        return `<a href="${base}${path}">${path}</a>`
      })
  const all = plan.review.comments.map((_, i) => reviewThread(plan, i))
  const shown = all.slice(0, 4)
  const rest = all.slice(4)
  const more = rest.length
    ? `\n<details class="threads-more"><summary>The other ${rest.length} comments</summary>
<ol class="threads" start="5">\n${rest.join('\n')}\n</ol>
</details>`
    : ''
  return `<div class="review">
<div class="review-body md">\n${link(markdown(plan.review.body))}\n</div>
<h4>The inline comments (${all.length}), each with its reply</h4>
<ol class="threads">\n${shown.join('\n')}\n</ol>${more}
</div>`
}

// The score of each round, what each round fixed, the pull request text and the comments.
function polishView(loop, files, history) {
  const rounds = loop.result.rounds
  const scores = [rounds[0].scoreBefore, ...rounds.map(r => r.scoreAfter)]
  const steps = scores.map(
    (s, i) =>
      `<li><span class="score-n">${s}</span><span class="score-l">${i === 0 ? 'Before the loop' : `After round ${i}`}</span></li>`,
  )
  const summary = table(
    ['Round', 'Findings', 'Important', 'Nit', 'Fixed', 'Score', 'Commit'],
    rounds.map(r => [
      String(r.round),
      String(r.findings),
      String(r.important),
      String(r.nit),
      String(r.fixed),
      `${r.scoreBefore} to ${r.scoreAfter}`,
      `\`${r.commit}\``,
    ]),
  )
  const fixed = rounds.map(r => {
    const rows = tableRows(files[`round-${r.round}.md`]).filter(row => /^Fixed/.test(row[6] ?? ''))
    const items = rows.map(
      row =>
        `<li><p class="f-q">${inline(row[3])} <span class="chip">${inline(row[1])}</span></p><p>${inline(row[5])}</p></li>`,
    )
    return `<h4>What round ${r.round} fixed (${rows.length} of ${r.findings} findings)</h4>\n<ul class="facts">\n${items.join('\n')}\n</ul>`
  })
  return `<div class="polish">
${tabs('polish', 'The polish run', [
  [
    'Score and fixes',
    `<ol class="scores" aria-label="The quality score: ${scores.join(', then ')}">\n${steps.join('\n')}\n</ol>
<p>The loop stopped with the outcome <code>${esc(loop.result.outcome)}</code>. The next step that the agent recommended: ${inline(loop.result.nextStep)}</p>
${RECOMPUTED}
<h4>The rounds</h4>
${summary}
<h4>The quality report of each point (base score: 63)</h4>
${historyView(history)}
${fixed.join('\n')}`,
  ],
  ['Pull request text', `<div class="md">\n${markdown(files['pull-request.md'])}\n</div>`],
  ...rounds.map(r => [
    `Round ${r.round} review`,
    reviewView(files[`round-${r.round}.review.json`]),
  ]),
])}
</div>`
}

const FONTS =
  'https://fonts.googleapis.com/css2?family=Geist+Mono:wght@400..600&amp;family=Mona+Sans:wght@400..700&amp;display=swap'

function head(page, up) {
  const url = ORIGIN + page.url
  // The look of the kit is first on the marketing page and last on a guide page: guide.css sets
  // the colours of the guide.
  const styles = page.guide
    ? ['site.css', 'workbench-guide.css', 'workbench-footer.css']
    : ['workbench-landing.css', 'site.css', 'workbench-footer.css']
  const title = page.guide ? `${page.title} · skillsaw guide` : page.title
  return `<!doctype html>
<html lang="en">
<head>
<script>if (location.hostname === 'joegaudet.com') location.replace('https://ember-workbench.dev/skillsaw' + location.pathname.slice(9) + location.search + location.hash)</script>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(page.description)}">
<link rel="canonical" href="${url}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="skillsaw">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(page.description)}">
<meta property="og:url" content="${url}">
<meta property="og:image" content="${ORIGIN}social-card.png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="Skillsaw: Skills that make your agent ask before it writes.">
<meta name="twitter:card" content="summary_large_image">
<meta name="theme-color" content="#1b1c1e">
<link rel="icon" href="${up}favicon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="${up}apple-touch-icon.png">
<link rel="alternate" type="text/plain" href="${up}llms.txt" title="llms.txt">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="${FONTS}">
${styles.map(name => `<link rel="stylesheet" href="${up}${name}">`).join('\n')}
<script src="${up}site.js"></script>
<link rel="stylesheet" href="${up}vendor/scribe-palette/palette.css">
<script type="module" src="${up}vendor/scribe-palette/palette.js"></script>
</head>`
}

// The header and the footer of each Workbench site come from the Workbench footer kit. The copy
// of the kit is in scripts/workbench-footer/ (do not edit it), and the settings of this site are
// in workbench-footer.json.
const readJson = path => JSON.parse(readFileSync(new URL(path, import.meta.url), 'utf8'))
const FOOTER = readJson('../workbench-footer.json')
const FAMILY = readJson('./workbench-footer/family.json')
const KIT_CSS = ['footer', 'landing', 'guide'].map(name => [
  `workbench-${name}.css`,
  readFileSync(new URL(`./workbench-footer/${name}.css`, import.meta.url), 'utf8'),
])

/** The footer of the page at `page` (a path in site/). `up` goes from the page to site/. */
export const footer = (up, page) => renderFooter(FOOTER, FAMILY, { up, page })

/**
 * The header of the page at `page`, and the Scribe palette of this site. The palette has no
 * button of its own: site.js opens it from the search of the header and of the footer. On
 * ember-workbench.dev the palette of the Workbench takes its place and reads the same index.
 */
export const header = (up, page) => `${renderHeader(FOOTER, FAMILY, { up, page })}
<div hidden data-scribe-palette data-index="${up}search-index.json" data-label="Search the guide"></div>`

function guideMenu(pages, current) {
  const groups = GUIDE.map(([group, names]) => {
    const items = names.map(n => {
      const here = n === current ? ' class="active" aria-current="page"' : ''
      return `<li><a href="${n}.html"${here}>${esc(pages.get(n).nav)}</a></li>`
    })
    return `<li><p>${group}</p><ul>\n${items.join('\n')}\n</ul></li>`
  })
  return `<div class="guide-sidebar">
<details class="guide-menu" open>
<summary>All guide pages</summary>
<nav aria-label="Guide">\n<ul>\n${groups.join('\n')}\n</ul>\n</nav>
</details>
</div>`
}

function pager(pages, current) {
  const i = GUIDE_PAGES.indexOf(current)
  const link = (name, rel, text) =>
    name
      ? `<a class="pager-${rel}" href="${name}.html" rel="${rel}"><span>${text}</span>${esc(pages.get(name).nav)}</a>`
      : '<span></span>'
  return `<nav class="pager" aria-label="Guide pages">\n${link(GUIDE_PAGES[i - 1], 'prev', 'Before')}\n${link(GUIDE_PAGES[i + 1], 'next', 'Next')}\n</nav>`
}

// A page source starts with one comment that has `key: value` lines.
function parse(source) {
  const [, meta, body] = /^<!--\n([\s\S]*?)\n-->\n([\s\S]*)$/.exec(source)
  const page = { body }
  for (const line of meta.split('\n')) {
    const at = line.indexOf(': ')
    page[line.slice(0, at)] = line.slice(at + 2)
  }
  return page
}

const REPLY_STATES = {
  fixed: 'Fixed',
  declined: 'Declined',
  ticket: 'Ticket',
  answered: 'Answered',
}

/**
 * The queue of a `remediate threads` run as a table: who asks, the place, the first comment of the
 * thread with no heading line, and the state of its reply in the reply record.
 */
function remediateQueue(queue, record) {
  const state = id => REPLY_STATES[record.replies.find(r => r.thread === id)?.state] ?? 'No reply'
  const rows = queue.threads.map(t => [
    t.from === 'polish' ? 'A polish round' : `${t.author}${t.from === 'bot' ? ' (bot)' : ''}`,
    `\`${t.path ?? t.type}${t.line ? `:${t.line}` : ''}\`${t.outdated ? ' (outdated)' : ''}`,
    t.comments[0].body.split('\n\n').slice(1).join(' ') || t.comments[0].body,
    state(t.id),
  ])
  return table(['From', 'Place', 'Comment', 'Reply'], rows)
}

/** The directives of a page source: `<!--@name arg…-->`, each one a function that gives HTML. */
function directivesOf(root) {
  const read = path => readFileSync(join(root, path), 'utf8')
  const interview = skill => JSON.parse(read(`site/examples/interviews/${skill}.json`))
  const readme = read('skills/README.md')
  const history = () => JSON.parse(read('site/examples/quality-history.json'))
  return {
    interview: (skill, tab = '0') => interviewView(interview(skill), Number(tab)),
    chat: skill => chatView(interview(skill)),
    'interview-map': () => interviewMap(interview, inline),
    'map-total': part => String(mapTotal(interview, part)),
    count: (skill, part) => String(interview(skill)[part].length),
    commands: skill => commandsView(interview(skill)),
    config: (...prefixes) => configKeys(readme, prefixes),
    polish: () =>
      polishView(
        interview('polish-loop'),
        Object.fromEntries(
          [
            'pull-request.md',
            'round-1.md',
            'round-2.md',
            'round-1.review.json',
            'round-2.review.json',
          ].map(n => {
            const text = read(`site/examples/pr/${n}`)
            return [n, n.endsWith('.json') ? JSON.parse(text) : text]
          }),
        ),
        history(),
      ),
    thread: (round, i) =>
      `<ol class="threads">\n${reviewThread(
        JSON.parse(read(`site/examples/pr/round-${round}.review.json`)),
        Number(i),
      )}\n</ol>`,
    guide: name => guideView(read(`.claude/review-guides/${name}.md`)),
    starters: () => startersView(root),
    'starter-finding': (name, i) => findingExampleView(starterExample(root, name), Number(i)),
    starter: (name, ...heading) =>
      `<div class="review">\n<div class="review-body md">\n${markdown(
        starterSection(root, name, heading.join(' ')),
      )}\n</div>\n</div>`,
    review: path => reviewView(JSON.parse(read(`site/examples/${path}`))),
    remediate: part =>
      part === 'queue'
        ? remediateQueue(
            JSON.parse(read('site/examples/remediate-comments/queue.json')),
            JSON.parse(read('site/examples/remediate-comments/round-1.replies.json')),
          )
        : `<div class="review">\n<div class="review-body md">\n${markdown(
            read('site/examples/remediate-comments/round-1.md'),
          )}\n</div>\n</div>`,
    history: () => historyView(history()),
    recomputed: () => RECOMPUTED,
    lifecycle: form => lifecycleView(root, form),
    datauri: path => dataUri(path, readFileSync(join(root, 'site', path))),
  }
}

/** The sitemap and llms.txt: one entry for the marketing page and for each guide page. */
function siteMaps(home, pages) {
  const out = new Map()
  const all = [home, ...pages]
  out.set(
    'sitemap.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${all.map(p => `  <url><loc>${ORIGIN}${p.url}</loc></url>`).join('\n')}
</urlset>
`,
  )
  out.set(
    'llms.txt',
    `# skillsaw

> ${home.description}

skillsaw is a set of skills for AI coding agents, and a CLI, \`@skillsaw/cli\`, that builds
their HTML pages. Each skill reads the repo first, then asks only the questions that the repo
does not answer. It is a part of Ember Workbench and has the MIT licence.

Install as a Claude Code plugin: \`claude plugin marketplace add joegaudet/skillsaw\`, then
\`claude plugin install skillsaw@skillsaw\`. Install for any agent: \`npx @skillsaw/cli install\`.
Copy only some skills: \`npx @skillsaw/cli vendor adr prd\`.

## Guide

${pages.map(p => `- [${p.title}](${ORIGIN}${p.url}): ${p.description}`).join('\n')}

## Links

- [Source](${GITHUB})
- [npm package](${NPM})
- [Ember Workbench](${FAMILY.workbench.url})
`,
  )
  return out
}

/** All output files of the site build: a map from the path in site/ to the text. */
export function build(root) {
  const read = path => readFileSync(join(root, path), 'utf8')
  const directives = directivesOf(root)
  const expand = body =>
    highlightBlocks(
      body.replace(/<!--@([\w-]+)((?: [^ >]+)*)-->/g, (all, name, args) => {
        if (!directives[name]) throw new Error(`unknown directive: ${all}`)
        return directives[name](...args.trim().split(' ').filter(Boolean))
      }),
    )

  const home = { ...parse(read('site/_src/pages/index.html')), url: '' }
  const pages = new Map(
    GUIDE_PAGES.map(name => [
      name,
      {
        ...parse(read(`site/_src/pages/guide/${name}.html`)),
        guide: true,
        url: name === 'index' ? 'guide/' : `guide/${name}.html`,
      },
    ]),
  )

  const out = new Map()
  out.set(
    'index.html',
    `${head(home, '')}
<body class="home">
<a class="skip" href="#main">Skip to the content</a>
${header('', 'index.html')}
<main id="main" class="wb-page">
${expand(home.body).trim()}
</main>
${footer('', 'index.html')}
</body>
</html>
`,
  )
  for (const [name, page] of pages)
    out.set(
      `guide/${name}.html`,
      `${head(page, '../')}
<body class="guide">
<a class="skip" href="#main">Skip to the content</a>
${header('../', `guide/${name}.html`)}
<div class="guide-layout">
${guideMenu(pages, name)}
<main id="main" class="guide-main">
<div class="guide-prose">
${anchorHeadings(expand(page.body).trim())}
${pager(pages, name)}
</div>
</main>
</div>
${footer('../', `guide/${name}.html`)}
</body>
</html>
`,
    )

  for (const [name, css] of KIT_CSS) out.set(name, css)

  for (const [name, text] of siteMaps(home, [...pages.values()])) out.set(name, text)
  return out
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
  for (const [name, text] of build(root)) {
    mkdirSync(dirname(join(root, 'site', name)), { recursive: true })
    writeFileSync(join(root, 'site', name), text)
  }
  console.log('build-site: wrote the pages of site/')
}
