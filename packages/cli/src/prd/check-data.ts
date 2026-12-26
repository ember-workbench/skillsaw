import { type Node } from '../core/html'
import {
  diagramBodies,
  diagramDiff,
  diagramElements,
  firstKeyword,
  mermaidSources,
  readDetails,
} from './diagrams'
import {
  API_KINDS,
  broken,
  CHANGE_KINDS,
  hasText,
  HTTP_METHODS,
  sectionOf,
  unknownReqErrors,
  words,
  type Rule,
} from './check-base'

export function modelErrors(model: Node | undefined): string[] {
  if (!model) return ['#data-api needs a div.data-model subsection (h3#data-model)']
  return broken([
    [
      model.findAll('figure', 'uml').length || model.findAll('p', 'no-change').length,
      'div.data-model needs a diagram, or p.no-change that says why the data model does not change',
    ],
  ])
}

/** The errors of a class diagram that lists no members for a class. */
export function classMemberErrors(fid: string, sources: Map<string, string>): string[] {
  return [...sources].flatMap(([state, code]) => {
    const { names, bodies } = diagramBodies('classDiagram', code)
    return [...names]
      .filter(n => !bodies.get(n))
      .sort()
      .map(
        name =>
          `${fid} (${state}) class ${name} shows no members or methods; list the ones that matter`,
      )
  })
}

export type Details = Record<string, unknown>

/** The new and changed elements of a diagram: each one needs a `why`. */
function changedElements(kw: string, sources: Map<string, string>, details: Details): string[] {
  const current = sources.get('current')
  const proposed = sources.get('proposed')
  if (current !== undefined && proposed !== undefined) {
    const diff = diagramDiff(kw, current, proposed)
    return [...diff.added, ...diff.changed]
  }
  const [one = ''] = sources.values()
  return [...(diagramElements(one) ?? [])].filter(k => !entryOf(details, k)?.existing).sort()
}

/** The details of one element, when they are an object. */
function entryOf(details: Details, key: string): Record<string, unknown> | undefined {
  const entry = Object.hasOwn(details, key) ? details[key] : undefined
  return typeof entry === 'object' && entry !== null
    ? (entry as Record<string, unknown>)
    : undefined
}

/** The errors of a new or changed element of a diagram that has no `why` in its details. */
export function whyErrors(
  fid: string,
  kw: string,
  sources: Map<string, string>,
  details: Details,
): string[] {
  return changedElements(kw, sources, details)
    .filter(key => {
      const why = entryOf(details, key)?.why
      return !(typeof why === 'string' && why.trim())
    })
    .map(
      key =>
        `${fid} ${key} is new or changed: its uml-details needs a why (why it must exist or change)`,
    )
}

/** The errors of one UML figure, and its layer when it is a class diagram. */
export function umlErrors(fig: Node): { errors: string[]; layer?: string } {
  const fid = fig.attrs.id ?? '(figure)'
  const sources = new Map(
    mermaidSources(fig).map(sc => [sc.attrs['data-state'] ?? 'current', sc.text()]),
  )
  const { details } = readDetails(fig) // checkDiagrams reports bad JSON
  const [first = ''] = sources.values()
  const kw = firstKeyword(first)
  if (kw !== 'erDiagram' && kw !== 'classDiagram') return { errors: [] }
  const why = whyErrors(fid, kw, sources, details)
  return kw === 'erDiagram'
    ? { errors: why }
    : {
        errors: [...classMemberErrors(fid, sources), ...why],
        layer: fig.attrs['data-layer'] ?? '',
      }
}

/** The method and the route of an HTTP endpoint. */
function httpErrors(eid: string, part: (tag: string, cls: string) => string): string[] {
  return broken([
    [
      HTTP_METHODS.includes(part('span', 'method')),
      `${eid}: summary needs span.method, one of ${HTTP_METHODS.join(' ')}`,
    ],
    [
      part('code', 'route').startsWith('/'),
      `${eid}: summary needs code.route with the path, which starts with /`,
    ],
  ])
}

/** The name of a function or a command: it has no method and no route, so its signature names it. */
const signatureErrors = (eid: string, kind: string, signature: string): string[] =>
  broken([
    [signature, `${eid}: the summary of a ${kind} needs code.signature, how a caller writes it`],
  ])

export function summaryErrors(ep: Node, eid: string): string[] {
  const summary = ep.findAll('summary')[0]
  const part = (tag: string, cls: string) =>
    (summary?.findAll(tag, cls) ?? []).map(n => n.text().trim()).join(' ')
  const kind = ep.attrs['data-kind'] ?? 'http'
  const kindOk = API_KINDS.includes(kind)
  return [
    ...broken([
      [kindOk, `${eid}: data-kind must be one of ${API_KINDS.join(', ')} (no data-kind: http)`],
    ]),
    ...(kind === 'http' ? httpErrors(eid, part) : []),
    ...(kindOk && kind !== 'http' ? signatureErrors(eid, kind, part('code', 'signature')) : []),
    ...broken([
      [part('span', 'purpose'), `${eid}: summary needs span.purpose, what it does in a few words`],
    ]),
  ]
}

/** The request and response examples of an endpoint, and the marks of a change. */
export function exampleErrors(ep: Node, eid: string, change: string): string[] {
  if (change !== 'added' && change !== 'changed') return []
  const marks = ep.findAll('ins').length + ep.findAll('del').length
  return broken([
    ...['request', 'response'].map((k): Rule => [
      hasText(ep.findAll('pre', k)),
      `${eid}: needs a pre.${k} example`,
    ]),
    [
      change === 'added' || marks,
      `${eid} is changed: mark the change in the request or response with ins and del`,
    ],
  ])
}

export function endpointErrors(ep: Node, reqIds: string[]): string[] {
  const eid = ep.attrs.id || '(endpoint without id)'
  const change = ep.attrs['data-change'] ?? ''
  return [
    ...summaryErrors(ep, eid),
    ...broken([
      [
        CHANGE_KINDS.includes(change),
        `${eid}: data-change must be one of ${CHANGE_KINDS.join(', ')}`,
      ],
      [words(ep, 'data-reqs').length, `${eid}: name the requirements that need it (data-reqs)`],
    ]),
    ...unknownReqErrors(ep, eid, reqIds),
    ...broken([
      [
        hasText(ep.findAll('div', 'semantics')),
        `${eid}: div.semantics must say who calls it, what it changes, its permissions and its errors`,
      ],
    ]),
    ...exampleErrors(ep, eid, change),
  ]
}

/** True when the page has a UI section with a screen that changes. */
function changesUi(doc: Node): boolean {
  const ui = sectionOf(doc, 'ui')
  return !!ui && !ui.findAll('p', 'no-ui').length
}

/** The errors of the API subsection and the layers of the class diagrams. */
export function apiErrors(doc: Node, api: Node, layers: Set<string>, reqIds: string[]): string[] {
  const endpoints = api.findAll('details', 'endpoint')
  return [
    ...broken([
      [
        endpoints.length || api.findAll('p', 'no-change').length,
        'div.api needs a details.endpoint for each added, changed or removed endpoint, function or command, or p.no-change',
      ],
      [
        !endpoints.length || layers.has('backend'),
        '#data-api changes the API, so it needs a backend class diagram (figure.uml data-layer="backend")',
      ],
      [
        layers.has('frontend') || !changesUi(doc),
        'the UI changes, so #data-api needs a div.frontend with a frontend class diagram (figure.uml data-layer="frontend")',
      ],
    ]),
    ...endpoints.flatMap(ep => endpointErrors(ep, reqIds)),
  ]
}

/** `#data-api`: Data model, API and Frontend subsections. A new or changed entity or class says why. */
export function checkDataApi(doc: Node, reqIds: string[]): string[] {
  const sec = sectionOf(doc, 'data-api')
  if (!sec) return []
  const errors = modelErrors(sec.findAll('div', 'data-model')[0])
  const layers = new Set<string>()
  for (const fig of sec.findAll('figure', 'uml')) {
    const uml = umlErrors(fig)
    errors.push(...uml.errors)
    if (uml.layer !== undefined) layers.add(uml.layer)
  }
  const api = sec.findAll('div', 'api')[0]
  if (!api) return [...errors, '#data-api needs a div.api subsection (h3#api)']
  return [...errors, ...apiErrors(doc, api, layers, reqIds)]
}
