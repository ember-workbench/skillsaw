// Tests for the copy of the example artifacts into site/examples.
import assert from 'node:assert/strict'
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

import { copyExamples, rebuildExamples, writeLadder, writeTreeInputs } from './site-examples.mjs'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')

const put = (root, path, text) => {
  mkdirSync(dirname(join(root, path)), { recursive: true })
  writeFileSync(join(root, path), text)
}

const index = (...ids) => JSON.stringify(ids.map(id => ({ id, href: `${id}/index.html` })))

// A source folder with the layout of a real run, and small files.
function fixture() {
  const src = mkdtempSync(join(tmpdir(), 'skillsaw-examples-src-'))
  const prd =
    '<a href="../../one-pagers/2026-12-02-x/index.html">plan</a>' +
    '<script src="../_assets/mermaid.min.js"></script>'
  put(src, 'prd/2026-12-02-x/index.html', prd)
  put(src, 'prd/2026-12-02-x/screens/used.png', 'png')
  put(src, 'prd/_assets/mermaid.min.js', 'js')
  put(src, 'prd/screens/run-1280.png', 'a picture of the run, not a part of the page')
  put(src, 'prd/index-of-kind.html', index('2026-12-02-x'))
  put(src, 'prd/interview.json', '{"skill":"prd","note":"/Users/somebody/dev/app/cli.js"}')
  put(src, 'one-pager/2026-12-02-x/index.html', '<p>plan</p>')
  put(src, 'one-pager/2026-12-02-x/ui/a.html', '<p>mock-up</p>')
  put(src, 'one-pager/index-of-kind.html', index('2026-12-02-x'))
  put(src, 'one-pager/interview.json', '{"skill":"feature-one-pager"}')
  symlinkSync('one-pager', join(src, 'one-pagers'))
  // A walkthrough source has its page in the kind folder, with other files of the run.
  put(src, 'walkthrough/index.html', '<img src="shots/01.png">')
  put(src, 'walkthrough/steps.json', '[]')
  put(src, 'walkthrough/shots/01.png', 'png')
  put(src, 'walkthrough/inline.html', 'a large copy')
  put(src, 'walkthrough/index-of-kind.html', index('2026-12-02-w'))
  // A report is there two times: with a short name, and with the name that the CLI gave.
  put(src, 'code-quality/round-1/index.html', '<p>report 2</p>')
  put(src, 'code-quality/2026-12-02-b/index.html', '<p>report 1</p>')
  put(src, 'code-quality/2026-12-02-b-02/index.html', '<p>report 2</p>')
  put(src, 'code-quality/index-of-kind.html', index('2026-12-02-b-02', '2026-12-02-b'))
  put(src, 'pr/round-1.md', '### Polish round 1 of 2')
  put(src, 'remediate-comments/queue.json', '{"threads":[]}')
  put(src, 'remediate-comments/round-1.md', '# Replies of round 1 in /Users/somebody/dev/app')
  put(src, 'remediate-comments/interview.json', '{"skill":"remediate-comments"}')
  // The narrated run has a newer copy of the walkthrough page, with its video.
  put(src, 'walkthrough-video/walkthrough/index.html', '<video src="video/walkthrough.mp4">')
  put(src, 'walkthrough-video/walkthrough/steps.json', '{"video":{}}')
  put(src, 'walkthrough-video/walkthrough/shots/01.png', 'png 2')
  for (const name of ['walkthrough.mp4', 'poster.png', 'captions.vtt', 'timeline.json'])
    put(src, `walkthrough-video/walkthrough/video/${name}`, name)
  put(src, 'walkthrough-video/walkthrough/video/cache/a.wav', 'audio cache')
  put(src, 'walkthrough-video/walkthrough/video/work/frame.png', 'work file')
  put(src, 'walkthrough-video/fetch.mp4', 'a copy of the run')
  // A design review that is open: the answers are not for the site.
  put(src, 'design-review/2026-12-02-r/index.html', '<iframe src="stages/a.html">')
  put(src, 'design-review/2026-12-02-r/stages/a.html', '<p>mock-up</p>')
  put(src, 'design-review/2026-12-02-r/review.json', '{}')
  put(src, 'design-review/2026-12-02-r/responses.json', '{}')
  put(src, 'design-review/2026-12-02-r/responses/ana.json', '{}')
  put(src, 'design-review/index-of-kind.html', index('2026-12-02-r'))
  put(src, 'design-review/interview.json', '{"skill":"design-review"}')
  // A skill with no page has only its interview record.
  put(src, 'review-guide/interview.json', '{"skill":"review-guide"}')
  // The examples of the review-guide page: a review, the run of a starter, and for each starter
  // example the change and the findings of its area review.
  put(src, 'review-guide/round-1.review.json', '{"review":{}}')
  put(src, 'review-guide-starter/interview.json', '{"skill":"review-guide"}')
  put(src, 'review-guide/starters/django/change.diff', 'diff --git a/a.py b/a.py\n')
  put(
    src,
    'review-guide/starters/django/findings.json',
    '{"starter":"django","reviewer":"/Users/ana/dev/app/cli.js"}',
  )
  put(src, 'review-guide/starters/django/notes.txt', 'the work file of a run')
  return src
}

describe('copyExamples', () => {
  it('copies each page to the folder that it has in a host repo, with no change', () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(fixture(), dest)
    const read = path => readFileSync(join(dest, path), 'utf8')
    const has = path => existsSync(join(dest, path))

    assert.match(read('skillsaw/prd/2026-12-02-x/index.html'), /href="\.\.\/\.\.\/one-pagers\//)
    assert.ok(has('skillsaw/prd/2026-12-02-x/screens/used.png'))
    assert.ok(has('skillsaw/prd/_assets/mermaid.min.js'))
    assert.ok(!has('skillsaw/prd/screens'), 'the pictures of the run are not a part of the site')
    assert.equal(read('skillsaw/prd/index.html'), index('2026-12-02-x'))
    assert.ok(has('skillsaw/one-pagers/2026-12-02-x/ui/a.html'))
    assert.ok(has('skillsaw/one-pagers/index.html'))
    assert.ok(has('skillsaw/walkthroughs/2026-12-02-w/index.html'))
    assert.ok(has('skillsaw/walkthroughs/2026-12-02-w/steps.json'))
    assert.ok(has('skillsaw/walkthroughs/2026-12-02-w/shots/01.png'))
    assert.ok(!has('skillsaw/walkthroughs/2026-12-02-w/inline.html'))
    assert.equal(read('skillsaw/quality/2026-12-02-b/index.html'), '<p>report 1</p>')
    assert.equal(read('skillsaw/quality/2026-12-02-b-02/index.html'), '<p>report 2</p>')
    assert.ok(!has('skillsaw/quality/round-1'), 'one copy of each report')
    assert.equal(read('pr/round-1.md'), '### Polish round 1 of 2')
    assert.equal(read('interviews/feature-one-pager.json'), '{"skill":"feature-one-pager"}')
    assert.match(read('interviews/prd.json'), /"~\/dev\/app\/cli\.js"/, 'no home folder name')
    assert.equal(read('interviews/review-guide.json'), '{"skill":"review-guide"}')
  })

  it('copies the queue and the replies of the remediate-comments page, and its interview', () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(fixture(), dest)
    const read = path => readFileSync(join(dest, path), 'utf8')
    assert.equal(read('remediate-comments/queue.json'), '{"threads":[]}')
    assert.equal(read('remediate-comments/round-1.md'), '# Replies of round 1 in ~/dev/app')
    assert.equal(read('interviews/remediate-comments.json'), '{"skill":"remediate-comments"}')
    assert.ok(!existsSync(join(dest, 'remediate-comments/interview.json')))
  })

  it('copies the review and the starter examples of the review-guide page', () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(fixture(), dest)
    const read = path => readFileSync(join(dest, path), 'utf8')
    assert.equal(read('review-guide/round-1.review.json'), '{"review":{}}')
    assert.equal(read('interviews/review-guide-starter.json'), '{"skill":"review-guide"}')
    assert.equal(read('review-guide/starters/django/change.diff'), 'diff --git a/a.py b/a.py\n')
    // The text of a run goes to a public site: no home folder name, as in each interview.
    assert.equal(
      read('review-guide/starters/django/findings.json'),
      '{"starter":"django","reviewer":"~/dev/app/cli.js"}',
    )
    assert.ok(!existsSync(join(dest, 'review-guide/starters/django/notes.txt')))
  })

  it('writes the config and the tree.json of the knowledge base, so a copy keeps them', () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(fixture(), dest)
    const config = JSON.parse(readFileSync(join(dest, '.skillsaw/config.json'), 'utf8'))
    assert.equal(config.docs.prd, 'skillsaw/prd')
    assert.equal(config.docs.tree, 'skillsaw')
    assert.equal(config.livery.accent, '#4f46e5', 'the livery of the example pages')
    const tree = JSON.parse(readFileSync(join(dest, 'skillsaw/tree.json'), 'utf8'))
    assert.ok(tree.groups.length > 0)
    assert.equal(tree.published, undefined, 'a claude.ai link is private: the site has none')
  })

  it('copies the narrated walkthrough with its video, and not the work files of the video', () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(fixture(), dest)
    const page = 'skillsaw/walkthroughs/2026-12-02-w'
    const has = path => existsSync(join(dest, page, path))
    assert.match(readFileSync(join(dest, page, 'index.html'), 'utf8'), /<video/)
    assert.equal(readFileSync(join(dest, page, 'shots/01.png'), 'utf8'), 'png 2')
    for (const name of ['walkthrough.mp4', 'poster.png', 'captions.vtt', 'timeline.json'])
      assert.ok(has(`video/${name}`), name)
    assert.ok(!has('video/cache'), 'the audio cache is not for the site')
    assert.ok(!has('video/work'))
    assert.ok(!has('fetch.mp4'))
  })

  it('copies a design review page and its stages, and never the answers or the source', () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(fixture(), dest)
    const has = path => existsSync(join(dest, 'skillsaw/design-reviews', path))
    assert.ok(has('index.html'))
    assert.ok(has('2026-12-02-r/index.html'))
    assert.ok(has('2026-12-02-r/stages/a.html'))
    assert.ok(!has('2026-12-02-r/review.json'))
    assert.ok(!has('2026-12-02-r/responses.json'), 'the answers of reviewers are not public')
    assert.ok(!has('2026-12-02-r/responses'))
    assert.ok(existsSync(join(dest, 'interviews/design-review.json')))
  })

  it('removes the private claude.ai link of a live review from each copied page', () => {
    const src = fixture()
    const live = 'https://claude.ai/artifact/Abc_12-x'
    put(src, 'design-review/2026-12-02-r/index.html', `<td>Published on claude.ai: ${live}.</td>`)
    put(src, 'design-review/index-of-kind.html', `${index('2026-12-02-r')} "change":"${live}"`)
    put(src, 'design-review/interview.json', `{"note":"${live}"}`)
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(src, dest)
    for (const path of [
      'skillsaw/design-reviews/2026-12-02-r/index.html',
      'skillsaw/design-reviews/index.html',
      'interviews/design-review.json',
    ]) {
      const text = readFileSync(join(dest, path), 'utf8')
      assert.ok(!text.includes('claude.ai/artifact'), `${path} has the private link`)
    }
    const page = readFileSync(join(dest, 'skillsaw/design-reviews/2026-12-02-r/index.html'), 'utf8')
    assert.match(page, /Published on claude\.ai\. The link is private to the reviewers\./)
  })

  it('gives the same files when it runs two times, and removes a stale file', () => {
    const src = fixture()
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    copyExamples(src, dest)
    const first = readFileSync(join(dest, 'skillsaw/prd/2026-12-02-x/index.html'), 'utf8')
    put(dest, 'skillsaw/prd/stale.html', 'old')
    copyExamples(src, dest)
    assert.equal(readFileSync(join(dest, 'skillsaw/prd/2026-12-02-x/index.html'), 'utf8'), first)
    assert.ok(!existsSync(join(dest, 'skillsaw/prd/stale.html')))
  })

  it('refuses a target folder that is not named examples', () => {
    assert.throws(() => copyExamples(fixture(), mkdtempSync(join(tmpdir(), 'x-'))), /examples/)
  })
})

describe('writeTreeInputs', () => {
  it('writes the livery and the walkthrough address of the run, and an up link', () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    writeTreeInputs(dest)
    const config = JSON.parse(readFileSync(join(dest, '.skillsaw/config.json'), 'utf8'))
    assert.equal(config.livery.accentDark, '#818cf8')
    assert.match(readFileSync(join(dest, config.livery.logo), 'utf8'), /<svg/)
    assert.equal(config.walkthrough.baseUrl, 'http://localhost:4327/switchyard/guide/')
    const tree = JSON.parse(readFileSync(join(dest, 'skillsaw/tree.json'), 'utf8'))
    assert.match(tree.up.url, /^https:\/\//)
    assert.ok(tree.up.title)
  })
})

describe('writeLadder', () => {
  it('writes the ladder of the example branch from the round records, under its first report', async () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    cpSync(join(ROOT, 'site/examples/pr'), join(dest, 'pr'), { recursive: true })
    writeTreeInputs(dest)
    await writeLadder(dest)
    const tree = JSON.parse(readFileSync(join(dest, 'skillsaw/tree.json'), 'utf8'))
    const ladder = tree.artifacts['polish/feat-design-skill']
    const record = n =>
      JSON.parse(readFileSync(join(ROOT, `site/examples/pr/round-${n}.record.json`), 'utf8'))
    assert.deepEqual(
      { ...ladder, rungs: undefined },
      {
        title: 'feat: design a machine as one interactive page',
        branch: 'feat/design-skill',
        state: 'open',
        parent: 'quality/2026-12-02-feat-design-skill',
        parentFrom: 'flag',
        rungs: undefined,
      },
    )
    assert.deepEqual(
      ladder.rungs.map(r => [r.round, r.rounds, r.date, r.url, r.health]),
      [
        [1, 2, '2026-12-02', record(1).report, [64, 69]],
        [2, 2, '2026-12-02', record(2).report, [69, 74]],
      ],
    )
    const open = n => record(n).findings.filter(f => f.state === 'not-fixed').length
    for (const [i, r] of ladder.rungs.entries())
      assert.equal(
        Object.values(r.open).reduce((a, b) => a + b, 0),
        open(i + 1),
      )
  })

  it('writes no ladder when the round records are not there', async () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    writeTreeInputs(dest)
    await writeLadder(dest)
    const tree = JSON.parse(readFileSync(join(dest, 'skillsaw/tree.json'), 'utf8'))
    assert.equal(tree.artifacts, undefined)
  })
})

// The text of a page with no runtime blocks and no crumbs: the part that the run wrote.
const content = text =>
  text
    .replace(/<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/, '')
    .replace(/<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/, '')
    .replace(/<!-- skillsaw:crumbs -->[\s\S]*?<!-- \/skillsaw:crumbs -->/, '')

// Each page of a run, and each mock-up of the one-pager. Not the kind indexes or the stages.
function pages(root) {
  const out = []
  for (const kind of readdirSync(join(root, 'skillsaw'), { withFileTypes: true })) {
    if (!kind.isDirectory() || kind.name === '_assets') continue
    for (const id of readdirSync(join(root, 'skillsaw', kind.name), { withFileTypes: true })) {
      const dir = join('skillsaw', kind.name, id.name)
      if (!id.isDirectory() || !existsSync(join(root, dir, 'index.html'))) continue
      out.push(join(dir, 'index.html'))
      if (existsSync(join(root, dir, 'ui')))
        for (const ui of readdirSync(join(root, dir, 'ui'))) out.push(join(dir, 'ui', ui))
    }
  }
  return out
}

describe('rebuildExamples', () => {
  // The committed copy of the runs, built again with the CLI of this repo (`pnpm build` first).
  const committed = join(ROOT, 'site/examples')
  const rebuilt = (async () => {
    const dest = join(mkdtempSync(join(tmpdir(), 'skillsaw-examples-out-')), 'examples')
    cpSync(committed, dest, { recursive: true })
    writeTreeInputs(dest)
    await rebuildExamples(dest)
    return dest
  })()
  const base = readFileSync(join(ROOT, 'packages/cli/assets/runtime/base.js'), 'utf8')
  const marker = /function topBar\(\)/.exec(base)?.[0]

  it('gives each page of each kind the runtime of the current CLI', async () => {
    const dest = await rebuilt
    assert.ok(marker, 'base.js has the top bar')
    const list = pages(dest)
    for (const kind of ['one-pagers', 'prd', 'adr', 'walkthroughs', 'quality', 'design-reviews'])
      assert.ok(
        list.some(p => p.includes(`/${kind}/`)),
        `the examples have a page of ${kind}`,
      )
    for (const page of list)
      assert.ok(readFileSync(join(dest, page), 'utf8').includes(marker), `${page} is not current`)
  })

  it('keeps the text that the run wrote in each page', async () => {
    const dest = await rebuilt
    for (const page of pages(dest)) {
      if (!existsSync(join(committed, page))) continue
      const before = content(readFileSync(join(committed, page), 'utf8'))
      assert.equal(content(readFileSync(join(dest, page), 'utf8')), before, page)
    }
  })

  it('gives the same bytes when it runs two times', async () => {
    const dest = await rebuilt
    const first = pages(dest).map(p => readFileSync(join(dest, p), 'utf8'))
    const tree = readFileSync(join(dest, 'skillsaw/index.html'), 'utf8')
    await rebuildExamples(dest)
    assert.deepEqual(
      pages(dest).map(p => readFileSync(join(dest, p), 'utf8')),
      first,
    )
    assert.equal(readFileSync(join(dest, 'skillsaw/index.html'), 'utf8'), tree)
  })

  it('writes the bundle of the knowledge base in bundle/, with the ladder in its viewer', async () => {
    const dest = await rebuilt
    const has = path => existsSync(join(dest, 'bundle', path))
    for (const path of ['index.html', 'overview.html', 'index.md', 'tree.json'])
      assert.ok(has(path), path)
    assert.ok(has('prd/2026-12-02-coverage-command/index.html'))
    assert.ok(has('prd/2026-12-02-coverage-command/index.md'))
    const data = JSON.parse(readFileSync(join(dest, 'bundle/tree.json'), 'utf8'))
    assert.equal(data.mode, 'files', 'the site has no CDN copy of the runtime')
    assert.deepEqual(
      data.groups.flatMap(g => g.projects).flatMap(p => (p.prs ?? []).map(pr => pr.href)),
      [
        'https://ember-workbench.dev/skillsaw/examples/skillsaw/quality/2026-12-02-feat-design-skill-03/index.html',
      ],
    )
    assert.match(readFileSync(join(dest, 'skillsaw/index.html'), 'utf8'), /data-kind="polish"/)
  })

  it('puts the up link first in the crumbs of each page', async () => {
    const dest = await rebuilt
    const prd = readFileSync(
      join(dest, 'skillsaw/prd/2026-12-02-coverage-command/index.html'),
      'utf8',
    )
    const tree = JSON.parse(readFileSync(join(dest, 'skillsaw/tree.json'), 'utf8'))
    const crumbs = /<!-- skillsaw:crumbs -->([\s\S]*?)<!-- \/skillsaw:crumbs -->/.exec(prd)[1]
    assert.match(crumbs, new RegExp(`<li><a href="${tree.up.url.replace(/[.]/g, '\\.')}"`))
  })
})
