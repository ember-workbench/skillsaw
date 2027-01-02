// Tests for the site build: the generated parts of the pages, and that site/ is up to date.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { check, KINDS } from './workbench-footer/footer.mjs'
import {
  anchorHeadings,
  build,
  chatView,
  configKeys,
  diffFiles,
  findingExampleView,
  sectionList,
  dataUri,
  footer,
  header,
  inline,
  interviewView,
  markdown,
  reviewThread,
  reviewView,
  starterExample,
  starterRows,
  starterSection,
} from './build-site.mjs'

const esc = text => text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')

describe('anchorHeadings', () => {
  it('makes the text of each h2 and h3 a link to the heading, and keeps the ids', () => {
    assert.equal(
      anchorHeadings('<h2 id="install">Install</h2>\n<h3>With <code>npm</code>, for you</h3>'),
      '<h2 id="install"><a class="anchor" href="#install">Install</a></h2>\n' +
        '<h3 id="with-npm-for-you"><a class="anchor" href="#with-npm-for-you">With <code>npm</code>, for you</a></h3>',
    )
  })

  it('gives a new id that no other element of the page has', () => {
    assert.equal(
      anchorHeadings('<h3>Why</h3><p id="why">x</p><h3>Why</h3>'),
      '<h3 id="why-2"><a class="anchor" href="#why-2">Why</a></h3><p id="why">x</p>' +
        '<h3 id="why-3"><a class="anchor" href="#why-3">Why</a></h3>',
    )
  })

  it('does not change an h1 or an h4', () => {
    const html = '<h1>Start</h1><h4>Note</h4>'
    assert.equal(anchorHeadings(html), html)
  })
})

describe('inline', () => {
  it('escapes HTML and makes code from backticks', () => {
    assert.equal(inline('a `b<c>` & <d>'), 'a <code>b&lt;c&gt;</code> &amp; &lt;d&gt;')
  })
})

describe('inline: the HTML of a review body that GitHub renders', () => {
  it('makes a link, and keeps <sub> and <br> only', () => {
    assert.equal(
      inline('<sub>[Jobs](https://x.example/a?b=1&c=2) › Round 2</sub>'),
      '<sub><a href="https://x.example/a?b=1&amp;c=2">Jobs</a> › Round 2</sub>',
    )
    assert.equal(inline('a<br>Remediation: b'), 'a<br>Remediation: b')
    assert.equal(
      inline('<script>x</script> [a](javascript:x)'),
      '&lt;script&gt;x&lt;/script&gt; [a](javascript:x)',
    )
    assert.equal(inline('`[a](https://x.example)`'), '<code>[a](https://x.example)</code>')
  })
})

describe('markdown', () => {
  it('renders a details block and a rule, as GitHub does', () => {
    const html = markdown(
      [
        '<details><summary>Notes (1) · Gates (2)</summary>',
        '',
        '#### Notes',
        '',
        '- A note.',
        '',
        '</details>',
        '',
        '---',
        '',
        '<sub>An AI agent wrote this review.</sub>',
      ].join('\n'),
    )
    assert.match(html, /<details><summary>Notes \(1\) · Gates \(2\)<\/summary>\n<h4>Notes<\/h4>/)
    assert.match(html, /<li>A note\.<\/li>\n<\/ul>\n<\/details>\n<hr>\n<p><sub>An AI agent/)
  })

  it('shows no HTML comment line, as GitHub does: the polish marker stays hidden', () => {
    const html = markdown(
      ['<!-- skillsaw:polish {"round":1} -->', '', '### 🪚 Polish round 1'].join('\n'),
    )
    assert.equal(html, '<h4>🪚 Polish round 1</h4>')
  })

  it('renders a heading, a paragraph, a task list and a table', () => {
    const html = markdown(
      [
        '### Round 1',
        '',
        'One line',
        'and the next.',
        '',
        '- [x] done `cmd`',
        '- [ ] open,',
        '      second line',
        '',
        '| # | Finding |',
        '|---|---------|',
        '| 1 | A **bold** `x` |',
      ].join('\n'),
    )
    assert.match(html, /<h4>Round 1<\/h4>/)
    assert.match(html, /<p>One line and the next\.<\/p>/)
    assert.match(html, /<li class="task done">done <code>cmd<\/code><\/li>/)
    assert.match(html, /<li class="task">open, second line<\/li>/)
    assert.match(html, /<th>Finding<\/th>/)
    assert.match(html, /<td>A <strong>bold<\/strong> <code>x<\/code><\/td>/)
  })
})

describe('interviewView', () => {
  const view = interviewView({
    skill: 'x',
    request: 'Plan `it`',
    found: [{ question: 'Who?', answer: 'Developers.', source: 'README.md:37' }],
    skipped: [{ question: 'A flag?', why: 'No flag system.' }],
    asked: [
      {
        header: 'Scope',
        question: 'What is out?',
        options: [
          { label: 'A', description: 'First.', recommended: true },
          { label: 'B (Recommended)', description: 'Second.', recommended: false },
        ],
        answer: 'All runners',
        freeText: true,
        effect: 'The next question changed.',
      },
      {
        question: 'Which one?',
        options: [
          { label: 'A', description: 'First.', recommended: true },
          { label: 'B', description: 'Second.', recommended: false },
        ],
        answer: 'B',
        recommendedAsShown: 'B',
        note: 'Asked later.',
      },
    ],
    assumptions: ['No date.'],
  })

  it('shows the request, the counts and each part', () => {
    assert.match(view, /Plan <code>it<\/code>/)
    assert.match(view, /Found <span class="count">1<\/span>/)
    assert.match(view, /README\.md:37/)
    assert.match(view, /No flag system\./)
    assert.match(view, /No date\./)
  })

  it('shows a free-text answer as text, with its effect', () => {
    assert.match(view, /class="opt other is-chosen"[\s\S]*All runners/)
    assert.match(view, /The next question changed\./)
  })

  it('marks the option that was recommended when the user saw the question', () => {
    const second = view.slice(view.indexOf('Which one?'))
    assert.match(second, /<li class="opt"[^>]*>[\s\S]*?<strong>A<\/strong>/)
    assert.match(second, /<li class="opt is-rec is-chosen"[^>]*>[\s\S]*?<strong>B<\/strong>/)
    assert.match(second, /Asked later\./)
  })
})

describe('interviewView, with no recorded options', () => {
  const view = interviewView({
    skill: 'y',
    request: 'R',
    found: [],
    skipped: [],
    asked: [{ question: 'Approve?', answer: 'Approve as is' }],
    assumptions: [],
  })

  it('shows the answer as chosen and says that the options are not recorded', () => {
    assert.match(view, /class="opt is-chosen"[\s\S]*Approve as is/)
    assert.match(view, /options of this question are not recorded/)
    assert.doesNotMatch(view, /The maintainer typed this answer/)
    assert.doesNotMatch(view, /The first option is the recommended one/)
    assert.match(view, /The run did not record their options/)
  })
})

describe('chatView', () => {
  const run = {
    skill: 'x',
    request: 'Plan `it`',
    found: [
      { question: 'Who?', answer: 'Developers.', source: 'README.md:37' },
      { question: 'Data?', answer: 'No <db>.', source: 'src' },
      { question: 'Infra?', answer: 'No.', source: 'ci' },
      { question: 'Owner?', answer: 'Sam.', source: 'git log' },
    ],
    skipped: [{ question: 'Flag?', why: 'No flag system.' }],
    asked: [
      {
        header: 'Scope',
        question: 'What is out?',
        options: [
          { label: 'A', description: 'First.', recommended: true },
          { label: 'B', description: 'Second.', recommended: false },
        ],
        answer: 'All runners',
        freeText: true,
        effect: 'The next question changed.',
      },
      {
        question: 'Which one?',
        options: [
          { label: 'A', description: 'First.', recommended: true },
          { label: 'B', description: 'Second.', recommended: false },
        ],
        answer: 'A',
      },
      { question: 'Approve?', answer: 'Approve as is' },
    ],
    assumptions: ['No date.', 'No flag.'],
  }
  const view = chatView(run)
  const messages = [...view.matchAll(/<li class="msg ([a-z -]+)"/g)].map(m => m[1])

  it('is one chat that site.js plays, and that shows in full with no script', () => {
    assert.match(view, /^<figure class="chat" data-chat/)
    assert.match(view, /\/skillsaw:x/)
    assert.match(
      view,
      /<button[^>]*data-chat-play hidden>/,
      'the button shows only with the script',
    )
    assert.doesNotMatch(view, /<li[^>]*\shidden/, 'no message is hidden in the HTML')
  })

  it('starts with the request of the user and the answers that the agent found', () => {
    assert.deepEqual(messages.slice(0, 3), ['user', 'agent', 'agent'])
    assert.match(view, /Plan <code>it<\/code>/)
    assert.match(view, /4 answers in the repo/)
    assert.match(view, /No &lt;db&gt;\./)
    assert.match(view, /and 1 more/)
    assert.match(view, /1 question/)
    assert.match(view, /No flag system\./)
  })

  it('asks each question with its options, then gives the answer of the user', () => {
    const first = view.slice(view.indexOf('What is out?'))
    assert.match(first, /<li class="chat-opt is-rec"[^>]*>[\s\S]*?A[\s\S]*?Recommended/)
    assert.match(first, /<li class="msg user is-typed"[\s\S]*?All runners/)
    assert.match(first, /The next question changed\./)
    const second = view.slice(view.indexOf('Which one?'))
    assert.match(second, /<li class="chat-opt is-rec" data-chosen>/)
    assert.match(second, /<li class="msg user"[^>]*><p>A<\/p>/)
  })

  it('gives an answer with no recorded options as a plain answer', () => {
    const third = view.slice(view.indexOf('Approve?'))
    assert.doesNotMatch(third.slice(0, third.indexOf('</li>')), /class="chat-opts"/)
    assert.match(third, /<li class="msg user"[^>]*><p>Approve as is<\/p>/)
  })

  it('ends with the assumptions and the page', () => {
    assert.match(messages.at(-1), /agent/)
    assert.match(view.slice(view.lastIndexOf('<li class="msg')), /2 assumptions/)
  })

  it('says that the agent asked nothing when a caller gave each answer', () => {
    const quiet = chatView({ ...run, asked: [] })
    assert.match(quiet, /I asked nothing/)
  })
})

describe('reviewView', () => {
  const comment = (path, line, text) => ({
    path,
    line,
    side: 'RIGHT',
    body: `🧹 **Simplify** · 🟡 Nit · level medium\n\n${text}`,
  })
  const plan = {
    review: {
      commit_id: 'abc',
      event: 'COMMENT',
      body: [
        '### 🪚 Polish round 1 of 2 · level medium',
        '',
        'The quality report: https://ember-workbench.dev/skillsaw/examples/q/index.html',
      ].join('\n'),
      comments: [1, 2, 3, 4, 5, 6].map(n => comment(`src/f${n}.ts`, n * 10, `Finding <${n}>.`)),
    },
    replies: [
      { comment: 1, path: 'src/f2.ts', line: 20, body: '**✅ Fixed** in `d1`\n\nThe fix.' },
      { comment: 0, path: 'src/f1.ts', line: 10, body: '**⏸️ Not fixed**\n\nBelow the level.' },
    ],
  }
  const html = reviewView(plan)

  it('renders the review body as Markdown, with the report as a link in the site', () => {
    assert.match(html, /<h4>🪚 Polish round 1 of 2 · level medium<\/h4>/)
    assert.match(html, /<a href="\.\.\/examples\/q\/index\.html">examples\/q\/index\.html<\/a>/)
    assert.doesNotMatch(html, /href="https:/)
  })

  it('points a Markdown link to the report into the site too', () => {
    const body =
      '| Report |\n|---|\n| [Round 2](https://ember-workbench.dev/skillsaw/examples/q/index.html) |'
    const view = reviewView({ ...plan, review: { ...plan.review, body } })
    assert.match(view, /<td><a href="\.\.\/examples\/q\/index\.html">Round 2<\/a><\/td>/)
    assert.doesNotMatch(view, /href="https:/)
  })

  it('gives one thread for each comment, with its file, its line and its text', () => {
    assert.equal(html.match(/<li class="thread">/g).length, 6)
    assert.match(html, /<code>src\/f3\.ts<\/code> line 30/)
    assert.match(html, /<strong>Simplify<\/strong> · 🟡 Nit/)
    assert.match(html, /Finding &lt;3&gt;\./)
  })

  it('puts each reply below the comment that it answers', () => {
    const first = html.slice(html.indexOf('src/f1.ts'), html.indexOf('src/f2.ts'))
    assert.match(first, /class="thread-msg reply md"[\s\S]*Not fixed/)
    const second = html.slice(html.indexOf('src/f2.ts'), html.indexOf('src/f3.ts'))
    assert.match(second, /class="thread-msg reply md"[\s\S]*Fixed<\/strong> in <code>d1<\/code>/)
    const third = html.slice(html.indexOf('src/f3.ts'), html.indexOf('src/f4.ts'))
    assert.doesNotMatch(third, /reply/)
  })

  it('shows four threads, and the others in a details element', () => {
    const [open, more] = html.split('<details')
    assert.equal(open.match(/<li class="thread">/g).length, 4)
    assert.match(more, /<summary>The other 2 comments<\/summary>/)
    assert.match(more, /<ol class="threads" start="5">/)
  })

  it('gives one thread alone, for a page that shows one example', () => {
    const one = reviewThread(plan, 1)
    assert.equal(one.match(/<li class="thread">/g).length, 1)
    assert.match(one, /src\/f2\.ts<\/code> line 20[\s\S]*Finding &lt;2&gt;[\s\S]*The fix\./)
  })

  it('has no details element with four comments or fewer', () => {
    const short = {
      ...plan,
      review: { ...plan.review, comments: plan.review.comments.slice(0, 4) },
    }
    assert.doesNotMatch(reviewView(short), /<details/)
  })
})

describe('dataUri', () => {
  it('gives a base64 data URI with the media type of the file', () => {
    assert.equal(dataUri('a.vtt', Buffer.from('WEBVTT')), 'data:text/vtt;base64,V0VCVlRU')
  })
})

describe('configKeys', () => {
  it('gives the rows of the keys that start with a prefix', () => {
    const readme = [
      '## Config keys',
      '',
      '| Key | Default | Meaning | Who reads it |',
      '|-----|---------|---------|--------------|',
      '| `docs.prd` | `docs/prd` | The folder. | CLI |',
      '| `prd.regimes` | `[]` | The regimes. | CLI |',
      '| `pr.base` | main | The base. | Agent |',
      '',
      'Text after the table.',
    ].join('\n')
    const html = configKeys(readme, ['prd.', 'docs.prd'])
    assert.match(html, /docs\.prd/)
    assert.match(html, /prd\.regimes/)
    assert.doesNotMatch(html, /pr\.base/)
  })
})

describe('footer', () => {
  const family = JSON.parse(
    readFileSync(join(root, 'scripts/workbench-footer/family.json'), 'utf8'),
  )
  const html = footer('', 'index.html')
  const guide = footer('../', 'guide/tree.html')

  it('gives the licence and its holder, with the photo of the holder', () => {
    assert.match(
      html,
      /MIT © <a class="wb-holder" href="https:\/\/joegaudet\.com\/"><img src="https:\/\/ember-workbench\.dev\/images\/joe\.webp" alt="" width="22" height="22">Joe Gaudet<\/a>/,
    )
  })

  it('gives the links of the site in the fixed order, each with its file', () => {
    const names = page => {
      const list = /<ul class="wb-links">([\s\S]*?)<\/ul>/.exec(page)[1]
      return [...list.matchAll(/<a href="([^"]+)">([^<]+)<\/a>/g)].map(m => `${m[2]} ${m[1]}`)
    }
    assert.deepEqual(names(html), [
      'Guide guide/index.html',
      'GitHub https://github.com/ember-workbench/skillsaw',
      'npm https://www.npmjs.com/package/@skillsaw/cli',
      'llms.txt llms.txt',
    ])
    assert.deepEqual(names(guide), [
      'Home ../index.html',
      'Guide ../guide/index.html',
      'GitHub https://github.com/ember-workbench/skillsaw',
      'npm https://www.npmjs.com/package/@skillsaw/cli',
      'llms.txt ../llms.txt',
    ])
  })

  it('keeps the Workbench badge that the other Workbench sites test for', () => {
    assert.match(
      html,
      /<a href="https:\/\/ember-workbench\.dev\/"[\s\S]*?Part of Ember Workbench<\/a/,
    )
    assert.match(html, /<img\s+src="https:\/\/ember-workbench\.dev\/images\/logo\.svg"\s+alt=""/)
  })

  it('lists each Workbench tool once, in the order of the kit, and marks skillsaw', () => {
    // The kit puts the tools in one list for each kind (library, app, tooling).
    const lists = [...html.matchAll(/<ul class="wb-tools"[^>]*>([\s\S]*?)<\/ul>/g)].map(m => m[1])
    assert.deepEqual(
      lists.flatMap(list => [...list.matchAll(/>([^<>]+)<\/a>/g)].map(m => m[1])),
      KINDS.flatMap(([kind]) => family.tools.filter(t => t.kind === kind).map(t => t.name)),
    )
    assert.equal(html.match(/aria-current=/g).length, 1)
    assert.match(html, /<a href="https:\/\/ember-workbench\.dev\/skillsaw\/" aria-current="page">/)
  })

  it('finds the copy of the footer kit current and with no hand edit', () => {
    assert.deepEqual(check(root), [])
  })
})

describe('build', () => {
  const first = build(root)

  // The group of a guide page: the label of the menu group that has the current page.
  const groupOf = name => {
    const html = first.get(`guide/${name}.html`)
    const menu = html.slice(html.indexOf('<div class="guide-sidebar">'))
    const labels = menu.slice(0, menu.indexOf('class="active"')).match(/<li><p>[^<]+<\/p>/g)
    return labels.at(-1).slice(7, -4)
  }

  it('gives the same bytes when it runs two times', () => {
    assert.deepEqual([...build(root)], [...first])
  })

  it('puts the shared header on each page, with its search and the CSS of the kit', () => {
    for (const [name, html] of first) {
      if (!name.endsWith('.html')) continue
      const up = name.includes('/') ? '../' : ''
      assert.ok(html.includes(header(up, name)), name)
      assert.equal(html.match(/<header class="wb-header/g).length, 1, name)
      assert.equal(html.match(/data-workbench-search="(?:header|footer)"/g).length, 2, name)
      const look = up ? 'guide' : 'landing'
      for (const css of ['site.css', `workbench-${look}.css`, 'workbench-footer.css'])
        assert.ok(html.includes(`<link rel="stylesheet" href="${up}${css}">`), `${name}: ${css}`)
    }
  })

  it('gives each guide page the menu of all pages, and marks the page', () => {
    for (const [name, html] of first) {
      if (!name.startsWith('guide/')) continue
      const menu = /<div class="guide-sidebar">[\s\S]*?<\/nav>/.exec(html)[0]
      const active = [...menu.matchAll(/<a href="([^"]+)" class="active" aria-current="page">/g)]
      assert.deepEqual(
        active.map(m => `guide/${m[1]}`),
        [name],
      )
    }
  })

  it('makes the marketing page, one guide page for each skill, and the site files', () => {
    for (const name of [
      'index.html',
      'guide/index.html',
      'guide/code-quality.html',
      'guide/idea.html',
      'guide/tech-tree.html',
      'guide/one-pager.html',
      'guide/design-review.html',
      'guide/prd.html',
      'guide/adr.html',
      'guide/configure.html',
      'guide/ticket.html',
      'guide/bug-report.html',
      'guide/repro.html',
      'guide/quick.html',
      'guide/implement.html',
      'guide/build-component.html',
      'guide/build-backend.html',
      'guide/build-integration.html',
      'guide/land.html',
      'guide/deploy.html',
      'guide/tickets.html',
      'guide/walkthrough.html',
      'guide/test-audit.html',
      'guide/review-guide.html',
      'guide/polish-once.html',
      'guide/polish-loop.html',
      'guide/polish-stack.html',
      'guide/pr.html',
      'guide/remediate-comments.html',
      'guide/lessons.html',
      'guide/rules.html',
      'guide/switchyard.html',
      'sitemap.xml',
      'llms.txt',
    ])
      assert.ok(first.has(name), name)
    assert.doesNotMatch([...first.values()].join(''), /<!--@/, 'each directive is replaced')
  })

  it('puts review-guide in the Review group after code-quality, in the sitemap and in llms.txt', () => {
    assert.match(
      first.get('guide/index.html'),
      /<li><a href="code-quality\.html">code-quality<\/a><\/li>\n<li><a href="review-guide\.html">review-guide<\/a><\/li>\n<li><a href="polish-once\.html">/,
    )
    const url = 'https://ember-workbench.dev/skillsaw/guide/review-guide.html'
    assert.ok(first.get('sitemap.xml').includes(`<loc>${url}</loc>`))
    assert.ok(first.get('llms.txt').includes(`- [review-guide](${url}): `))
  })

  it('puts remediate-comments in the Review group after pr, in the sitemap and in llms.txt', () => {
    assert.match(
      first.get('guide/index.html'),
      /<li><a href="pr\.html">pr<\/a><\/li>\n<li><a href="remediate-comments\.html">remediate-comments<\/a><\/li>\n<li><a href="lessons\.html">lessons<\/a><\/li>\n<\/ul><\/li>\n<li><p>Prove<\/p>/,
    )
    const url = 'https://ember-workbench.dev/skillsaw/guide/remediate-comments.html'
    assert.ok(first.get('sitemap.xml').includes(`<loc>${url}</loc>`))
    assert.ok(first.get('llms.txt').includes(`- [remediate-comments](${url}): `))
    assert.equal(groupOf('remediate-comments'), 'Review')
    assert.equal(groupOf('lessons'), 'Review')
  })

  it('shows the queue and the replies of a real run on the remediate-comments page', () => {
    const page = first.get('guide/remediate-comments.html')
    const queue = JSON.parse(
      readFileSync(join(root, 'site/examples/remediate-comments/queue.json'), 'utf8'),
    )
    assert.equal(queue.threads.length, 3)
    for (const t of queue.threads) assert.ok(page.includes(`<code>${t.path}`), t.id)
    assert.match(page, /<strong>Fixed<\/strong> in <code>[0-9a-f]{7}<\/code>/)
    assert.match(page, /<strong>Declined<\/strong>/)
    assert.match(page, /Authored by Claude Code \(anthropic\)/)
    assert.doesNotMatch(page, /skillsaw:review/, 'the marker stays hidden, as on GitHub')
  })

  it('names remediate-comments on the marketing page: the Review links, the list and the CLI table', () => {
    const home = first.get('index.html')
    assert.match(
      home,
      /<a href="guide\/remediate-comments\.html"><code>remediate-comments<\/code><\/a>/,
    )
    assert.match(home, /<code>remediate threads<\/code>, <code>reply<\/code>/)
  })

  it('puts one-pager, land, deploy and release-checklist in a Rollout group after Prove, in the sitemap and in llms.txt', () => {
    const page = first.get('guide/index.html')
    assert.match(
      page,
      /<li><p>Prove<\/p><ul>[\s\S]*?<\/ul><\/li>\n<li><p>Rollout<\/p><ul>\n<li><a href="one-pager\.html">one-pager<\/a><\/li>\n<li><a href="land\.html">land<\/a><\/li>\n<li><a href="deploy\.html">deploy<\/a><\/li>\n<li><a href="release-checklist\.html">release-checklist<\/a><\/li>\n<\/ul><\/li>/,
    )
    assert.equal(groupOf('deploy'), 'Rollout')
    assert.equal(groupOf('land'), 'Rollout')
    assert.doesNotMatch(/<li><p>Plan<\/p><ul>[\s\S]*?<\/ul><\/li>/.exec(page)[0], /one-pager/)
    assert.equal(groupOf('one-pager'), 'Rollout')
    assert.equal(groupOf('release-checklist'), 'Rollout')
    const url = 'https://ember-workbench.dev/skillsaw/guide/release-checklist.html'
    assert.ok(first.get('sitemap.xml').includes(`<loc>${url}</loc>`))
    assert.ok(first.get('llms.txt').includes(`- [release-checklist](${url}): `))
  })

  it('puts bug-report in Track, and quick and repro in a Build group', () => {
    const page = first.get('guide/index.html')
    assert.match(
      page,
      /<li><p>Track<\/p><ul>\n<li><a href="bug-report\.html">bug-report<\/a><\/li>/,
    )
    assert.match(
      page,
      /<li><p>Build<\/p><ul>\n<li><a href="quick\.html">quick<\/a><\/li>\n<li><a href="repro\.html">repro<\/a><\/li>/,
    )
    assert.equal(groupOf('quick'), 'Build')
  })

  it('names the Rollout and Measure phases in the chain of the guide', () => {
    const chain = /<h2 id="chain">[\s\S]*?<\/table>/.exec(first.get('guide/index.html'))[0]
    assert.match(chain, /<td>Rollout<\/td><td><a href="one-pager\.html">/)
    assert.match(chain, /<td>Rollout<\/td><td><a href="deploy\.html">/)
    assert.match(chain, /<td>Track<\/td><td><a href="bug-report\.html">/)
    assert.match(chain, /<td>Build<\/td><td><a href="quick\.html">/)
    assert.match(chain, /<td>Rollout<\/td><td><a href="release-checklist\.html">/)
    assert.match(chain, /<td>Rollout<\/td><td>Feature flags/)
    assert.match(chain, /<td>Measure<\/td><td>On the bench/)
  })

  it('puts polish-stack after polish-loop, and links it from the pages that name a stack', () => {
    assert.match(
      first.get('guide/index.html'),
      /<li><a href="polish-loop\.html">polish-loop<\/a><\/li>\n<li><a href="polish-stack\.html">polish-stack<\/a><\/li>\n<li><a href="pr\.html">/,
    )
    for (const name of ['polish-loop', 'polish-once', 'pr', 'review-guide', 'index'])
      assert.match(first.get(`guide/${name}.html`), /<a href="polish-stack\.html">/, name)
    assert.match(first.get('index.html'), /href="guide\/polish-stack\.html"/)
    const page = first.get('guide/polish-stack.html')
    for (const id of ['why', 'when', 'wave', 'example', 'review', 'push', 'commands', 'config'])
      assert.match(page, new RegExp(`<h2 id="${id}">`), id)
    // The example is invented: the page says so before its first part.
    assert.ok(
      page.indexOf('This is an invented example.') < page.indexOf('id="example-stack"'),
      'the example has its mark',
    )
    assert.match(
      page,
      /<span class="tok-cmd">git<\/span> push <span class="tok-flag">--atomic<\/span> origin holds-api/,
    )
  })

  it('shows the interview of the review-guide run, and names the area review on the polish pages', () => {
    const page = first.get('guide/review-guide.html')
    assert.match(page, /iv-review-guide/)
    // The guide of this repo, from its file: the frontmatter as it is, and the text as a page.
    assert.match(page, /<span class="tok-cmd">name:<\/span> skill-text/)
    assert.match(page, /<h5>The interview<\/h5>/)
    assert.match(page, /<strong>Must:<\/strong> A skill calls the CLI as <code>npx @skillsaw\/cli/)
    for (const name of ['guide/polish-once.html', 'guide/polish-loop.html'])
      assert.match(first.get(name), /<a href="review-guide\.html">/, name)
    assert.match(first.get('index.html'), /href="guide\/review-guide\.html"/)
  })

  it('shows the section form, the nested REVIEW.md and the eight starters on the review-guide page', () => {
    const page = first.get('guide/review-guide.html')
    for (const id of ['sections', 'nested', 'starters'])
      assert.match(page, new RegExp(`<h2 id="${id}">`), id)
    // The tabs of the starters come from the files of skills/review-guide/starters.
    const rows = starterRows(root)
    assert.deepEqual(
      rows.map(r => r.name),
      [
        'django',
        'django-package',
        'django-migrations',
        'rails',
        'rails-engine',
        'rails-migrations',
        'ember-addon',
        'react',
      ],
    )
    for (const { name, sections } of rows) {
      assert.match(page, new RegExp(`role="tab" id="starters-tab-\\d"[^>]*>${name}</button>`), name)
      assert.ok(sections.length > 2, name)
      for (const section of sections) assert.ok(page.includes(esc(section)), `${name}: ${section}`)
    }
    assert.ok(rows[0].sections.includes('Object access by id (Important)'))
    // One section of a starter is the example: its heading with the severity, and its two lists.
    assert.match(page, /<h5>Object access by id \(Important\)<\/h5>/)
    assert.match(page, /<p>Flag:<\/p>\n<ul>\n<li>An endpoint, a task or a serializer field/)
    assert.match(page, /<p>Do not flag:<\/p>\n<ul>\n<li>A view that uses a base queryset/)
    assert.match(page, /starter=django/)
    assert.match(first.get('llms.txt'), /\[review-guide\]\([^)]+\): .*starter/)
  })

  // The four examples: the three framework starters and one migrations starter.
  const EXAMPLES = ['django', 'django-migrations', 'rails', 'react']

  it('has the change and the findings of a real area review for four starters', () => {
    for (const { name, sections } of starterRows(root)) {
      const example = starterExample(root, name)
      assert.equal(example !== undefined, EXAMPLES.includes(name), name)
      if (!example) continue
      const { files, review } = example
      assert.equal(review.starter, name)
      const added = files.flatMap(f => f.lines.filter(l => l.type === 'add'))
      assert.ok(added.length >= 20 && added.length <= 60, `${name}: ${added.length} new lines`)
      assert.ok(review.findings.length >= 2, name)
      const cited = new Set()
      for (const f of [...review.findings, ...review.notFlagged]) {
        const at = `${name}: ${f.path}:${f.line}`
        const file = files.find(file => file.path === f.path)
        assert.ok(file, `${at} is not a file of the change`)
        assert.ok(
          file.lines.some(l => l.n === f.line && l.type !== 'del'),
          `${at} is not a line of the change`,
        )
        // The section is a heading of the starter, and the severity is one that the heading or
        // a line of the section gives.
        const heading = sections.find(s => s.replace(/ \((Important|Nit)\)$/, '') === f.section)
        assert.ok(heading, `${at}: no section "${f.section}"`)
        if (!f.severity) continue
        cited.add(f.section)
        // The severity of the heading, else one that a line of the section gives.
        const ofHeading = / \((Important|Nit)\)$/.exec(heading)?.[1]
        const lines = starterSection(root, name, heading).split('\n').slice(1).join('\n')
        assert.ok(
          ofHeading
            ? f.severity === ofHeading || lines.includes(`(${f.severity})`)
            : lines.includes(`(${f.severity})`),
          `${at}: the section does not give ${f.severity}`,
        )
        assert.ok(f.finding && f.remediation, at)
      }
      assert.ok(cited.size >= 2, `${name}: the findings cite two sections or more`)
      assert.equal(review.notFlagged.length, 1, `${name}: one "Do not flag" item`)
    }
  })

  it('reads the files of a unified diff, each line with its number in the new file', () => {
    const [file, second] = diffFiles(
      [
        'diff --git a/app/a.rb b/app/a.rb',
        'index 1..2 100644',
        '--- a/app/a.rb',
        '+++ b/app/a.rb',
        '@@ -4,3 +4,4 @@ class A',
        ' one',
        '-two',
        '+2',
        '+3',
        ' four',
        'diff --git a/new.py b/new.py',
        'new file mode 100644',
        '--- /dev/null',
        '+++ b/new.py',
        '@@ -0,0 +1 @@',
        '+x = 1',
        '',
      ].join('\n'),
    )
    assert.equal(file.path, 'app/a.rb')
    assert.deepEqual(file.lines, [
      { type: 'hunk', text: '@@ -4,3 +4,4 @@ class A' },
      { type: 'ctx', text: 'one', n: 4 },
      { type: 'del', text: 'two' },
      { type: 'add', text: '2', n: 5 },
      { type: 'add', text: '3', n: 6 },
      { type: 'ctx', text: 'four', n: 7 },
    ])
    assert.deepEqual(second.lines[1], { type: 'add', text: 'x = 1', n: 1 })
  })

  it('reads two hunks, a line with no text and a note of diff, and refuses a hunk with no file', () => {
    const [file] = diffFiles(
      [
        'diff --git a/a.js b/a.js',
        '--- a/a.js',
        '+++ b/a.js',
        '@@ -1,3 +1,3 @@',
        ' one',
        '',
        '-three',
        '+3',
        '\\ No newline at end of file',
        '@@ -20,1 +20,2 @@',
        ' twenty',
        '+more',
        '',
      ].join('\n'),
    )
    assert.deepEqual(
      file.lines.map(l => `${l.type}:${l.n ?? ''}`),
      ['hunk:', 'ctx:1', 'ctx:2', 'del:', 'add:3', 'hunk:', 'ctx:20', 'add:21'],
    )
    assert.throws(() => diffFiles('@@ -1 +1 @@\n+x\n'), /a hunk before the first file/)
  })

  it('refuses an example with a severity that a guide does not have, or with no notFlagged', () => {
    const dir = mkdtempSync(join(tmpdir(), 'skillsaw-starter-'))
    const example = join(dir, 'site/examples/review-guide/starters/django')
    mkdirSync(example, { recursive: true })
    writeFileSync(join(example, 'change.diff'), '')
    const finding = { path: 'a.py', line: 1, section: 'S', severity: 'Critical' }
    writeFileSync(
      join(example, 'findings.json'),
      JSON.stringify({ findings: [finding], notFlagged: [] }),
    )
    assert.throws(() => starterExample(dir, 'django'), /django: the severity "Critical"/)
    writeFileSync(join(example, 'findings.json'), JSON.stringify({ findings: [] }))
    assert.throws(() => starterExample(dir, 'django'), /django: no notFlagged list/)
  })

  it('refuses a finding of the marketing page that is not in the example', () => {
    const example = starterExample(root, 'django')
    assert.throws(() => findingExampleView(example, 9), /django has no finding 9/)
    const moved = structuredClone(example)
    moved.review.findings[0].line = 999
    assert.throws(() => findingExampleView(moved, 0), /loans\/views\.py:999 is not in the change/)
  })

  it('marks each line of a finding and each line that the reviewer did not flag', () => {
    const page = first.get('guide/review-guide.html')
    for (const name of EXAMPLES) {
      const { review } = starterExample(root, name)
      const mark = (f, cls) =>
        assert.match(
          page,
          new RegExp(
            `<span class="dl [a-z]+ [a-z -]*${cls}[a-z -]*"><span class="dn">${f.line}</span>`,
          ),
          `${name}: ${f.path}:${f.line} has ${cls}`,
        )
      for (const f of review.findings) mark(f, 'is-hit')
      for (const f of review.notFlagged) mark(f, 'is-clear')
    }
    // One line of django-migrations has a finding and a "Do not flag" item.
    assert.match(page, /<span class="dl add is-hit is-clear"><span class="dn">24<\/span>/)
    // A mark is not only a colour: a screen reader gets a word.
    assert.match(page, /<span class="dn">38<\/span><span class="sr-only">Finding\. <\/span>/)
  })

  it('shows Nit for a section with no severity, and "On each line" for a Tests section', () => {
    const html = sectionList([
      ['Tests', 'Flag:\n- No test (Important).\n- Style\n  of a test (Nit).'],
      ['Names', '- A name says what it does.'],
      ['Money (Important)', 'Flag:\n- A float.'],
    ])
    assert.match(html, /<li>Tests <span class="sev lines">On each line<\/span><\/li>/)
    assert.match(html, /<li>Names <span class="sev nit">Nit<\/span><\/li>/)
    assert.match(html, /<li>Money <span class="sev important">Important<\/span><\/li>/)
  })

  it('says that the agent asked no question when the Asked tab is empty', () => {
    const page = first.get('guide/review-guide.html')
    assert.match(page, /<p class="iv-lead">The agent asked no question\.<\/p>/)
  })

  it('shows each starter in a tab: what it covers, its sections, its example and its full text', () => {
    const page = first.get('guide/review-guide.html')
    assert.match(page, /<h2 id="starters">/)
    for (const [i, { name, sections }] of starterRows(root).entries()) {
      assert.match(
        page,
        new RegExp(`<button type="button" role="tab" id="starters-tab-${i}"[^>]*>${name}</button>`),
        name,
      )
      const panel = page.slice(
        page.indexOf(`id="starters-panel-${i}"`),
        i === starterRows(root).length - 1
          ? page.indexOf('<h3 id="copy">')
          : page.indexOf(`id="starters-panel-${i + 1}"`),
      )
      assert.match(panel, /<p class="starter-covers">/, name)
      const { paths } = starterRows(root)[i]
      assert.ok(paths.length > 0, name)
      for (const glob of paths)
        assert.ok(panel.includes(`<code>${glob}</code>`), `${name}: ${glob}`)
      // The sections with their severity, then the full text from the starter file.
      for (const section of sections) {
        const [, title, severity] = /^(.*?)(?: \((Important|Nit)\))?$/.exec(section)
        assert.ok(
          panel.includes(
            `<li>${esc(title)} <span class="sev ${severity ? severity.toLowerCase() : 'lines'}">`,
          ),
          `${name}: ${section}`,
        )
        assert.ok(panel.includes(`<h5>${esc(section)}</h5>`), `${name}: the text of ${section}`)
      }
      assert.match(panel, /<details class="starter-text">/, name)
      // The build highlights the frontmatter, so `name:` is in a span.
      assert.match(panel, new RegExp(`name:(</span>)? ${name}\n`), `${name}: the frontmatter`)
      const example = starterExample(root, name)
      assert.equal(panel.includes('class="xr"'), !!example, name)
      for (const f of example?.review.findings ?? []) {
        assert.ok(panel.includes(`<code>${esc(f.path)}:${f.line}</code>`), `${name}: ${f.path}`)
        // The badge of the finding is in the head of its own card.
        assert.ok(
          panel.includes(
            `<p class="finding-head"><span class="sev ${f.severity.toLowerCase()}">${f.severity}</span> <span class="finding-sec">${esc(f.section)}</span> <code>${esc(f.path)}:${f.line}</code></p>`,
          ),
          `${name}: the head of ${f.path}:${f.line}`,
        )
      }
      if (example) assert.match(panel, /class="finding is-clear"/, `${name}: the Do not flag item`)
    }
    // A line of the diff with a finding has a mark, and a new line has its number.
    assert.match(page, /<span class="dl add is-hit"><span class="dn">38<\/span>/)
  })

  it('shows a nested REVIEW.md and the real interview of starter= on the review-guide page', () => {
    const page = first.get('guide/review-guide.html')
    assert.match(page, /<h3 id="nested-example">/)
    assert.match(page, /services\/billing\/REVIEW\.md/)
    assert.match(page, /Guide: services\/billing \(repo\)/)
    assert.match(
      page,
      /<h3 id="copy"><a class="anchor" href="#copy">How to copy a starter<\/a><\/h3>/,
    )
    assert.match(page, /id="iv-review-guide-starter-tab-0"/)
    assert.match(page, /id="iv-review-guide-tab-0"/, 'the first interview stays')
    assert.match(page, /\/skillsaw:review-guide starter=django/)
  })

  it('gives review guides their own section on the marketing page, with one real finding', () => {
    const page = first.get('index.html')
    const at = page.indexOf('<section class="px scn" id="guides"')
    assert.ok(at > 0)
    const section = page.slice(at, page.indexOf('</section>', at))
    assert.match(section, /<h2 id="guides-title">/)
    for (const name of ['django', 'rails', 'react'])
      assert.ok(section.includes(`<code>${name}</code>`), name)
    const { review } = starterExample(root, 'django')
    const f = review.findings[0]
    assert.ok(section.includes(`<code>${f.path}:${f.line}</code>`))
    assert.ok(section.includes(`<span class="finding-sec">${f.section}</span>`))
    assert.match(section, /<span class="sev important">Important<\/span>/)
    assert.match(section, /<span class="dl add is-hit"><span class="dn">38<\/span>/)
    assert.equal(section.match(/class="finding"/g).length, 1, 'one finding')
    assert.match(section, /href="guide\/review-guide\.html#starters"/)
    // The section is after the polish review and before the ladder.
    assert.ok(page.indexOf('id="review"') < at && at < page.indexOf('id="ladder"'))
  })

  it('refuses a starter section that does not exist', () => {
    assert.throws(() => starterSection(root, 'django', 'No such section'), /no section/)
  })

  it('finds the committed site up to date: run `pnpm site` if this fails', () => {
    for (const [name, text] of first) {
      const file = join(root, 'site', name)
      assert.ok(existsSync(file), `site/${name} is missing`)
      assert.ok(readFileSync(file, 'utf8') === text, `site/${name} is not up to date`)
    }
  })

  it('highlights each code block of each page, and loads no highlighter in the browser', () => {
    for (const [name, html] of first) {
      if (!name.endsWith('.html')) continue
      const blocks = [...html.matchAll(/<pre[^>]*>([\s\S]*?)<\/pre>/g)].map(m => m[1])
      // A `text` block is a file, for example a Markdown file: it has no tokens.
      for (const block of blocks.filter(b => !b.startsWith('<code data-lang="text">')))
        assert.match(block, /<span class="tok-cmd">/, `${name}: ${block}`)
      if (name === 'guide/release-checklist.html')
        assert.ok(
          blocks.some(b => b.startsWith('<code data-lang="text">---\napp: web')),
          name,
        )
      const scripts = [...html.matchAll(/<script\b[^>]*\ssrc="([^"]*)"/g)].map(m => m[1])
      const up = name.includes('/') ? '../' : ''
      // site.js and the Scribe palette of the header: no highlighter.
      assert.deepEqual(scripts, [`${up}site.js`, `${up}vendor/scribe-palette/palette.js`], name)
    }
  })

  it('highlights the commands of a run after the prompt, and keeps the notes as comments', () => {
    const html = first.get('guide/code-quality.html')
    assert.match(
      html,
      /<span class="p" aria-hidden="true">\$ <\/span><span class="tok-cmd">skillsaw<\/span> livery set <span class="tok-flag">--name<\/span> <span class="tok-str">"Switchyard"<\/span> <span class="tok-flag">--accent<\/span> <span class="tok-str">'#4f46e5'<\/span>/,
    )
    assert.match(
      html,
      /<span class="tok-cmd">skillsaw<\/span> quality doctor<span class="c"> {3}# before the install/,
    )
  })

  it('shows a --- line of a run as a note, with no prompt', () => {
    const html = first.get('guide/walkthrough.html')
    assert.match(html, /\n<span class="c">--- 2026-12-02, with the fixed CLI/)
  })

  it('keeps the livery command a highlighted command that site.js can change', () => {
    assert.match(
      first.get('index.html'),
      /<code data-livery-command><span class="tok-cmd">npx<\/span> @skillsaw\/cli livery set <span class="tok-flag">--name<\/span> <span class="tok-str">"Acme"<\/span> <span class="tok-flag">--accent<\/span> <span class="tok-str">"#0ea5e9"<\/span><\/code>/,
    )
  })

  it('gives each h2 and h3 of a guide page an id and a link to it (BRAND.md section 12)', () => {
    for (const [name, html] of first) {
      if (!name.startsWith('guide/')) continue
      const main = /<main[\s\S]*?<\/main>/.exec(html)[0]
      for (const [h] of main.matchAll(/<h[23]\b[\s\S]*?<\/h[23]>/g))
        assert.match(h, /^<h[23] id="([^"]+)"><a class="anchor" href="#\1">/, `${name}: ${h}`)
    }
  })

  it('puts the same footer on the marketing page and on each guide page', () => {
    const footers = [...first]
      .filter(([name]) => name.endsWith('.html'))
      .map(([name, text]) => [name, /<footer[\s\S]*?<\/footer>/.exec(text)?.[0]])
    for (const [name, html] of footers) {
      const up = name.includes('/') ? '../' : ''
      assert.equal(html, footer(up, name), name)
    }
  })
})
