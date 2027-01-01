import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { changedFiles } from '../../src/polish/guides'
import { reviewGuides } from '@skillsaw/analysis'

describe('changedFiles', () => {
  it('gives each path of the diff: changed, deleted, binary, renamed and quoted', () => {
    const diff = [
      'diff --git a/src/a.ts b/src/a.ts',
      '--- a/src/a.ts',
      '+++ b/src/a.ts',
      '@@ -1,2 +1,2 @@',
      '-diff --git a/not/a/file b/not/a/file',
      '+y',
      'diff --git a/old/gone.ts b/old/gone.ts',
      'deleted file mode 100644',
      'diff --git a/img/logo.png b/img/logo.png',
      'Binary files a/img/logo.png and b/img/logo.png differ',
      'diff --git a/lib/x.ts b/pkg/x.ts',
      'rename from lib/x.ts',
      'rename to pkg/x.ts',
      'diff --git a/docs/a b.md b/docs/a b.md',
      'diff --git "a/caf\\303\\251.md" "b/caf\\303\\251.md"',
    ].join('\n')
    expect(changedFiles(diff)).toEqual([
      'café.md',
      'docs/a b.md',
      'img/logo.png',
      'lib/x.ts',
      'old/gone.ts',
      'pkg/x.ts',
      'src/a.ts',
    ])
  })
})

describe('reviewGuides', () => {
  function tree(files: string[]) {
    const root = mkdtempSync(join(tmpdir(), 'guides-'))
    for (const f of files) {
      mkdirSync(join(root, f, '..'), { recursive: true })
      writeFileSync(join(root, f), '# Review\n')
    }
    return root
  }

  it('gives the REVIEW.md of the root and of each folder above a changed file, in any case', () => {
    const root = tree(['REVIEW.md', 'src/api/review.md', 'src/Review.md', 'docs/REVIEW.md', 'x.ts'])
    expect(reviewGuides(root, ['src/api/v1/routes.ts', 'src/util.ts', 'README.md'])).toEqual([
      'REVIEW.md',
      'src/Review.md',
      'src/api/review.md',
    ])
  })

  it('gives nothing when the repo has no review guide, and skips a folder with that name', () => {
    expect(reviewGuides(tree(['src/a.ts']), ['src/a.ts'])).toEqual([])
    const root = tree(['src/REVIEW.md/a.ts'])
    expect(reviewGuides(root, ['src/b.ts', 'gone/file.ts'])).toEqual([])
  })
})
