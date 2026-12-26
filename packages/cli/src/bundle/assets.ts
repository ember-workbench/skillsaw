// The runtime of the bundle: each style and script one time in assets/, named by its hash, or a
// style or a script of this package from jsDelivr, at the version of the CLI, with an integrity
// hash. The rules of the claude.ai artifact allow scripts and styles from cdn.jsdelivr.net/npm/.
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { assetDir } from '../core/paths'
import { inlineJs } from '../core/runtime'

export type AssetMode = 'cdn' | 'files'
export const ASSET_MODES: readonly AssetMode[] = ['cdn', 'files']

/** The npm CDN that the rules of the claude.ai artifact allow for scripts. */
export const CDN = 'https://cdn.jsdelivr.net/npm'

export const sha256 = (data: string | Buffer): string =>
  createHash('sha256').update(data).digest('hex')

/** The Subresource Integrity value of a file: a changed file on the CDN does not load. */
export const integrity = (data: string | Buffer): string =>
  `sha384-${createHash('sha384').update(data).digest('base64')}`

/** The version of this CLI, from its package.json. */
export function cliVersion(): string {
  const file = join(assetDir(), '..', 'package.json')
  return (JSON.parse(readFileSync(file, 'utf8')) as { version: string }).version
}

interface PackageScript {
  /** The path of the file in the npm package, such as `assets/runtime/base.js`. */
  rel: string
  bytes: Buffer
}

let scripts: Map<string, PackageScript> | undefined

/** The files of this package with the extension, in the asset folder of each kind. */
function packageFiles(ext: string): PackageScript[] {
  const root = assetDir()
  return readdirSync(root, { withFileTypes: true })
    .filter(d => d.isDirectory() && d.name !== 'payload')
    .flatMap(d =>
      readdirSync(join(root, d.name))
        .filter(name => name.endsWith(ext))
        .sort()
        .map(name => ({
          rel: `assets/${d.name}/${name}`,
          bytes: readFileSync(join(root, d.name, name)),
        })),
    )
}

/** Each script file of this package, by the text that `buildText` puts in a page for it. */
export function packageScripts(): Map<string, PackageScript> {
  if (scripts) return scripts
  scripts = new Map()
  for (const file of packageFiles('.js')) {
    try {
      scripts.set(inlineJs(file.bytes.toString('utf8')), file)
    } catch {
      // A file that buildText cannot inline is never in a page as it is.
    }
  }
  return scripts
}

let styles: Map<string, PackageScript> | undefined

/** Each style file of this package, by its text, the longest first. */
export function packageStyles(): Map<string, PackageScript> {
  if (styles) return styles
  const list = packageFiles('.css')
    .map(file => [file.bytes.toString('utf8'), file] as const)
    .filter(([text]) => text.trim())
    .sort((a, b) => b[0].length - a[0].length)
  styles = new Map(list)
  return styles
}

/** The first place in `css` of a style file of this package, or undefined. */
function firstKnown(css: string): { at: number; text: string } | undefined {
  let first: { at: number; text: string } | undefined
  for (const text of packageStyles().keys()) {
    const at = css.indexOf(text)
    if (at !== -1 && at < (first?.at ?? css.length)) first = { at, text }
  }
  return first
}

/**
 * The parts of the style of a page: each style file of this package that it has, and the text
 * between them (the livery). `buildText` joins the parts with a newline, so the parts in their
 * order give the same cascade.
 */
export function splitStyle(css: string): string[] {
  const out: string[] = []
  let rest = css
  for (let known = firstKnown(rest); known; known = firstKnown(rest)) {
    const { at, text } = known
    out.push(rest.slice(0, at).replace(/\n$/, ''), text)
    rest = rest.slice(at + text.length).replace(/^\n/, '')
  }
  return [...out, rest].filter(part => part.trim())
}

/** The version of a vendor file, from the first line of its licence file (`mermaid 11.4.1`). */
export function vendorVersion(licence: string, name: string): string | undefined {
  if (!existsSync(licence)) return undefined
  const first = readFileSync(licence, 'utf8').split('\n')[0] ?? ''
  const m = new RegExp(`^${name} (\\d[\\w.+-]*)$`).exec(first.trim())
  return m?.[1]
}

/**
 * The assets of one bundle. `text` and `bytes` put a file in `assets/` one time, with the hash of
 * its content in its name, so a file with a known name never changes.
 */
export class Assets {
  constructor(
    readonly mode: AssetMode,
    readonly cli: string,
    private readonly put: (as: string, data: string | Buffer) => void,
  ) {}

  /** A style or a script: `assets/<hash>.<ext>`. */
  text(ext: 'css' | 'js', text: string): string {
    const as = `assets/${sha256(text).slice(0, 12)}.${ext}`
    this.put(as, text)
    return as
  }

  /**
   * The link tags of the style of a page: one for each part, so base.css is there one time. In
   * the mode cdn, a style file of this package comes from jsDelivr, and only the livery is a file.
   */
  style(css: string, up: string): string {
    return splitStyle(css)
      .map(part => {
        const known = this.mode === 'cdn' ? packageStyles().get(part) : undefined
        if (known)
          return `<link rel="stylesheet" href="${CDN}/@skillsaw/cli@${this.cli}/${known.rel}" integrity="${integrity(known.bytes)}" crossorigin="anonymous">`
        return `<link rel="stylesheet" href="${up}${this.text('css', part)}">`
      })
      .join('')
  }

  /** A vendor file: `assets/<hash>-<name>`. */
  bytes(name: string, data: Buffer): string {
    const as = `assets/${sha256(data).slice(0, 12)}-${name}`
    this.put(as, data)
    return as
  }

  /** The tag of a script of the runtime: from the CDN when it is a file of this package. */
  script(js: string, up: string): string {
    const known = this.mode === 'cdn' ? packageScripts().get(js) : undefined
    if (known)
      return `<script src="${CDN}/@skillsaw/cli@${this.cli}/${known.rel}" integrity="${integrity(known.bytes)}" crossorigin="anonymous"></script>`
    return `<script src="${up}${this.text('js', js)}"></script>`
  }
}
