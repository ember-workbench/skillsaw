import { applyPrdTests } from './tests'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { UsageError } from '../core/command'
import { assetDir } from '../core/paths'
import { buildText, inlineJs } from '../core/runtime'

/** The page types that use the diagram runtime. An ADR page uses the PRD styles and script too. */
export type PageKind = 'prd' | 'adr'

export const STYLE_BLOCK = /<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/
export const SCRIPT_BLOCK = /<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/
export const EMPTY_SCRIPT = '<!-- skillsaw:script --><!-- /skillsaw:script -->'

const HOW =
  'Mermaid is missing. Install the packages of @skillsaw/cli again (`npm install @skillsaw/cli`).'

/** Where the Mermaid package is. Tests replace `dir`. */
export const vendor = {
  dir(): string {
    try {
      return dirname(createRequire(import.meta.url).resolve('mermaid/package.json'))
    } catch {
      throw new UsageError(HOW)
    }
  },
}

/** The folder of the shared vendor files, next to the page folders of one kind. */
export const ASSETS = '_assets'
const MERMAID_JS = 'mermaid.min.js'
const MERMAID_LICENCE = 'mermaid.LICENSE.txt'

/** The installed Mermaid: its version, its browser file and its licence notice. */
interface Mermaid {
  dir: string
  version: string
  file: string
  notice: string
}

let cached: Mermaid | undefined

function mermaid(): Mermaid {
  const dir = vendor.dir()
  if (cached?.dir === dir) return cached
  const file = join(dir, 'dist', MERMAID_JS)
  if (!existsSync(file)) throw new UsageError(HOW)
  const { version } = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')) as {
    version: string
  }
  // The MIT licence asks for the notice in each copy, and a page goes to readers with no LICENSE file.
  cached = { dir, version, file, notice: readFileSync(join(dir, 'LICENSE'), 'utf8') }
  return cached
}

/** The licence file of the asset folder. Its first line tells the version of the asset. */
const licenceText = (m: Mermaid) => `mermaid ${m.version}\n\n${m.notice}`

/** Mermaid for the `vendor` option of `buildText`: one script that loads the shared asset file. */
function linkedMermaid(): string[] {
  return [
    `<!-- mermaid ${mermaid().version}: its licence is in ../${ASSETS}/${MERMAID_LICENCE} -->`,
    `<script src="../${ASSETS}/${MERMAID_JS}"></script>`,
  ]
}

/** Mermaid in the page itself, for one portable file: its licence notice, then the library. */
function inlineMermaid(): string[] {
  const m = mermaid()
  return [
    `<!-- mermaid ${m.version}\n${m.notice}-->`,
    `<script>${inlineJs(readFileSync(m.file, 'utf8'))}</script>`,
  ]
}

/** The asset folder of the page at `path`: `_assets` next to the page folder. */
const assetsOf = (path: string) => join(dirname(dirname(path)), ASSETS)

/** True when the asset folder of the page has the installed Mermaid version. */
function vendorIsCurrent(path: string): boolean {
  const dir = assetsOf(path)
  const licence = join(dir, MERMAID_LICENCE)
  return (
    existsSync(join(dir, MERMAID_JS)) &&
    existsSync(licence) &&
    readFileSync(licence, 'utf8') === licenceText(mermaid())
  )
}

/**
 * Writes Mermaid and its licence text into the asset folder of the page at `path`, when a file
 * is missing or is of a different Mermaid version.
 */
export function syncVendor(path: string): void {
  if (vendorIsCurrent(path)) return
  const dir = assetsOf(path)
  mkdirSync(dir, { recursive: true })
  copyFileSync(mermaid().file, join(dir, MERMAID_JS))
  writeFileSync(join(dir, MERMAID_LICENCE), licenceText(mermaid()))
}

/** The error of a page whose Mermaid asset is missing or old. */
export function vendorErrors(path: string, kind: PageKind): string[] {
  return vendorIsCurrent(path)
    ? []
    : [
        `the Mermaid file ../${ASSETS}/${MERMAID_JS} is missing or old, so the diagrams do not show; run \`skillsaw ${kind} build\` on this file`,
      ]
}

/**
 * Returns a PRD or ADR page with its runtime blocks filled: the livery of the repo at `root`, the
 * base assets, Mermaid, and the styles and script of the kind. The page loads Mermaid from
 * `../_assets/` (`syncVendor` writes it). With `inline`, Mermaid is in the page itself.
 *
 * @throws UsageError when a marker or the Mermaid package is missing.
 */
export function buildPage(
  text: string,
  root: string,
  kind: PageKind = 'prd',
  inline = false,
  dir?: string,
): string {
  // The tests of the criteria read run.json beside the page, so they need its folder.
  const page = dir && kind === 'prd' ? applyPrdTests(text, root, dir) : text
  const asset = (of: PageKind, name: string) => readFileSync(assetDir(of, name), 'utf8')
  return buildText(page, {
    root,
    css: [asset('prd', 'prd.css'), ...(kind === 'adr' ? [asset('adr', 'adr.css')] : [])],
    js: [asset('prd', 'prd.js')],
    vendor: inline ? inlineMermaid() : linkedMermaid(),
  })
}
