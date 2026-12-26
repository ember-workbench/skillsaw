// The media of a bug report: the screenshots, the screen recordings, the logs and the links in
// section#media. `bug attach` copies each file into `media/` beside the page and adds a figure.
// A text file loses its secret values before the copy, because the page is for other people.
// A URL becomes a link, never a frame: a frame runs the code of another site in the page.
import { copyFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path'
import { UsageError } from '../core/command'
import { escapeHtml, type Node } from '../core/html'

/** `bug attach` refuses a file over this size. */
export const MAX_MEDIA = 50 * 1024 * 1024
/** `bug check` warns on a media file over this size. */
export const BIG_MEDIA = 10 * 1024 * 1024
/** The lines of a log that the page shows. */
export const EXCERPT_LINES = 200

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp', '.svg'])
const VIDEO = new Set(['.mp4', '.webm', '.mov'])
const TEXT = new Set(['.log', '.txt', '.json', '.har'])
const JSON_EXT = new Set(['.json', '.har'])

/** The start and the end of the list of figures in section#media. */
const OPEN = '<!-- bug:media -->'
const CLOSE = '<!-- /bug:media -->'
const REMOVED = '[removed]'
const SCHEME = /^[a-z][a-z0-9+.-]*:/i
const isUrl = (value: string) => SCHEME.test(value) || value.startsWith('//')
const flat = (text: string) => text.split(/\s+/).filter(Boolean).join(' ')

export type MediaKind = 'image' | 'video' | 'log' | 'file' | 'link'

/** The kind of a media file by its extension. */
export function mediaKind(name: string): Exclude<MediaKind, 'link'> {
  const ext = extname(name).toLowerCase()
  if (IMAGE.has(ext)) return 'image'
  if (VIDEO.has(ext)) return 'video'
  if (TEXT.has(ext)) return 'log'
  return 'file'
}

/** True for an https URL with a host. */
export function isHttps(value: string): boolean {
  try {
    const url = new URL(value)
    return url.protocol === 'https:' && !!url.hostname && !/[\s"'<>]/.test(value)
  } catch {
    return false
  }
}

/** A name of a header or a field that holds a secret. */
const SECRET_NAME = /authorization|cookie|token|secret|passw(or)?d|api[-_]?key|session|credential/i
/** A header line with a secret value: the rest of the line goes. */
const HEADER_LINE =
  /^([^\S\r\n]*(?:authorization|proxy-authorization|cookie|set-cookie|x-api-key)\s*:\s*)(.+)$/gim
/** A full name with a secret word in it. It starts only at the start of a name, so it is fast. */
const NAME = String.raw`(?<![\w-])(?=[\w-]*(?:token|secret|passw(?:or)?d|api[-_]?key|session|credential))[\w-]+\b`
/** A key and a value, as key=value, key: value or "key": "value". The value has no space in it. */
const KEY_VALUE = new RegExp(String.raw`(${NAME}["']?\s*[:=]\s*["']?)([^\s"'&,;]+)`, 'gi')
/**
 * Any number of `part`, in runs of 100,000. V8 keeps a way back for each part that repeats, and some
 * 4 million of them are over its limit. It drops the ways back of a run when the lookahead ends. So
 * each text must have only one way to match `part`. The name of a group must be free.
 */
const runs = (name: string, part: string) =>
  String.raw`(?:(?=(?<${name}>(?:${part}){1,100000}))\k<${name}>)*`
/**
 * A quoted text with its quotes. The quotes can have a backslash: a JSON text in a string of a log.
 * Each part that repeats is one set of characters, because a value can have millions of them.
 */
const QUOTED = [
  String.raw`\\"[^\\\n]*${runs('escaped', String.raw`\\(?!")[^\\\n]*`)}\\"`,
  String.raw`"[^"\\\n]*${runs('double', String.raw`\\.[^"\\\n]*`)}"`,
  String.raw`'[^'\\\n]*${runs('single', String.raw`\\.[^'\\\n]*`)}'`,
].join('|')
/** The end of a name and the sign before its value: `":`, `=`, `=>` and so on. */
const IS = String.raw`(?:\\?["'])?\s*(?:=>|[:=])`
/** The space before a value. The value is not on the next line when that line starts with a name. */
const TO_VALUE = String.raw`(?:[ \t]*|\s*(?!["']?[\w-]+["']?\s*[:=]))`
/** The scheme before a value, and the characters of a value that end at a space or a separator. */
const AUTH = String.raw`(?:(?:bearer|basic)[ \t]+)?`
const PLAIN = String.raw`[^\s"'&,;\\]*`
/** The patterns that find more than the two patterns above. The last group of each is the value. */
const MORE_SECRETS = [
  // A header after a prefix such as `> `, or as a field of a JSON text. A value with no quotes, or
  // with more parts after a quoted one, is the rest of the line.
  new RegExp(
    String.raw`(\b(?:(?:proxy-)?authorization|(?:set-)?cookie|x-api-key)${IS}\s*)((?:${QUOTED})(?!\s*;|[^\s,}\])\\])|[^\r\n]+)`,
    'gi',
  ),
  // A key with a full quoted value, or with a scheme before the value.
  new RegExp(
    String.raw`(${NAME}${IS}${TO_VALUE})(${QUOTED}|(?:(?:bearer|basic)[ \t]+)?["']?[^\s"'&,;]+)`,
    'gi',
  ),
  // A key with a quoted value up to its first space or separator, for a line that is cut before the
  // last quote. It is a pattern of its own, so the pattern above still reads all the text.
  new RegExp(
    String.raw`(${NAME}${IS}${TO_VALUE})(\\"${AUTH}${PLAIN}${runs('cut', String.raw`\\(?:\\\\["\\]|[^"\n])${PLAIN}`)}|["']${AUTH}${PLAIN}${runs('open', String.raw`\\.${PLAIN}`)}\\?)`,
    'gi',
  ),
  // The user of a web URL: it can be a token.
  /(\bhttps?:\/\/)([^\s/:@"'?#<>&,;]+)(?=(?::[^\s/"']*)?@)/gi,
  // The password of a URL, such as postgres://user:password@host.
  /(:\/\/[^\s/:@"']*:)([^\s/"']+)(?=@)/g,
]
/** The values that stay: no text, a value that went before, the end of `=>` and the start of `\"`. */
const NO_SECRET = new Set(['', REMOVED, '>', '\\'])

/** The start and the end of a value in a text. */
type Place = [start: number, end: number]

/** The place of each value that `secret` finds, without its quotes when `inQuotes`. */
function places(text: string, secret: RegExp, inQuotes = false): Place[] {
  const out: Place[] = []
  for (const m of text.matchAll(secret)) {
    const value = m[2]!
    const end = m.index + m[0].length
    const start = end - value.length
    const quote = inQuotes ? (/^\\?["']/.exec(value)?.[0] ?? '') : ''
    const closed = quote && value.length > quote.length && value.endsWith(quote)
    out.push([start + quote.length, closed ? end - quote.length : end])
  }
  return out
}

/**
 * Removes the secret values of a text. Returns the text and the count of the values it removed. The
 * value of a header line goes in full, so the other patterns do not read it. Each of them reads all
 * the rest, so one pattern cannot hide a value from another one.
 */
export function redactText(text: string): { text: string; count: number } {
  const rest = text.replace(
    HEADER_LINE,
    (_, head: string, value: string) => head + '['.repeat(value.length),
  )
  const found = [
    ...places(text, HEADER_LINE),
    ...places(rest, KEY_VALUE),
    ...MORE_SECRETS.flatMap(secret => places(rest, secret, true)),
  ]
    .filter(([start, end]) => !NO_SECRET.has(text.slice(start, end)))
    .sort((a, b) => a[0] - b[0])
  let out = ''
  let last = 0
  let count = 0
  for (const [start, end] of found) {
    if (start > last) {
      out += text.slice(last, start) + REMOVED
      count++
    }
    last = Math.max(last, end)
  }
  return { text: out + text.slice(last), count }
}

/** True for a JSON value that can be a secret. */
const isValue = (v: unknown): v is string | number => typeof v === 'string' || typeof v === 'number'

/** Removes a JSON value when its name is secret, else each secret in its text. */
function redactField(
  value: string | number,
  secret: boolean,
): { text: string | number; count: number } {
  if (secret)
    return value === '' || value === REMOVED
      ? { text: value, count: 0 }
      : { text: REMOVED, count: 1 }
  return typeof value === 'string' ? redactText(value) : { text: value, count: 0 }
}

/** True when `value` of an object is secret: a cookie, or a header or a query item by its name. */
const hasSecretValue = (obj: Record<string, unknown>, key: string): boolean =>
  typeof obj.name === 'string' && (key === 'cookies' || SECRET_NAME.test(obj.name))

/**
 * Removes the secret values of a JSON value, such as a HAR file: the value of each header, query
 * item or field with a secret name, each item of a list with a secret name, each cookie value, and
 * each secret in a string. Changes the value in place, and returns the count of the values it removed.
 */
function redactJson(value: unknown, key = ''): number {
  if (typeof value !== 'object' || value === null) return 0
  const list = Array.isArray(value)
  const obj = value as Record<string, unknown>
  const named = !list && hasSecretValue(obj, key)
  let count = 0
  for (const [k, v] of Object.entries(obj)) {
    const name = list ? key : k
    if (!isValue(v)) {
      count += redactJson(v, name)
      continue
    }
    const r = redactField(v, SECRET_NAME.test(name) || (named && k === 'value'))
    obj[k] = r.text
    count += r.count
  }
  return count
}

/** The text of a log or a JSON file with no secret value, and the text that the page shows. */
function cleanText(name: string, raw: string): { file: string; shown: string; count: number } {
  if (JSON_EXT.has(extname(name).toLowerCase())) {
    try {
      const data: unknown = JSON.parse(raw)
      const count = redactJson(data)
      const pretty = JSON.stringify(data, null, 2)
      return { file: count ? pretty : raw, shown: pretty, count }
    } catch {
      // Not JSON: read it as text.
    }
  }
  const { text, count } = redactText(raw)
  return { file: text, shown: text, count }
}

/** The href of a file of the page folder: each part of the path in URL form. */
const href = (path: string) => path.split('/').map(encodeURIComponent).join('/')

/** A free name in `dir` for `name`: the name, else the name with -2, -3 and so on. */
function freeName(dir: string, name: string, taken: Set<string>): string {
  const ext = extname(name)
  const stem = name.slice(0, name.length - ext.length)
  let out = name
  for (let n = 2; existsSync(join(dir, out)) || taken.has(out); n++) out = `${stem}-${n}${ext}`
  taken.add(out)
  return out
}

export interface AttachOptions {
  /** The caption of each item. A video and a URL need one. */
  caption?: string
  /** The alt text of each image. Default: the caption. */
  alt?: string
}

/** One item to add: where it comes from, where it goes and its kind. */
interface Plan {
  source: string
  kind: MediaKind
  /** The path in the page folder, such as `media/shot.png`, or the URL. */
  target: string
  copy: boolean
}

/** Plans the link to a URL. */
function planLink(source: string, caption: string): Plan {
  if (!isHttps(source))
    throw new UsageError(
      `${source} is not an https link: give an https URL, such as a Loom share link`,
    )
  if (!caption)
    throw new UsageError(`the link ${source} needs --caption: say what the reader sees there`)
  return { source, kind: 'link', target: source, copy: false }
}

/** The path of a source that is a file, and that is not too big. */
function sourceFile(root: string, source: string): string {
  const abs = resolve(root, source)
  if (!existsSync(abs)) throw new UsageError(`${source} does not exist`)
  const stat = statSync(abs)
  if (!stat.isFile()) throw new UsageError(`${source} is a folder: give a file`)
  if (stat.size > MAX_MEDIA)
    throw new UsageError(
      `${source} is over 50 MB: cut the video or zip the log, or upload it and give its https link`,
    )
  return abs
}

/** An image needs an alt text, a video needs a caption, and an SVG has no script. */
function checkSource(source: string, abs: string, alt: string, caption: string): void {
  const kind = mediaKind(abs)
  if (kind === 'image' && !alt && !caption)
    throw new UsageError(`the image ${source} needs --alt: the text that a screen reader says`)
  if (kind === 'video' && !caption)
    throw new UsageError(`the video ${source} needs --caption: say what the video shows`)
  if (extname(abs).toLowerCase() !== '.svg') return
  if (/<script|<foreignobject|\son[a-z]+\s*=|javascript:/i.test(readFileSync(abs, 'utf8')))
    throw new UsageError(`${source} has a script: attach a PNG of the image`)
}

/** The page that gets the media, and the texts of each item. */
interface Attach {
  root: string
  pageDir: string
  caption: string
  alt: string
  /** The names in `media/` that this command uses. */
  taken: Set<string>
}

/** Checks one source and plans its copy. Throws before any file changes. */
function plan({ root, pageDir, caption, alt, taken }: Attach, source: string): Plan {
  if (isUrl(source)) return planLink(source, caption)
  const abs = sourceFile(root, source)
  checkSource(source, abs, alt, caption)
  const kind = mediaKind(abs)
  const media = join(pageDir, 'media')
  if (abs.startsWith(media + sep)) {
    const target = `media/${relative(media, abs).split(sep).join('/')}`
    return { source: abs, kind, target, copy: false }
  }
  return { source: abs, kind, target: `media/${freeName(media, basename(abs), taken)}`, copy: true }
}

/** The body and the caption of a figure, as HTML. */
type FigureParts = [body: string, caption: string]

function imageParts(item: Plan, src: string, { alt, caption }: Attach): FigureParts {
  const img = `<img src="${src}" alt="${escapeHtml(alt || caption)}" loading="lazy">`
  // An SVG opens in the page origin, so only a raster image gets a link to the full size.
  const vector = item.target.toLowerCase().endsWith('.svg')
  return [vector ? img : `<a href="${src}">${img}</a>`, escapeHtml(caption)]
}

/** The first lines of a log, and the link to the file. */
function logParts(shown: string, caption: string, link: string): FigureParts {
  const lines = shown.replace(/\r?\n$/, '').split(/\r?\n/)
  const more =
    lines.length > EXCERPT_LINES ? ` · the first ${EXCERPT_LINES} of ${lines.length} lines` : ''
  const excerpt = escapeHtml(lines.slice(0, EXCERPT_LINES).join('\n'))
  return [`<pre><code>${excerpt}</code></pre>`, `${caption} · ${link}${more}`]
}

function figureParts(item: Plan, at: Attach, shown: string): FigureParts {
  const name = escapeHtml(basename(item.target))
  const src = escapeHtml(item.kind === 'link' ? item.target : href(item.target))
  const caption = escapeHtml(at.caption)
  const link = `<a href="${src}">${name}</a>`
  switch (item.kind) {
    case 'image':
      return imageParts(item, src, at)
    case 'video':
      return [`<video controls preload="metadata" src="${src}"></video>`, `${caption} · ${link}`]
    case 'log':
      return logParts(shown, caption || name, link)
    case 'file':
      return [`<p><a href="${src}" download>${name}</a></p>`, caption || name]
    case 'link':
      return [`<p><a href="${src}" rel="noopener noreferrer">${src}</a></p>`, caption]
  }
}

/** The figure of one item. `shown` is the text of a log. */
function figure(item: Plan, at: Attach, shown: string): string {
  const [body, caption] = figureParts(item, at, shown)
  const cap = caption ? `<figcaption>${caption}</figcaption>` : ''
  return `<figure class="bug-item" data-media="${item.kind}">${body}${cap}</figure>`
}

export interface Attached {
  /** The path of each new media file, relative to the root, or the URL of each link. */
  added: string[]
  warnings: string[]
}

/** The index of the end of the list of media in the page. */
function listEnd(text: string): number {
  const start = text.indexOf('<section id="media">')
  const close = text.indexOf(CLOSE, start)
  if (start === -1 || close === -1 || text.indexOf(OPEN, start) === -1)
    throw new UsageError(
      `the page has no list of media (${OPEN}): start from the template of \`skillsaw bug new\``,
    )
  return close
}

/** Writes a log with no secret value to `target`. Returns the text that the page shows. */
function putLog(item: Plan, target: string, warnings: string[]): string {
  const clean = cleanText(target, readFileSync(item.source, 'utf8'))
  if (item.copy || clean.count) writeFileSync(target, clean.file)
  if (clean.count)
    warnings.push(
      `removed ${clean.count} secret value${clean.count === 1 ? '' : 's'} from ${basename(item.target)}`,
    )
  return clean.shown
}

/** Puts the file of an item into `media/`. Returns the text of a log, else ''. */
function putFile(item: Plan, pageDir: string, warnings: string[]): string {
  if (item.kind === 'link') return ''
  const target = join(pageDir, ...item.target.split('/'))
  mkdirSync(dirname(target), { recursive: true })
  if (item.kind === 'log') return putLog(item, target, warnings)
  if (item.copy) copyFileSync(item.source, target)
  return ''
}

/**
 * Adds each file or https URL in `sources` to section#media of the page at `path`. A file goes
 * into `media/` beside the page, with -2, -3 and so on after a name that is there. A file that is
 * in `media/` stays where it is. Paths start at `root`.
 *
 * @throws UsageError, and changes no file, when a source is missing, too big, not https, or needs
 *   a caption or an alt text that is not there.
 */
export function attachMedia(
  root: string,
  path: string,
  sources: string[],
  opts: AttachOptions = {},
): Attached {
  if (!sources.length)
    throw new UsageError('bug attach needs a file or an https URL after the page')
  const text = readFileSync(path, 'utf8')
  const close = listEnd(text)
  const pageDir = dirname(path)
  const [caption, alt] = [flat(opts.caption ?? ''), flat(opts.alt ?? '')]
  const at: Attach = { root, pageDir, caption, alt, taken: new Set() }
  const plans = sources.map(s => plan(at, s))
  const warnings: string[] = []
  const figures = plans.map(item => figure(item, at, putFile(item, pageDir, warnings)))
  const head = text
    .slice(0, close)
    .replace(/(<section id="media">[\s\S]*?)\s*<p class="bug-none">[\s\S]*?<\/p>/, '$1')
  writeFileSync(path, head + figures.map(f => `\n${f}\n`).join('') + text.slice(close))
  return {
    added: plans.map(p => (p.kind === 'link' ? p.target : relative(root, join(pageDir, p.target)))),
    warnings,
  }
}

const VOWEL = /^[aeiou]/
/** The tags that run code or show another page. The media section links a file or a URL instead. */
const ACTIVE = ['script', 'iframe', 'frame', 'embed', 'object']

/** Each `src` and `href` of the section, with the element. */
function references(section: Node): { el: Node; value: string }[] {
  return section
    .findAll()
    .flatMap(el =>
      ['src', 'href'].flatMap(a =>
        el.attrs[a] !== undefined ? [{ el, value: el.attrs[a]! }] : [],
      ),
    )
    .filter(r => !r.value.startsWith('#'))
}

/** The file of a relative reference in the page folder, or undefined when it is outside `media/`. */
function mediaFile(value: string, pageDir: string): string | undefined {
  let path: string
  try {
    path = decodeURIComponent(value.split(/[?#]/)[0]!)
  } catch {
    return undefined
  }
  const file = resolve(pageDir, path)
  const media = join(pageDir, 'media')
  if (!file.startsWith(media + sep) || !existsSync(file) || !statSync(file).isFile())
    return undefined
  return file
}

/** The caption of a figure without the text of its links. */
function captionText(fig: Node): string {
  const cap = fig.findAll('figcaption')[0]
  if (!cap) return ''
  let text = cap.text()
  for (const a of cap.findAll('a')) text = text.replace(a.text(), '')
  return flat(text.replace(/·/g, ' '))
}

/** The figures of these kinds show no text of their own, so each one needs a caption. */
const CAPTIONED = ['video', 'link', 'file']

const captionError = (fig: Node): string => {
  const ref = fig.findAll('video')[0]?.attrs.src ?? fig.findAll('a')[0]?.attrs.href ?? '(no link)'
  return `a ${fig.attrs['data-media']} of the media section has no caption: ${ref}`
}

/** The problem of one `src` or `href`, or none. */
function referenceError(value: string, pageDir: string): string[] {
  if (isUrl(value))
    return isHttps(value) ? [] : [`${value} in the media section is not an https URL`]
  return mediaFile(value, pageDir) ? [] : [`${value} is not a file in the media folder of the page`]
}

/** The problems of section#media. `pageDir` is the folder of the page. */
export function mediaErrors(section: Node, pageDir: string): string[] {
  const errors = [
    ...ACTIVE.filter(tag => section.findAll(tag).length).map(
      tag =>
        `the media section has ${VOWEL.test(tag) ? 'an' : 'a'} <${tag}>: link the file or the URL instead`,
    ),
    ...section
      .findAll('img')
      .filter(img => !flat(img.attrs.alt ?? ''))
      .map(img => `an image of the media section has no alt text: ${img.attrs.src ?? '(no src)'}`),
    ...section
      .findAll('figure')
      .filter(fig => CAPTIONED.includes(fig.attrs['data-media'] ?? '') && !captionText(fig))
      .map(captionError),
    ...references(section).flatMap(({ value }) => referenceError(value, pageDir)),
  ]
  return [...new Set(errors)]
}

/** The warnings of section#media: no item, and a file over 10 MB. */
export function mediaWarnings(section: Node, pageDir: string): string[] {
  const out = new Set<string>()
  if (!section.findAll('figure').length)
    out.add(
      'the media section has no screenshot, video or log: run `skillsaw bug attach` to add one',
    )
  for (const { value } of references(section)) {
    if (isUrl(value)) continue
    const file = mediaFile(value, pageDir)
    if (file && statSync(file).size > BIG_MEDIA)
      out.add(
        `${relative(pageDir, file).split(sep).join('/')} is over 10 MB: a big file makes the repo slow to clone`,
      )
  }
  return [...out]
}
