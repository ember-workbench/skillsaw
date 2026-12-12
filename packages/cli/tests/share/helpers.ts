import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer, type Server } from 'node:http'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { join, normalize } from 'node:path'
import { pathToFileURL } from 'node:url'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { buildReview } from '../../src/design-review/build'
import { measure } from '../../src/quality/measure'
import { writeReport } from '../../src/quality/report'
import { makeRepo as reviewRepo, sample, writeSample } from '../design-review/helpers'
import { example, onePager, walkthrough } from '../markdown/helpers'
import { makeRepo, notePage } from '../note/helpers'
import { fakeRun, pyRepo } from '../quality/helpers'

export const io = (root: string): IO => ({ cwd: root, out: () => {}, err: () => {} })

/** A local HTTP server of a folder. Resolves with the server and its address. */
export async function serve(root: string): Promise<{ server: Server; base: string }> {
  const server = createServer((req, res) => {
    const path = normalize(join(root, decodeURIComponent((req.url ?? '/').split(/[?#]/)[0]!)))
    if (!path.startsWith(root) || !existsSync(path) || statSync(path).isDirectory()) {
      res.statusCode = 404
      return res.end()
    }
    res.setHeader('content-type', path.endsWith('.html') ? 'text/html' : 'application/octet-stream')
    res.end(readFileSync(path))
  })
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  return { server, base: `http://127.0.0.1:${(server.address() as AddressInfo).port}` }
}

/** A minimal Playwright browser, as `resolvePlaywright` finds it. */
export async function launch<B>(found: string): Promise<B> {
  const mod = (await import(pathToFileURL(found).href)) as {
    chromium?: { launch(): Promise<B> }
    default?: { chromium: { launch(): Promise<B> } }
  }
  return (mod.chromium ?? mod.default!.chromium).launch()
}

async function triage(): Promise<string> {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-share-triage-'))
  const run = (...argv: string[]) => main(argv, io(root))
  await run(
    'triage',
    'new',
    'acme',
    '--title',
    'ACME triage',
    '--owner',
    'Sam',
    '--date',
    '2026-12-01',
  )
  writeFileSync(
    join(root, 'items.json'),
    JSON.stringify([
      {
        id: 'ACME-1',
        type: 'project',
        title: 'Billing export',
        url: 'https://tracker.example.com/ACME/project/1',
        signals: {
          updated: '2026-11-20',
          description: 'ok',
          owner: 'Sam',
          openIssues: 2,
          doneIssues: 1,
        },
      },
    ]),
  )
  await run('triage', 'add', 'docs/triage/2026-12-01-acme', '--file', 'items.json')
  await run('triage', 'build', 'docs/triage/2026-12-01-acme')
  return join(root, 'docs/triage/2026-12-01-acme/index.html')
}

/**
 * One built page of each of the ten page types: the eight kinds, a kind index and the knowledge
 * base. name → [file, where the Share button goes: the header of the page, or the top bar].
 */
export async function pageTypes(): Promise<Record<string, [string, 'header' | 'bar']>> {
  const pages: Record<string, [string, 'header' | 'bar']> = {}
  const prd = example('prd', 'docs/prd/2026-12-01-example/index.html')
  await main(['index', 'all'], io(prd.root))
  await main(['tree', 'build'], io(prd.root))
  pages['a PRD'] = [prd.path, 'header']
  pages['an ADR'] = [example('adr', 'docs/adr/0001-example/index.html').path, 'header']
  pages['a one-pager'] = [onePager(), 'header']
  pages['a walkthrough'] = [walkthrough(), 'header']
  const rroot = reviewRepo()
  const dir = writeSample(rroot, sample({ context: 'Readers pick up held books.' }))
  buildReview(rroot, dir)
  pages['a design review'] = [`${dir}/index.html`, 'header']
  const qroot = pyRepo()
  const m = measure(qroot, { base: 'main', run: fakeRun(qroot) })
  pages['a quality report'] = [writeReport(qroot, m, undefined, { owner: 'Dev' }).path, 'header']
  pages['a triage run'] = [await triage(), 'header']
  pages['a note'] = [notePage(makeRepo()), 'header']
  pages['a kind index'] = [join(prd.root, 'docs/prd/index.html'), 'bar']
  pages['the knowledge base'] = [join(prd.root, 'docs/index.html'), 'bar']
  return pages
}
