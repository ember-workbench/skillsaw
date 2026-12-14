import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { linearFolder, linearMarkdown, type Shoot } from '../../src/publish/linear'
import { linearRecord, publishRecord, readRepo, readTree } from '../../src/tree/tree'
import { onePager } from '../markdown/helpers'

const KEY = 'one-pager/2026-03-01-hold-queue'
const PAGE = 'docs/one-pagers/2026-03-01-hold-queue'
const DOC = 'https://linear.app/shelfmark/document/hold-queue-one-pager-3f2a9c1b7d4e'
const PROJECT = 'https://linear.app/shelfmark/project/hold-queue-8d1c2e0f4a5b'

const none = { link: () => undefined, file: () => undefined, media: () => undefined }

describe('linearMarkdown', () => {
  const md = [
    '# 📚 Hold queue',
    '',
    'Feature one-pager',
    '',
    'A reader can place a hold. See the [UI examples](#examples) and the [PRD](../../prd/2026-03-02-holds/index.html).',
    '',
    '## UI examples',
    '',
    '[Open full page](ui/place-hold.html)',
    '',
    '[Embedded page: Place a hold](ui/place-hold.html)',
    '',
    '![The shelf](shots/shelf.png)',
    '',
    '```mermaid',
    'flowchart LR',
    '  a[see [x](y)] --> b',
    '```',
    '',
    'An [outside link](https://example.org/docs).',
    '',
    '## Interview record',
    '',
    '| Question | Answer | Source |',
    '| --- | --- | --- |',
    '| Who? | Readers | User |',
    '',
    '## Changes',
    '',
    '| Date | Author | Change |',
    '| --- | --- | --- |',
    '| 2026-03-01 | Sam | First draft |',
    '',
  ].join('\n')

  it('takes the title from the first heading and removes the heading', () => {
    const out = linearMarkdown(md, none)
    expect(out.title).toBe('📚 Hold queue')
    expect(out.content).not.toContain('# 📚 Hold queue')
  })

  it('starts with a callout that links the live page', () => {
    const out = linearMarkdown(md, { ...none, live: 'https://claude.ai/public/artifacts/abc' })
    const lines = out.content.split('\n')
    expect(lines[0]).toBe('> [!NOTE]')
    expect(lines[1]).toContain('[the live page](https://claude.ai/public/artifacts/abc)')
    expect(lines[1]).toContain('skillsaw')
  })

  it('tells the reader where the source is when there is no live page', () => {
    const out = linearMarkdown(md, none, PAGE)
    expect(out.content.split('\n')[1]).toContain(`\`${PAGE}/index.html\``)
    expect(out.content).not.toContain('[the live page]')
  })

  it('puts the picture of each mock-up and each local image in the document', () => {
    const seen: string[] = []
    const out = linearMarkdown(md, {
      ...none,
      media: (href, alt) => {
        seen.push(`${href}|${alt}`)
        return `![${alt}](skillsaw-upload:images/${href.split('/').pop()!.replace('.html', '.png')})`
      },
    })
    expect(seen).toEqual(['ui/place-hold.html|Place a hold', 'shots/shelf.png|The shelf'])
    expect(out.content).toContain('![Place a hold](skillsaw-upload:images/place-hold.png)')
    expect(out.content).toContain('![The shelf](skillsaw-upload:images/shelf.png)')
    expect(out.content).not.toContain('Embedded page')
  })

  it('names a mock-up that has no picture and sends the reader to the live page', () => {
    const out = linearMarkdown(md, { ...none, live: 'https://claude.ai/x' })
    expect(out.content).toContain('*Mock-up: Place a hold. Open the live page to use it.*')
  })

  it('links a mock-up file only when it has a URL, and removes the line when it has none', () => {
    expect(linearMarkdown(md, none).content).not.toContain('Open full page')
    const out = linearMarkdown(md, {
      ...none,
      file: href => `https://pages.example.org/one-pagers/x/${href}`,
    })
    expect(out.content).toContain(
      '[Open full page](https://pages.example.org/one-pagers/x/ui/place-hold.html)',
    )
  })

  it('gives each link to a page its URL, and keeps only the text of a link with no URL', () => {
    const plain = linearMarkdown(md, none).content
    expect(plain).toContain('See the UI examples and the PRD.')
    const linked = linearMarkdown(md, {
      ...none,
      link: href =>
        href.includes('prd/') ? 'https://linear.app/s/document/holds-prd-1' : undefined,
    }).content
    expect(linked).toContain('the [PRD](https://linear.app/s/document/holds-prd-1)')
    expect(linked).toContain('[outside link](https://example.org/docs)')
  })

  it('does not change the text of a code block', () => {
    const out = linearMarkdown(md, none).content
    expect(out).toContain('```mermaid\nflowchart LR\n  a[see [x](y)] --> b\n```')
  })

  it('folds the interview record and the changelog into collapsible sections', () => {
    const out = linearMarkdown(md, none).content
    expect(out).toContain('>>> ## Interview record\n\n| Question | Answer | Source |')
    expect(out).toContain('| Who? | Readers | User |\n\n>>>\n\n>>> ## Changes')
    expect(out.trimEnd().endsWith('| 2026-03-01 | Sam | First draft |\n\n>>>')).toBe(true)
  })
})

/** A fake Playwright: writes a small file for each screenshot. */
const fakeShoot =
  (calls: string[]): Shoot =>
  async shots => {
    for (const s of shots) {
      calls.push(s.from)
      mkdirSync(dirname(s.to), { recursive: true })
      writeFileSync(s.to, 'PNG')
    }
  }

function withTracker(page: string, url: string): void {
  const html = readFileSync(page, 'utf8').replace(
    /(<dl[^>]*>)/,
    `$1\n  <div><dt>Project</dt><dd data-meta="tracker" data-tracker="project"><a href="${url}">${url}</a></dd></div>`,
  )
  writeFileSync(page, html)
}

describe('linearFolder', () => {
  it('writes the document, a picture of each mock-up and the list of the uploads', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    withTracker(page, PROJECT)
    const calls: string[] = []
    const out = await linearFolder(root, PAGE, { shoot: fakeShoot(calls) })

    expect(out.key).toBe(KEY)
    expect(out.dir).toBe(join(root, '.skillsaw/publish', KEY, 'linear'))
    expect(out.title).toBe('📚 hold queue: reserve a book that is on loan')
    expect(out.project).toBe(PROJECT)
    expect(out.existing).toBeNull()
    expect(calls.map(c => c.slice(c.indexOf('/ui/')))).toEqual([
      '/ui/place-hold.html',
      '/ui/hold-shelf.html',
    ])
    expect(out.uploads.map(u => [u.placeholder, u.contentType])).toEqual([
      ['skillsaw-upload:images/place-hold.png', 'image/png'],
      ['skillsaw-upload:images/hold-shelf.png', 'image/png'],
    ])
    for (const u of out.uploads) {
      expect(existsSync(u.path)).toBe(true)
      expect(u.size).toBe(3)
    }
    const doc = readFileSync(out.document, 'utf8')
    expect(doc).toContain('![Place a hold](skillsaw-upload:images/place-hold.png)')
    expect(doc).toContain('>>> ## Interview record')
  })

  it('takes the project of the config when the page has none, and the live link under pagesUrl', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    mkdirSync(join(root, '.skillsaw'), { recursive: true })
    writeFileSync(
      join(root, '.skillsaw/config.json'),
      JSON.stringify({
        tracker: { kind: 'linear', docsProject: PROJECT, pagesUrl: 'https://pages.example.org' },
      }),
    )
    const out = await linearFolder(root, KEY, { shoot: fakeShoot([]) })
    expect(out.project).toBe(PROJECT)
    expect(out.live).toBe(`https://pages.example.org/${PAGE}/index.html`)
    const doc = readFileSync(out.document, 'utf8')
    expect(doc).toContain(`[the live page](https://pages.example.org/${PAGE}/index.html)`)
    expect(doc).toContain(`[Open full page](https://pages.example.org/${PAGE}/ui/place-hold.html)`)
  })

  it('prefers the claude.ai link of the page as the live link', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    publishRecord(root, KEY, 'https://claude.ai/public/artifacts/hold')
    const out = await linearFolder(root, KEY, { shoot: fakeShoot([]) })
    expect(out.live).toBe('https://claude.ai/public/artifacts/hold')
  })

  it('names each mock-up and has no uploads with no shots', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    const out = await linearFolder(root, KEY, { shoot: undefined })
    expect(out.uploads).toEqual([])
    expect(readFileSync(out.document, 'utf8')).toContain('*Mock-up: Place a hold.')
  })

  it('reports the recorded document, and whether the page changed after it', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    linearRecord(root, KEY, DOC)
    let out = await linearFolder(root, KEY, { shoot: undefined })
    expect(out.existing).toEqual({
      url: DOC,
      id: 'hold-queue-one-pager-3f2a9c1b7d4e',
      stale: false,
    })
    writeFileSync(page, readFileSync(page, 'utf8') + '\n')
    out = await linearFolder(root, KEY, { shoot: undefined })
    expect(out.existing?.stale).toBe(true)
  })
})

describe('linearRecord', () => {
  it('writes the Linear document of the page into tree.json', () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    expect(linearRecord(root, PAGE, DOC)).toBe(KEY)
    const tree = readTree(root, readRepo(root).dir)
    expect(tree.linear?.[KEY]?.url).toBe(DOC)
    expect(tree.linear?.[KEY]?.hash).toMatch(/^[0-9a-f]{64}$/)
    expect(tree.published[KEY]).toBeUndefined()
  })

  it('refuses a URL that is not a Linear URL', () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    expect(() => linearRecord(root, KEY, 'https://example.org/doc')).toThrow(/linear\.app/)
  })
})

async function run(cwd: string, ...argv: string[]) {
  const lines: string[] = []
  const errors: string[] = []
  const io: IO = { cwd, out: l => lines.push(l), err: l => errors.push(l) }
  const code = await main(argv, io)
  return { code, out: lines.join('\n'), err: errors.join('\n') }
}

describe('the commands', () => {
  it('publish <page> --to linear --no-shots --json prints the folder', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    const r = await run(root, 'publish', PAGE, '--to', 'linear', '--no-shots', '--json')
    expect(r.code).toBe(0)
    const out = JSON.parse(r.out)
    expect(out.key).toBe(KEY)
    expect(out.uploads).toEqual([])
    expect(existsSync(out.document)).toBe(true)
  })

  it('publish refuses a target that it does not know', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    const r = await run(root, 'publish', PAGE, '--to', 'notion')
    expect(r.code).toBe(2)
    expect(r.err).toContain('--to must be claude or linear')
  })

  it('tree publish-record --linear records the document', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    const r = await run(root, 'tree', 'publish-record', KEY, '--linear', DOC)
    expect(r.code).toBe(0)
    expect(r.out).toBe(`${KEY}: Linear document ${DOC}`)
  })

  it('tracker set --docs-project writes the project of the documents', async () => {
    const page = onePager()
    const root = page.slice(0, page.indexOf('/docs/'))
    const r = await run(
      root,
      'tracker',
      'set',
      '--kind',
      'linear',
      '--docs',
      'linear',
      '--docs-project',
      PROJECT,
    )
    expect(r.code).toBe(0)
    const config = JSON.parse(readFileSync(join(root, '.skillsaw/config.json'), 'utf8'))
    expect(config.tracker.docs).toBe('linear')
    expect(config.tracker.docsProject).toBe(PROJECT)
    const bad = await run(root, 'tracker', 'set', '--docs-project', 'https://example.org/p')
    expect(bad.code).toBe(2)
    expect((await run(root, 'tracker', 'set', '--docs', 'notion')).code).toBe(2)
  })
})
