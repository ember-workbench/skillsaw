import { existsSync, readFileSync } from 'node:fs'
import { extname, join } from 'node:path'
import sanitizeHtml from 'sanitize-html'
import type { Livery } from './config'
import { escapeHtml, parse } from './html'

/**
 * The CSS variables of a livery. `base.css` makes all tints from `--accent` with `color-mix`,
 * so a livery needs one colour only.
 */
export function liveryCss(l: Livery): string {
  const dark = `--accent:${l.accentDark || `color-mix(in oklab, ${l.accent} 62%, #fff)`}`
  return [
    `:root{--accent:${l.accent};--font-sans:${l.fontSans};--font-serif:${l.fontSerif};--font-mono:${l.fontMono}}`,
    `@media (prefers-color-scheme:dark){:root:not([data-theme="light"]){${dark}}}`,
    `:root[data-theme="dark"]{${dark}}`,
  ].join('\n')
}

const SVG_NS = 'http://www.w3.org/2000/svg'
const XLINK_NS = 'http://www.w3.org/1999/xlink'
const FRAGMENT = /^#[\w.:-]+$/
const LOCAL_PAINT = /^url\(\s*#[\w.:-]+\s*\)(?:\s+[#\w-]+)?$/i
const COLOR = /^(?:[#\w.-]+|(?:rgb|rgba|hsl|hsla|hwb|lab|lch|oklab|oklch|color)\([#\w.,%+ /-]+\))$/i
const TAGS = (
  'svg g defs title desc a symbol use path rect circle ellipse line polyline polygon text tspan textPath ' +
  'linearGradient radialGradient stop pattern clipPath mask marker filter feBlend feColorMatrix ' +
  'feComposite feDropShadow feFlood feGaussianBlur feMerge feMergeNode feOffset'
).split(' ')
const ATTRS = (
  'id class role aria-* data-* xmlns xmlns:xlink viewBox width height x y x1 y1 x2 y2 cx cy r rx ry ' +
  'fx fy fr d points transform preserveAspectRatio opacity fill fill-opacity fill-rule stroke ' +
  'stroke-opacity stroke-width stroke-linejoin stroke-linecap stroke-dasharray stroke-dashoffset ' +
  'stroke-miterlimit color clip-rule clip-path clipPathUnits mask maskUnits maskContentUnits ' +
  'gradientUnits gradientTransform spreadMethod offset stop-color stop-opacity patternUnits ' +
  'patternContentUnits patternTransform marker-start marker-mid marker-end markerWidth markerHeight ' +
  'markerUnits refX refY orient filter filterUnits primitiveUnits in in2 result dx dy stdDeviation ' +
  'flood-color flood-opacity type values mode operator k1 k2 k3 k4 text-anchor dominant-baseline ' +
  'font-family font-size font-style font-weight href xlink:href'
).split(' ')
const PAINT = new Set([
  'fill',
  'stroke',
  'color',
  'stop-color',
  'flood-color',
  'clip-path',
  'mask',
  'filter',
  'marker-start',
  'marker-mid',
  'marker-end',
])

function inlineAttrs(tagName: string, attribs: Record<string, string>) {
  for (const key of ['href', 'xlink:href']) {
    const href = attribs[key]
    if (href !== undefined && !FRAGMENT.test(href)) delete attribs[key]
  }
  for (const [key, value] of Object.entries(attribs)) {
    if (PAINT.has(key) && !COLOR.test(value) && !LOCAL_PAINT.test(value)) delete attribs[key]
  }
  if (tagName === 'svg') attribs.xmlns = SVG_NS
  if ('xmlns:xlink' in attribs) attribs['xmlns:xlink'] = XLINK_NS
  return { tagName, attribs }
}

/** Makes a static SVG fragment for callers that need to put it directly in an HTML page. */
export function safeSvg(svg: string): string {
  return sanitizeHtml(svg, {
    allowedTags: TAGS,
    allowedAttributes: { '*': ATTRS },
    parser: { lowerCaseTags: false, lowerCaseAttributeNames: false, recognizeSelfClosing: true },
    disallowedTagsMode: 'completelyDiscard',
    nonTextTags: ['script', 'style', 'textarea', 'option', 'xmp', 'foreignObject'],
    transformTags: { '*': inlineAttrs },
  }).trim()
}

const MIME: Record<string, string> = {
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
}

/** A logo in an image context can keep its own styles and SVG references. */
function logoUri(file: string): string | undefined {
  const ext = extname(file).toLowerCase()
  const mime = MIME[ext]
  if (!mime || !existsSync(file)) return undefined

  let bytes = readFileSync(file)
  if (ext === '.svg') {
    const svg = bytes.toString('utf8')
    const root = parse(svg).elements()[0]
    // Older inline logos could omit the namespace. An SVG image needs it.
    if (root?.tag === 'svg' && !root.attrs.xmlns) bytes = Buffer.from(safeSvg(svg))
  }
  return `data:${mime};base64,${bytes.toString('base64')}`
}

/** The brand mark for the top of a page: the logo and the name, or the name only. */
export function logoMarkup(l: Livery, root: string): string {
  const name = l.name ? `<span class="brand-name">${escapeHtml(l.name)}</span>` : ''
  const src = l.logo && logoUri(join(root, l.logo))
  return src ? `<span class="brand-mark"><img alt="" src="${src}"></span>${name}` : name
}

/** A `data:` URI for the favicon: the logo when it is an SVG or image, else a square in the accent. */
export function faviconUri(l: Livery, root: string): string {
  const src = l.logo && logoUri(join(root, l.logo))
  if (src) return src
  const svg = `<svg xmlns="${SVG_NS}" viewBox="0 0 16 16"><rect width="16" height="16" rx="4" fill="${l.accent}"/></svg>`
  return `data:image/svg+xml;base64,${Buffer.from(svg).toString('base64')}`
}
