import { readFileSync } from 'node:fs'
import { UsageError } from './command'
import { loadConfig, type Livery } from './config'
import { faviconUri, liveryCss, logoMarkup } from './livery'
import { assetDir } from './paths'

const STYLE = /<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/
const SCRIPT = /<!-- skillsaw:script -->[\s\S]*?<!-- \/skillsaw:script -->/

/**
 * Makes JS safe inside `<script>`. Each hit is in a string or regex literal, where `\x3C` is `<`.
 * Throws where that change gives a different value: after a backslash, or with `String.raw`.
 */
export function inlineJs(source: string): string {
  const hit = /<(?=\/?script|!--)/gi
  if (/\\<(?=\/?script|!--)/i.test(source) || (source.includes('String.raw') && hit.test(source))) {
    throw new UsageError(
      'JS has `<script` or `<!--` after a backslash or with String.raw; escape it by hand',
    )
  }
  return source.replace(/<(?=\/?script|!--)/gi, '\\x3C')
}

/** JSON that is safe inside a `<script>` element. */
export function inlineJson(value: unknown): string {
  // U+2028 and U+2029 end a line in older JS engines, so they become escapes too.
  const separators = new RegExp(`[${String.fromCharCode(0x2028, 0x2029)}]`, 'g')
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(separators, c => '\\u' + c.charCodeAt(0).toString(16))
}

export interface BuildOptions {
  /** The host repo. Its `.skillsaw/config.json` gives the livery. */
  root: string
  /** Styles of the artifact type, after the base styles. */
  css?: string[]
  /** Scripts of the artifact type, after the base script. Each becomes one `<script>`. */
  js?: string[]
  /** Scripts that go before the base script, as they are, for example a vendor library with its licence. */
  vendor?: string[]
  /**
   * False: the page gets no Markdown view. A document page has one: a button in its brand bar
   * shows the page as Markdown, with the Mermaid source of each diagram (`src/markdown/core.ts`).
   */
  markdown?: boolean
}

const runtimeFile = (name: string) => readFileSync(assetDir('runtime', name), 'utf8')

const scriptTag = (source: string) => `<script>\n${inlineJs(source)}</script>`

/** The style block: the icon, the web fonts, the embed mark and the styles. */
function styleBlock(livery: Livery, { root, css = [], markdown = true }: BuildOptions): string {
  const fonts = livery.fontsUrl ? `<link rel="stylesheet" href="${livery.fontsUrl}">` : ''
  // A document page marks embed mode in the head, so the first paint in the viewer has its theme.
  const head = markdown ? scriptTag(runtimeFile('embed-head.js')) : ''
  const styles = [liveryCss(livery), runtimeFile('base.css'), ...css].join('\n')
  return (
    `<!-- skillsaw:style --><link rel="icon" href="${faviconUri(livery, root)}">${fonts}${head}` +
    `<style>\n${styles}</style><!-- /skillsaw:style -->`
  )
}

/** The script block: the vendor files, the livery data, then the scripts of the runtime and the kind. */
function scriptBlock(livery: Livery, options: BuildOptions): string {
  const { root, js = [], vendor = [], markdown = true } = options
  const data = `window.SKILLSAW=${inlineJson({ brand: logoMarkup(livery, root), name: livery.name })}`
  const base = [data, runtimeFile('base.js')]
  // A document page also gets the share control, last, so it finds what the kind scripts drew.
  const scripts = markdown
    ? [...base, runtimeFile('markdown.js'), ...js, runtimeFile('share.js')]
    : [...base, ...js]
  return `<!-- skillsaw:script -->${vendor.join('\n')}${scripts.map(scriptTag).join('\n')}<!-- /skillsaw:script -->`
}

/**
 * Returns the page with its two runtime blocks filled from the current assets and livery.
 * The page keeps its own content, so a second build gives the same text.
 */
export function buildText(text: string, options: BuildOptions): string {
  if (!STYLE.test(text) || !SCRIPT.test(text)) {
    throw new UsageError('missing <!-- skillsaw:style --> or <!-- skillsaw:script --> markers')
  }
  const { livery } = loadConfig(options.root)
  const style = styleBlock(livery, options)
  const script = scriptBlock(livery, options)
  return text.replace(STYLE, () => style).replace(SCRIPT, () => script)
}
