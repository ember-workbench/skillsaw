// The link check of site/: each relative `href` and `src` of each page must have a target.
// GitHub Pages publishes site/ under /skillsaw/, and the pages must also open from file://,
// so a link must be relative and must name its file (`guide/index.html`, not `guide/`).
import assert from 'node:assert/strict'
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { describe, it } from 'node:test'
import { fileURLToPath } from 'node:url'

const site = resolve(dirname(fileURLToPath(import.meta.url)), '../site')

// The page sources in _src/pages have links that are relative to the built page. site/docs/ is
// the knowledge base bundle of a local preview (pages.yml writes it): the CLI tests check the
// bundle, and a link to a mock-up has the state of the mock-up in its hash, not an id.
const pages = readdirSync(site, { recursive: true })
  .filter(f => f.endsWith('.html') && !f.startsWith('_src/pages') && !f.startsWith('docs/'))
  .sort()

// The attributes of real tags. A script that builds markup has `'`, `+` or `$` in the value.
const refs = html =>
  [...html.matchAll(/<[a-z][^<>]*?\s(?:href|src)="([^"]*)"/g)]
    .map(m => m[1])
    .filter(ref => !/['+${}]/.test(ref))

const ids = new Map()
const idsOf = file => {
  if (!ids.has(file))
    ids.set(
      file,
      new Set([...readFileSync(file, 'utf8').matchAll(/\sid="([^"]+)"/g)].map(m => m[1])),
    )
  return ids.get(file)
}

describe('site links', () => {
  it('finds the pages of the site', () => {
    assert.ok(pages.includes('index.html') && pages.includes('guide/index.html'))
    assert.ok(pages.some(p => p.startsWith('examples/')))
  })

  for (const page of pages)
    it(`${page}: each relative link has a target`, () => {
      const problems = []
      for (const ref of refs(readFileSync(join(site, page), 'utf8'))) {
        if (/^(https?:|data:|mailto:|javascript:|blob:)/.test(ref)) continue
        if (ref.startsWith('/')) {
          problems.push(`${ref}: a link from the root does not work under /skillsaw/`)
          continue
        }
        const [path, hash] = ref.split('#')
        const target = path ? resolve(site, dirname(page), path.split('?')[0]) : join(site, page)
        if (!target.startsWith(site)) problems.push(`${ref}: the target is not in site/`)
        else if (!existsSync(target)) problems.push(`${ref}: no such file`)
        else if (statSync(target).isDirectory())
          problems.push(`${ref}: name the file, a folder link does not work from file://`)
        // An example page makes some ids at run time. Check the anchors of the site pages only.
        else if (hash && !page.startsWith('examples/') && target.endsWith('.html')) {
          if (!target.includes('/examples/') && !idsOf(target).has(hash))
            problems.push(`${ref}: no element with that id`)
        }
      }
      assert.deepEqual(problems, [])
    })
})
