#!/bin/bash
here=$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)
. "$here/../lib/workspace.sh"
start_repo
mkdir -p src test
cat >src/pages.js <<'FILE'
const PAGE_SIZE = 50

/** The pages of a notebook, one request for each 50 pages. */
export async function allPages(fetchPages) {
  const pages = []
  for (let offset = 0; offset < 200; offset += PAGE_SIZE) {
    const part = await fetchPages(offset, PAGE_SIZE)
    pages.push(...part)
    if (part.length < PAGE_SIZE) break
  }
  return pages
}
FILE
cat >src/export.js <<'FILE'
import { allPages } from './pages.js'

/** The text of an export: one line for each page, then the number of pages. */
export async function exportText(notebook, fetchPages) {
  const pages = await allPages(fetchPages)
  return [...pages.map(p => p.title), `${pages.length} pages`].join('\n')
}
FILE
cat >test/export.test.js <<'FILE'
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exportText } from '../src/export.js'

const notebook = count => (offset, size) =>
  Promise.resolve(
    Array.from({ length: Math.max(0, Math.min(size, count - offset)) }, (_, i) => ({
      title: `Page ${offset + i + 1}`,
    })),
  )

test('a small notebook has each page in its export', async () => {
  assert.equal(await exportText('n', notebook(2)), 'Page 1\nPage 2\n2 pages')
})
FILE
commit 'Add the export of a notebook'
git tag start
add_probe "$here"
