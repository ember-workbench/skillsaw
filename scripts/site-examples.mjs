// Copies the example artifacts of a real run into site/examples, and builds each page again.
//
//   node scripts/site-examples.mjs <source folder> [target folder]
//   node scripts/site-examples.mjs --rebuild [target folder]
//
// The copy has the folder layout of a host repo, `skillsaw/<kind>/<id>/`, so each relative
// link of a page (`../../prd/<id>/index.html`, `../_assets/mermaid.min.js`) works with no
// change. A page of a run keeps the runtime of the CLI that built it, so the script builds each
// page again with the CLI of this repo: the text of the run stays, the styles and the scripts are
// current. The round records in pr/ give the polish ladder of the example branch. Then `index all`
// and `tree build` write the indexes, the knowledge base and a breadcrumb in each page, and
// `publish tree --out bundle` writes the knowledge base as one bundle in bundle/. `--rebuild` does the same for the copy that is in the target folder,
// with no source. Do not edit the copies by hand: run it again. Run `pnpm build` first.
//
// The source folder has one folder for each kind:
//
//   <kind>/index-of-kind.html   the index page. Its records name the id of each page.
//   <kind>/<id>/                the built folder of one page. A source with one page can have
//                               the files of the page in <kind>/ itself (the walkthrough).
//   <kind>/_assets/             Mermaid, for a PRD and an ADR
//   <kind>/interview.json       the interview record of the run
//   walkthrough-video/walkthrough/   the narrated run: a newer copy of the walkthrough page,
//                               with video/ (the MP4, the poster, the captions, the timeline)
//   code-quality/quality-history.json   one point for each quality report
//   review-guide/*.review.json   the review of a polish round with an area review
//   review-guide/starters/<name>/   change.diff and findings.json: the example change of a starter
//                               and the findings of its area review
//   pr/*.md                     the pull request text and the round comments
//   remediate-comments/         queue.json of `remediate threads`, the reply record
//                               round-1.replies.json, and round-1.json and round-1.md of
//                               `remediate reply --out`
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { spawnSync } from 'node:child_process'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const CLI = join(ROOT, 'packages/cli')

// Source folder, to the folder of the kind in a host repo.
const KINDS = {
  'one-pager': 'one-pagers',
  prd: 'prd',
  adr: 'adr',
  walkthrough: 'walkthroughs',
  'code-quality': 'quality',
  'design-review': 'design-reviews',
}

// A newer copy of the page files of a kind, from a later run.
const NEWER_PAGE = { walkthrough: 'walkthrough-video/walkthrough' }

// Not for the site: the source and the answers of a review (the answers are private until the
// close), and the work files of a video.
const NOT_PUBLIC =
  /[\\/](?:review\.json|responses|responses\.json|video[\\/](?:cache|work|samples))$/
const copy = (from, to) =>
  cpSync(from, to, { recursive: true, filter: path => !NOT_PUBLIC.test(path) })

// Source folder of an interview.json, to the name of its skill.
const INTERVIEWS = {
  'one-pager': 'feature-one-pager',
  prd: 'prd',
  adr: 'adr',
  walkthrough: 'walkthrough',
  'code-quality': 'code-quality',
  'design-review': 'design-review',
  'polish-once': 'polish-once',
  'polish-loop': 'polish-loop',
  pr: 'pr',
  'remediate-comments': 'remediate-comments',
  'review-guide': 'review-guide',
  'review-guide-starter': 'review-guide-starter',
}

// The knowledge base of the examples (`tree build`). The copy removes the target folder, so the
// script writes these inputs again each time. No claude.ai link: those are private.
const EXAMPLE_CONFIG = {
  // The livery of switchyard, as in the pages of the run. The logo is a copy of
  // site/_src/examples-logo.svg.
  livery: {
    name: 'Switchyard',
    logo: '.skillsaw/logo.svg',
    accent: '#4f46e5',
    accentDark: '#818cf8',
  },
  // The address of the app in the run. The walkthrough page shows it in its steps.
  walkthrough: { baseUrl: 'http://localhost:4327/switchyard/guide/' },
  docs: {
    ...Object.fromEntries(
      Object.entries({ ...KINDS, triage: 'triage' }).map(([source, folder]) => [
        { 'code-quality': 'quality' }[source] ?? source,
        `skillsaw/${folder}`,
      ]),
    ),
    tree: 'skillsaw',
  },
}
const EXAMPLE_TREE = {
  title: 'Knowledge base of the examples',
  owner: 'switchyard',
  groups: [
    {
      id: 'coverage',
      title: 'Coverage command',
      summary: 'The plan, the review, the requirements and the first decision.',
    },
    { id: 'fetch', title: 'Fetch, with retries', summary: 'The proof that the example app works.' },
    {
      id: 'quality',
      title: 'Branch feat/design-skill',
      summary: 'Three quality reports: before and after two polish rounds.',
    },
  ],
  place: {
    'one-pager/2026-12-02-coverage-command': { group: 'coverage' },
    'walkthrough/2026-12-02-fetch-with-retries': { group: 'fetch' },
    'quality/2026-12-02-feat-design-skill': { group: 'quality', order: 1 },
    'quality/2026-12-02-feat-design-skill-02': { group: 'quality', order: 2 },
    'quality/2026-12-02-feat-design-skill-03': { group: 'quality', order: 3 },
  },
  // The page above the knowledge base, as in the knowledge base of this repo (docs/tree.json).
  up: { title: 'Ember Workbench', url: 'https://ember-workbench.dev/knowledge-base/' },
}

// The files of a page when the source has them in the kind folder, with other files of the run.
const PAGE_FILES = ['index.html', 'steps.json', 'shots', 'ui', 'video']

// The home folder of the person who ran the examples is not for a public page.
const home = text => text.replace(/\/(?:Users|home)\/[^/\s"']+\//g, '~/')

// A live review is a private claude.ai page for the colleagues of its owner. Its link is not
// for a public page: strangers would ask for access.
const LIVE = /https:\/\/claude\.ai\/(?:code\/)?artifact\/[\w-]+/g
const unlink = text =>
  text
    .replace(
      /Published on claude\.ai: https:\/\/claude\.ai\/(?:code\/)?artifact\/[\w-]+\.?/g,
      'Published on claude.ai. The link is private to the reviewers.',
    )
    .replace(LIVE, 'a private claude.ai link')
const scrub = text => unlink(home(text))

// Removes the private links from each page of a copied folder.
function unlinkPages(dir) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) unlinkPages(path)
    else if (entry.name.endsWith('.html')) writeFileSync(path, unlink(readFileSync(path, 'utf8')))
  }
}

function copyKind(from, to, pages = from) {
  mkdirSync(to, { recursive: true })
  const index = readFileSync(join(from, 'index-of-kind.html'), 'utf8')
  writeFileSync(join(to, 'index.html'), unlink(index))
  if (existsSync(join(from, '_assets')))
    cpSync(join(from, '_assets'), join(to, '_assets'), { recursive: true })
  for (const [, id] of index.matchAll(/"href":"([^"/]+)\/index\.html"/g)) {
    if (existsSync(join(from, id))) copy(join(from, id), join(to, id))
    else
      for (const name of PAGE_FILES.filter(n => existsSync(join(pages, n))))
        copy(join(pages, name), join(to, id, name))
  }
  unlinkPages(to)
}

// The pull request of the example polish rounds. The run had no pull request on GitHub, so the
// ladder has no number. Its parent is the report before the rounds, in the group of the branch.
const EXAMPLE_LADDER = {
  branch: 'feat/design-skill',
  parent: 'quality/2026-12-02-feat-design-skill',
  date: '2026-12-02',
  author: 'Joe Gaudet (agent)',
}

/**
 * Writes the polish ladder of the example branch into tree.json of `dest`, from the round records
 * in `pr/`, as `polish ladder add` writes it. The command needs a claude.ai report, and the reports
 * of the site are on GitHub Pages, so the script uses the logic of the CLI. Needs `pnpm build`.
 */
export async function writeLadder(dest) {
  const pr = join(dest, 'pr')
  const files = (existsSync(pr) ? readdirSync(pr) : [])
    .filter(n => /^round-\d+\.record\.json$/.test(n))
    .sort((a, b) => parseInt(a.slice(6)) - parseInt(b.slice(6)))
  if (!files.length) return
  const { ladderKey, orderLadder, rungOf } = await import(
    pathToFileURL(join(CLI, 'dist/index.js')).href
  )
  const title = /^# (.+)$/m.exec(readFileSync(join(dest, 'pr/pull-request.md'), 'utf8'))[1]
  const at = { date: EXAMPLE_LADDER.date, author: EXAMPLE_LADDER.author }
  const rungs = files.map(f => rungOf(JSON.parse(readFileSync(join(dest, 'pr', f), 'utf8')), at))
  const ladder = orderLadder({
    title,
    branch: EXAMPLE_LADDER.branch,
    state: 'open',
    parent: EXAMPLE_LADDER.parent,
    parentFrom: 'flag',
    rungs,
  })
  const path = join(dest, 'skillsaw/tree.json')
  const tree = JSON.parse(readFileSync(path, 'utf8'))
  tree.artifacts = { [ladderKey(EXAMPLE_LADDER.branch)]: ladder }
  writeFileSync(path, `${JSON.stringify(tree, null, 2)}\n`)
}

/** Writes the config and the tree.json of the knowledge base of the examples into `dest`. */
export function writeTreeInputs(dest) {
  mkdirSync(join(dest, '.skillsaw'), { recursive: true })
  writeFileSync(join(dest, '.skillsaw/config.json'), `${JSON.stringify(EXAMPLE_CONFIG, null, 2)}\n`)
  cpSync(join(ROOT, 'site/_src/examples-logo.svg'), join(dest, EXAMPLE_CONFIG.livery.logo))
  mkdirSync(join(dest, 'skillsaw'), { recursive: true })
  writeFileSync(join(dest, 'skillsaw/tree.json'), `${JSON.stringify(EXAMPLE_TREE, null, 2)}\n`)
}

// The files of one starter example: the change, and the findings of its area review.
const STARTER_FILES = ['change.diff', 'findings.json']

// The examples of the review-guide page: each review of a polish round, and each starter
// example. The copy leaves out each other file of a run, and it has no home folder name and
// no private link, as each interview.
function copyGuideExamples(src, dest) {
  const put = path => {
    mkdirSync(dirname(join(dest, path)), { recursive: true })
    writeFileSync(join(dest, path), scrub(readFileSync(join(src, path), 'utf8')))
  }
  const list = dir => (existsSync(dir) ? readdirSync(dir).sort() : [])
  for (const name of list(src).filter(n => n.endsWith('.review.json'))) put(name)
  for (const starter of list(join(src, 'starters')))
    for (const file of STARTER_FILES)
      if (existsSync(join(src, 'starters', starter, file))) put(join('starters', starter, file))
}

export function copyExamples(src, dest) {
  // The copy removes the target first. Refuse a folder that is not the examples folder.
  if (basename(dest) !== 'examples')
    throw new Error(`the target folder must have the name "examples": ${dest}`)
  rmSync(dest, { recursive: true, force: true })

  for (const [from, kind] of Object.entries(KINDS)) {
    if (!existsSync(join(src, from, 'index-of-kind.html'))) continue
    const newer = NEWER_PAGE[from] && join(src, NEWER_PAGE[from])
    const pages = newer && existsSync(join(newer, 'index.html')) ? newer : join(src, from)
    copyKind(join(src, from), join(dest, 'skillsaw', kind), pages)
  }

  for (const [folder, skill] of Object.entries(INTERVIEWS)) {
    const file = join(src, folder, 'interview.json')
    if (!existsSync(file)) continue
    mkdirSync(join(dest, 'interviews'), { recursive: true })
    writeFileSync(join(dest, 'interviews', `${skill}.json`), scrub(readFileSync(file, 'utf8')))
  }

  copyGuideExamples(join(src, 'review-guide'), join(dest, 'review-guide'))

  writeTreeInputs(dest)

  const history = join(src, 'code-quality/quality-history.json')
  if (existsSync(history)) cpSync(history, join(dest, 'quality-history.json'))

  const remediate = join(src, 'remediate-comments')
  for (const name of existsSync(remediate) ? readdirSync(remediate).sort() : []) {
    if (name === 'interview.json' || !/\.(?:json|md)$/.test(name)) continue
    mkdirSync(join(dest, 'remediate-comments'), { recursive: true })
    writeFileSync(
      join(dest, 'remediate-comments', name),
      scrub(readFileSync(join(remediate, name), 'utf8')),
    )
  }

  const pr = join(src, 'pr')
  for (const name of existsSync(pr) ? readdirSync(pr).filter(n => n.endsWith('.md')) : []) {
    mkdirSync(join(dest, 'pr'), { recursive: true })
    writeFileSync(join(dest, 'pr', name), scrub(readFileSync(join(pr, name), 'utf8')))
  }
}

// The kinds that the CLI builds from the page itself: the folder in the copy, and the command.
const BUILT = {
  'one-pagers': 'one-pager',
  prd: 'prd',
  adr: 'adr',
  walkthroughs: 'walkthrough',
}

// The kinds that the CLI writes from a source that the copy does not have: a quality report from
// a measurement of the code, and a design review from review.json, which is private. The script
// fills only the runtime blocks of these pages, with the assets that src/quality/report.ts and
// src/design-review/build.ts give `buildText`. Keep these lists the same as those files.
const RUNTIME_ONLY = {
  quality: { area: 'quality', css: ['report.css'], js: ['report.js'] },
  'design-reviews': { area: 'design-review', css: ['review.css'], js: ['core.js', 'review.js'] },
}

// The folders of the pages of one kind in the copy.
const pageDirs = dir =>
  existsSync(dir)
    ? readdirSync(dir, { withFileTypes: true })
        .filter(e => e.isDirectory() && existsSync(join(dir, e.name, 'index.html')))
        .map(e => join(dir, e.name))
        .sort()
    : []

/** Runs the CLI of this repo in `dest`. The CLI takes `dest` as the repo, not skillsaw itself. */
function cli(dest, ...args) {
  const run = spawnSync(process.execPath, [join(CLI, 'dist/cli.js'), ...args], {
    cwd: dest,
    // The ceiling stops git at dest.
    env: { ...process.env, GIT_CEILING_DIRECTORIES: dirname(dest) },
    encoding: 'utf8',
  })
  if (run.status !== 0)
    throw new Error(`skillsaw ${args.join(' ')} failed:\n${run.stdout}${run.stderr}`)
}

/**
 * Builds each page of the copy in `dest` with the current CLI, then writes the kind indexes, the
 * knowledge base and the breadcrumbs. The text of each page stays. Needs `pnpm build` first.
 */
export async function rebuildExamples(dest) {
  const kinds = join(dest, 'skillsaw')
  for (const [folder, kind] of Object.entries(BUILT))
    for (const dir of pageDirs(join(kinds, folder)))
      cli(dest, kind, 'build', join(dir, 'index.html'))

  const { assetDir, buildText } = await import(pathToFileURL(join(CLI, 'dist/index.js')).href)
  for (const [folder, { area, css, js }] of Object.entries(RUNTIME_ONLY)) {
    const assets = names => names.map(n => readFileSync(assetDir(area, n), 'utf8'))
    for (const dir of pageDirs(join(kinds, folder))) {
      const page = join(dir, 'index.html')
      const text = readFileSync(page, 'utf8')
      writeFileSync(page, buildText(text, { root: dest, css: assets(css), js: assets(js) }))
    }
  }

  await writeLadder(dest)
  cli(dest, 'index', 'all')
  cli(dest, 'tree', 'build')
  // The knowledge base as one bundle, as `publish tree` writes it for claude.ai. The site has its
  // scripts and styles as files: the CDN has only the released versions of the CLI.
  cli(dest, 'publish', 'tree', '--assets', 'files', '--out', 'bundle')
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  const rebuild = args.includes('--rebuild')
  const [first, second] = args.filter(a => a !== '--rebuild')
  const src = rebuild ? undefined : (first ?? process.env.SKILLSAW_EXAMPLES)
  const dest = resolve((rebuild ? first : second) ?? join(ROOT, 'site/examples'))
  if (src) {
    copyExamples(resolve(src), dest)
    console.log(`site-examples: copied ${src} to ${dest}`)
  } else if (rebuild) {
    if (basename(dest) !== 'examples')
      throw new Error(`the target folder must have the name "examples": ${dest}`)
    writeTreeInputs(dest)
  } else {
    // The runs are not in this repo. With no source, the committed copy stays.
    console.log('site-examples: no source folder given, site/examples stays as it is')
    console.log('site-examples: use --rebuild to build the committed copy with the current CLI')
  }
  if (src || rebuild) {
    await rebuildExamples(dest)
    console.log(`site-examples: built the pages of ${dest} with the current CLI`)
  }
}
