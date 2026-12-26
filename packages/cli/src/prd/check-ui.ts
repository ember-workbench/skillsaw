import { type Node } from '../core/html'
import { DIAGRAM_STATES } from './diagrams'
import { linkedFile } from './links'
import { attrText, broken, HTTPS, sectionOf, unknownReqErrors } from './check-base'

export function imageErrors(images: Node[], where: string, path: string, root: string): string[] {
  return images.flatMap(img => {
    const src = img.attrs.src ?? ''
    const found = /^(data:image\/|https:\/\/)/.test(src) || linkedFile(src, path, root)
    return broken([
      [attrText(img, 'alt'), `${where} has an image without alt text`],
      [found, `${where} image ${src || '(no src)'} does not exist in the repo`],
    ])
  })
}

export function frameErrors(frames: Node[], where: string, path: string, root: string): string[] {
  return frames.flatMap(frame => {
    const src = frame.attrs.src ?? ''
    const isRelative = !/^([a-z][a-z0-9+.-]*:|\/)/i.test(src)
    return broken([
      [attrText(frame, 'title'), `${where} has an iframe without a title`],
      [
        isRelative,
        `${where} iframe must show a page of this repo through a relative link, not ${src}`,
      ],
      [
        !isRelative || linkedFile(src, path, root),
        `${where} mock-up page ${src || '(no src)'} does not exist in the repo`,
      ],
    ])
  })
}

/** An image or a mock-up frame in a screen state or a prior-art card. */
export function checkShot(el: Node, where: string, path: string, root: string): string[] {
  const images = el.findAll('img')
  const frames = el.findAll('iframe')
  if (!images.length && !frames.length)
    return [`${where} needs an image with alt text, or an iframe of a mock-up page in the repo`]
  return [...imageErrors(images, where, path, root), ...frameErrors(frames, where, path, root)]
}

/** What the checks of the `#ui` section read. */
export interface UiCtx {
  kind: string
  reqIds: string[]
  status: string
  path: string
  root: string
}

export const hasScheme = (href: string) =>
  /^[a-z][a-z0-9+.-]*:/i.test(href) || href.startsWith('//')

export function walkthroughErrors(a: Node, noUi: boolean, ctx: UiCtx): string[] {
  const href = attrText(a, 'href')
  // A walkthrough has screenshots of the built feature, so only a shipped PRD needs the link.
  if (!href)
    return broken([
      [
        ctx.status !== 'shipped' || noUi,
        'the walkthrough link is empty; a shipped PRD links the walkthrough of the built feature',
      ],
    ])
  return hasScheme(href)
    ? broken([
        [HTTPS.test(href), `walkthrough link must be an https URL or a relative link, not ${href}`],
      ])
    : broken([
        [
          linkedFile(href, ctx.path, ctx.root),
          `the walkthrough page ${href} does not exist in the repo`,
        ],
      ])
}

/** The errors of the screen-state names of one screen. */
export function stateNameErrors(s: Node, sid: string, names: string[], kind: string): string[] {
  const unknown = names.filter(n => !DIAGRAM_STATES.includes(n))
  const hasCurrent = names.includes('current')
  return [
    ...unknown.map(n => `${sid} has unknown screen data-state "${n}"`),
    ...broken([
      [names.includes('proposed'), `${sid} needs a proposed screen-state`],
      [
        kind !== 'greenfield' || !hasCurrent,
        `${sid} has a before (current) state, but greenfield screens are proposed only`,
      ],
      [
        kind !== 'standard' || hasCurrent || 'data-new' in s.attrs,
        `${sid} needs a before (current) state, or data-new if the screen is new`,
      ],
    ]),
  ]
}

export function screenErrors(s: Node, ctx: UiCtx): string[] {
  const sid = s.attrs.id || '(screen without id)'
  const states = s
    .findAll('div', 'screen-state')
    .map(el => ({ el, name: el.attrs['data-state'] ?? '' }))
  const names = states.map(st => st.name)
  const where = 'where the screen is in the product and how people get to it'
  return [
    ...broken([
      [s.attrs.id, 'a figure.screen has no id'],
      [s.attrs['data-title'], `${sid} has no data-title`],
    ]),
    ...stateNameErrors(s, sid, names, ctx.kind),
    ...broken([[attrText(s, 'data-where'), `${sid} needs data-where: ${where}`]]),
    ...states.flatMap(({ el, name }) => checkShot(el, `${sid} ${name} state`, ctx.path, ctx.root)),
    ...unknownReqErrors(s, sid, ctx.reqIds),
  ]
}

/** The example of a prior-art card: an image or a mock-up page. */
function priorShotErrors(pr: Node, who: string, ctx: UiCtx): string[] {
  if (pr.findAll('img').length || pr.findAll('iframe').length)
    return checkShot(pr, who, ctx.path, ctx.root)
  return [
    `${who} needs an example to look at: an image with alt text or an iframe of a mock-up page`,
  ]
}

export function priorErrors(pr: Node, ctx: UiCtx): string[] {
  const names = pr.findAll('h3').map(h => h.text().trim())
  const name = names.find(Boolean) ?? ''
  const who = `prior art "${name}"`
  const sources = pr.findAll('a', 'source').map(a => a.attrs.href ?? '')
  return [
    ...broken([[name, 'an article.prior has no product name (h3)']]),
    ...priorShotErrors(pr, who, ctx),
    ...broken([
      [
        ['competitor', 'standard'].includes(pr.attrs['data-kind'] ?? ''),
        `${who} needs data-kind competitor or standard: cite a product or a known UX standard`,
      ],
      [
        sources.some(href => /^https?:\/\//.test(href)),
        `${who} needs a source: <a class="source" href="https://…"> to the thing that it describes`,
      ],
    ]),
  ]
}

/** Screens as images or mock-up pages, a walkthrough link, and prior art with a source. */
export function checkUi(doc: Node, ctx: UiCtx): string[] {
  const sec = sectionOf(doc, 'ui')
  if (!sec) return []
  const screens = sec.findAll('figure', 'screen')
  const walkthroughs = sec.findAll('a', 'walkthrough')
  const priors = sec.findAll('article', 'prior')
  const noUi = sec.findAll(undefined, 'no-ui').length > 0
  return [
    ...broken([
      [
        screens.length || noUi,
        '#ui has no screens; add a figure.screen, or a <p class="no-ui"> that says why no screen changes',
      ],
      [walkthroughs.length || noUi, '#ui needs a walkthrough link (<a class="walkthrough">)'],
    ]),
    ...walkthroughs.flatMap(a => walkthroughErrors(a, noUi, ctx)),
    ...screens.flatMap(s => screenErrors(s, ctx)),
    ...broken([[priors.length, '#ui needs prior art: at least one article.prior']]),
    ...priors.flatMap(pr => priorErrors(pr, ctx)),
  ]
}
