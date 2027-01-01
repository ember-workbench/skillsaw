// The one match of a file against the review guides: the chain, the globs of `paths`, the
// nested REVIEW.md. skills/review-guide/reference/guide-format.md is the definition.
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { globMatch, guidesFor, listGuides, sections } from '../../src/review-guide/match'

function tree(files: Record<string, string>, prefix = 'guides-'): string {
  const root = mkdtempSync(join(tmpdir(), prefix))
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, rel)), { recursive: true })
    writeFileSync(join(root, rel), text)
  }
  return root
}

const guide = (name: string, paths: string[], text = '# Review guide\n') =>
  `---\nname: ${name}\npaths:${paths.length ? '\n' + paths.map(p => `  - '${p}'`).join('\n') : ' []'}\n---\n\n${text}`

describe('globMatch', () => {
  const FILES = [
    'a.ts',
    'app/a.ts',
    'app/components/b.ts',
    'app/components/deep/c.gts',
    'app/x/components/d.ts',
    'lib/app/e.ts',
    'docs/read me.md',
    'src/[id].ts',
    'srcx/f.ts',
  ]
  const GLOBS = [
    '**/*.ts',
    '*.ts',
    'app/**',
    'app/*.ts',
    'app/**/*.ts',
    'app/**/components/*.ts',
    '**/components/**',
    'app',
    'app/',
    'app/components',
    'ap*',
    'src',
    '**',
    'a**.ts',
    'app/?.ts',
    'app/[ab].ts',
    'app/[!a].ts',
    'src/\\[id\\].ts',
    '*.{ts,gts}',
    'docs/*.md',
    'lib/**/e.ts',
  ]

  it.each(GLOBS)('matches %s as a `:(glob)` pathspec of git', glob => {
    const root = tree(Object.fromEntries(FILES.map(f => [f, 'x\n'])), 'glob-')
    const git = (...args: string[]) =>
      execFileSync('git', ['-C', root, '-c', 'core.quotePath=false', ...args], { encoding: 'utf8' })
    git('init', '-q')
    git('add', '-A')
    const want = git('ls-files', '--', `:(glob)${glob}`).split('\n').filter(Boolean).sort()
    expect(FILES.filter(f => globMatch(glob, f)).sort()).toEqual(want)
  })
})

describe('listGuides', () => {
  it('reads the four folders of the chain, and the nearest folder wins by name', () => {
    const root = tree({
      '.claude/review-guides/components.md': guide('components', ['app/**']),
      '.agents/review-guides/components.md': guide('components', ['other/**']),
      '.agents/review-guides/jobs.md': guide('jobs', ['jobs/**']),
    })
    const home = tree({
      '.claude/review-guides/jobs.md': guide('jobs', ['never/**']),
      '.claude/review-guides/mine.md': guide('mine', ['**/*.py']),
    })
    const plugin = tree({
      'review-guides/mine.md': guide('mine', ['never/**']),
      'review-guides/shipped.md': guide('shipped', ['**']),
    })
    expect(listGuides(root, { home, plugin }).map(g => [g.name, g.level, g.path, g.paths])).toEqual(
      [
        ['components', 'repo', '.claude/review-guides/components.md', ['app/**']],
        ['jobs', 'repo', '.agents/review-guides/jobs.md', ['jobs/**']],
        ['mine', 'user', '~/.claude/review-guides/mine.md', ['**/*.py']],
        ['shipped', 'plugin', join(plugin, 'review-guides/shipped.md'), ['**']],
      ],
    )
  })

  it('reads the forms of `paths`, and ignores a file that is not a guide', () => {
    const root = tree({
      '.claude/review-guides/a.md': '---\nname: a\npaths:\n  - "x/**"\n  - y/*.ts\n---\n',
      '.claude/review-guides/b.md': "---\npaths: ['x/**', y.ts]\nname: 'b'\n---\n",
      '.claude/review-guides/c.md': '---\r\nname: c\r\npaths:\r\n  - z/**\r\n---\r\n',
      '.claude/review-guides/file-name.md': '---\npaths:\n  - q/**\n---\n',
      '.claude/review-guides/plain.md': '# No frontmatter\n',
      '.claude/review-guides/notes.txt': guide('notes', ['**']),
    })
    expect(listGuides(root).map(g => [g.name, g.paths])).toEqual([
      ['a', ['x/**', 'y/*.ts']],
      ['b', ['x/**', 'y.ts']],
      ['c', ['z/**']],
      ['file-name', ['q/**']],
    ])
  })

  it('gives no guide for a repo with no folder of the chain', () => {
    expect(listGuides(tree({ 'a.ts': '' }))).toEqual([])
    expect(listGuides(tree({ 'a.ts': '' }), { home: '/nope', plugin: '/nope' })).toEqual([])
  })
})

describe('guidesFor', () => {
  it('gives each guide that matches a file, with its matched files', () => {
    const root = tree({
      '.claude/review-guides/components.md': guide('components', ['**/*.gts', 'app/components/**']),
      '.claude/review-guides/jobs.md': guide('jobs', ['jobs/**']),
      '.claude/review-guides/unused.md': guide('unused', ['nothing/**']),
    })
    const found = guidesFor(root, ['app/components/a.ts', 'jobs/b.ts', 'x/c.gts', 'README.md'])
    expect(found.map(m => [m.guide.name, m.files])).toEqual([
      ['components', ['app/components/a.ts', 'x/c.gts']],
      ['jobs', ['jobs/b.ts']],
    ])
  })

  it('lets `paths: []` of a near folder switch a guide of a far folder off', () => {
    const root = tree({ '.claude/review-guides/mine.md': guide('mine', []) })
    const home = tree({ '.claude/review-guides/mine.md': guide('mine', ['**']) })
    expect(guidesFor(root, ['a.ts'], { home })).toEqual([])
    expect(guidesFor(tree({}), ['a.ts'], { home }).map(m => m.guide.level)).toEqual(['user'])
  })

  it('matches a guide with `needs` only when the nearest package.json names the package', () => {
    const needs = guide('ember', ['**/*.ts']).replace('paths:', 'needs: ember-source\npaths:')
    const root = tree({
      '.claude/review-guides/ember.md': needs,
      'package.json': '{"devDependencies":{"prettier":"3"}}',
      'web/package.json': '{"devDependencies":{"ember-source":"6"}}',
      'api/package.json': '{"dependencies":{"ember-source-map":"1"}}',
    })
    const files = ['a.ts', 'web/app/b.ts', 'api/app/c.ts']
    expect(guidesFor(root, files).map(m => m.files)).toEqual([['web/app/b.ts']])
    writeFileSync(join(root, 'package.json'), '{"peerDependencies":{"ember-source":"6"}}')
    expect(guidesFor(root, files).map(m => m.files)).toEqual([['a.ts', 'web/app/b.ts']])
    writeFileSync(join(root, 'package.json'), 'not JSON')
    expect(guidesFor(root, files).map(m => m.files)).toEqual([['web/app/b.ts']])
  })

  it('adds each nested REVIEW.md above a file by depth, and not the REVIEW.md of the root', () => {
    const root = tree({
      'REVIEW.md': '# Root\n',
      'packages/cli/REVIEW.md': '# CLI\n',
      'packages/cli/src/Review.md': '# Source\n',
      'packages/my app/REVIEW.md': '# App\n',
      'other/REVIEW.md': '# Other\n',
    })
    const found = guidesFor(root, ['packages/cli/src/a.ts', 'packages/my app/b.ts', 'top.ts'])
    expect(found.map(m => [m.guide.name, m.guide.level, m.guide.path, m.files])).toEqual([
      ['packages/cli', 'repo', 'packages/cli/REVIEW.md', ['packages/cli/src/a.ts']],
      ['packages/my-app', 'repo', 'packages/my app/REVIEW.md', ['packages/my app/b.ts']],
      ['packages/cli/src', 'repo', 'packages/cli/src/Review.md', ['packages/cli/src/a.ts']],
    ])
  })

  it('lets a guide of the chain win over a nested REVIEW.md with its name', () => {
    const root = tree({
      'packages/cli/REVIEW.md': '# CLI\n',
      'packages/web/REVIEW.md': '# Web\n',
      '.claude/review-guides/packages-cli.md': guide('packages/cli', []),
      '.claude/review-guides/packages-web.md': guide('packages/web', ['packages/web/src/**']),
    })
    const found = guidesFor(root, [
      'packages/cli/a.ts',
      'packages/web/b.ts',
      'packages/web/src/c.ts',
    ])
    expect(found.map(m => [m.guide.path, m.files])).toEqual([
      ['.claude/review-guides/packages-web.md', ['packages/web/src/c.ts']],
    ])
  })
})

describe('sections', () => {
  it('gives each `##` heading of the text, and not a heading in a code block', () => {
    const text = [
      '---',
      'name: a',
      'paths: []',
      '---',
      '# Review guide: A',
      '## Arguments (Important)',
      'Text.',
      '```markdown',
      '## Not a section',
      '```',
      '### A part',
      '## Tests  ',
      '## Ethos (Nit)',
    ].join('\n')
    expect(sections(text)).toEqual(['Arguments (Important)', 'Tests', 'Ethos (Nit)'])
  })
})
