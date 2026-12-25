import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { UsageError } from '../core/command'
import { loadConfig, type Design } from '../core/config'
import { escapeHtml } from '../core/html'

// A mock-up is the chrome of the host app with the design block in its head and one content
// slot. The agent writes only between the content markers; the CLI owns all else.

export const SLOT = '<!-- skillsaw:content -->'
const CONTENT_END = '<!-- /skillsaw:content -->'
const BLOCK = '<!-- skillsaw:design -->'
const BLOCK_END = '<!-- /skillsaw:design -->'
const TODO = '\n<!-- TODO: the screen -->\n'

/** The shell of a mock-up when the config has no chrome. */
const PAGE = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
</head>
<body>
<main>
${SLOT}
</main>
</body>
</html>
`

/** The text of a file of the design section. A missing file is an error of the user. */
function readRepoFile(root: string, key: string, path: string): string {
  const file = join(root, path)
  if (!existsSync(file)) throw new UsageError(`design.${key}: ${path} does not exist`)
  return readFileSync(file, 'utf8')
}

/** The chrome text. It must have exactly one content slot. */
function readChrome(root: string, path: string): string {
  const text = readRepoFile(root, 'chrome', path)
  if (text.split(SLOT).length !== 2)
    throw new UsageError(`design.chrome: ${path} must contain exactly one ${SLOT}`)
  return text
}

/** Checks that each file of a design section exists, and that the chrome has one slot. */
export function checkDesignFiles(root: string, design: Partial<Design>): void {
  for (const path of design.tokens ?? []) readRepoFile(root, 'tokens', path)
  for (const path of design.rules ?? []) readRepoFile(root, 'rules', path)
  if (design.chrome) readChrome(root, design.chrome)
}

/** The design section of the repo. Throws when the config has none. */
export function loadDesign(root: string): Design {
  const config = loadConfig(root)
  if (!config.raw.design)
    throw new UsageError(
      'the config has no design section: run the configure skill or `skillsaw design set`',
    )
  return config.design
}

/** The range of the text from `start` to `end`, with the markers, or undefined. */
function between(html: string, start: string, end: string): [number, number] | undefined {
  const at = html.indexOf(start)
  const to = at === -1 ? -1 : html.indexOf(end, at + start.length)
  return to === -1 ? undefined : [at, to + end.length]
}

/** The design block: the system, the title, the fonts and the tokens. */
function designBlock(root: string, design: Design, titleHtml: string | undefined): string {
  const lines = [BLOCK, `<meta name="skillsaw:design" content="${escapeHtml(design.system)}">`]
  if (titleHtml !== undefined) lines.push(`<title>${titleHtml}</title>`)
  if (design.fontsUrl) lines.push(`<link rel="stylesheet" href="${escapeHtml(design.fontsUrl)}">`)
  if (design.tokens.length) {
    // `</style` in a token file would close the style element early.
    const css = design.tokens.map(path =>
      readRepoFile(root, 'tokens', path).replace(/<\/style/gi, '<\\/style'),
    )
    lines.push(`<style>\n${css.join('\n')}</style>`)
  }
  return [...lines, BLOCK_END].join('\n')
}

const HEAD_END = /<\/head\s*>/i

/** The page without the first title of its head. With no head, the head is the text before the slot. */
function dropTitle(html: string): string {
  const headEnd = html.search(HEAD_END)
  const head = html.slice(0, headEnd === -1 ? html.indexOf(SLOT) : headEnd)
  const title = /<title\b[^>]*>[\s\S]*?<\/title\s*>\n?/i.exec(head)
  return title ? html.slice(0, title.index) + html.slice(title.index + title[0].length) : html
}

/** The page with the design block at the end of its head. A page with no head gets one. */
function placeBlock(html: string, block: string): string {
  const end = html.search(HEAD_END)
  if (end !== -1) return `${html.slice(0, end)}${block}\n${html.slice(end)}`
  const head = `<head>\n${block}\n</head>`
  const open = /<html\b[^>]*>|<!doctype[^>]*>/i.exec(html)
  if (!open) return `${head}\n${html}`
  const cut = open.index + open[0].length
  return `${html.slice(0, cut)}\n${head}${html.slice(cut)}`
}

/**
 * Builds a mock-up from the current chrome and tokens. `content` goes between the content
 * markers as it is. `titleHtml` (already escaped) replaces the title of the chrome.
 */
export function buildMockup(
  root: string,
  design: Design,
  content: string,
  titleHtml?: string,
): string {
  const shell = design.chrome ? readChrome(root, design.chrome) : PAGE
  const at = shell.indexOf(SLOT)
  const html = shell.slice(0, at) + SLOT + content + CONTENT_END + shell.slice(at + SLOT.length)
  const page = titleHtml === undefined ? html : dropTitle(html)
  return placeBlock(page, designBlock(root, design, titleHtml))
}

/** A new mock-up, with a TODO for the agent in the content slot. */
export function newMockup(root: string, design: Design, title?: string): string {
  return buildMockup(root, design, TODO, title === undefined ? undefined : escapeHtml(title))
}

/** The content of a mock-up and the title of its design block, or undefined: no content markers. */
function parts(html: string): { content: string; titleHtml?: string } | undefined {
  const slot = between(html, SLOT, CONTENT_END)
  if (!slot) return undefined
  const content = html.slice(slot[0] + SLOT.length, slot[1] - CONTENT_END.length)
  const block = between(html, BLOCK, BLOCK_END)
  const title = block && /<title>([\s\S]*?)<\/title>/.exec(html.slice(...block))
  return { content, titleHtml: title ? title[1] : undefined }
}

/** The mock-up rebuilt from the current chrome and tokens, or undefined: no content markers. */
export function refreshMockup(root: string, design: Design, html: string): string | undefined {
  const p = parts(html)
  return p && buildMockup(root, design, p.content, p.titleHtml)
}

export const NOT_MADE = 'no content markers: the file was not made with `design mockup`'

/** The design block of a page with its markers, or undefined. */
function blockOf(html: string): string | undefined {
  const at = between(html, BLOCK, BLOCK_END)
  return at && html.slice(...at)
}

/** The problems of the design block and of the chrome, against the page that the CLI makes now. */
function shellErrors(html: string, expected: string): string[] {
  const block = blockOf(html)
  // With no block the rest can differ in the head only, and the missing block says enough.
  if (!block) return ['the design block is missing: run `design refresh`']
  const now = blockOf(expected)!
  const errors: string[] = []
  if (block !== now)
    errors.push(
      'the design block is not current with the config (tokens or fonts changed): run `design refresh`',
    )
  if (html.replace(block, '') !== expected.replace(now, ''))
    errors.push('the chrome around the content is not the current chrome: run `design refresh`')
  return errors
}

/** The problems of a mock-up. */
export function checkMockup(root: string, design: Design, html: string): string[] {
  const p = parts(html)
  if (!p) return [NOT_MADE]
  const errors = shellErrors(html, buildMockup(root, design, p.content, p.titleHtml))
  if (p.content.includes('TODO:')) errors.push('the content has a `TODO:`: write the screen')
  return errors
}
