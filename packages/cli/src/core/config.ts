import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { isAbsolute, join, normalize } from 'node:path'
import { UsageError } from './command'
import { KINDS, type Kind } from './kinds'

/** The look of each artifact: the name, logo, signal colour and fonts of the host repo. */
export interface Livery {
  /** The project name. It shows in the brand bar when there is no logo, and next to the logo. */
  name: string
  /** Path of an SVG or PNG logo, relative to the repo root. Empty for none. */
  logo: string
  /** The signal colour on a light page, as #rrggbb. */
  accent: string
  /** The signal colour on a dark page. Empty: the build makes it from `accent`. */
  accentDark: string
  fontSans: string
  fontSerif: string
  fontMono: string
  /** A stylesheet URL for web fonts (https only). Empty for system fonts. */
  fontsUrl: string
}

export const DEFAULT_LIVERY: Livery = {
  name: '',
  logo: '',
  accent: '#475569',
  accentDark: '',
  fontSans: '-apple-system, "Segoe UI", system-ui, sans-serif',
  fontSerif: '"Iowan Old Style", Georgia, serif',
  fontMono: 'ui-monospace, "SF Mono", Menlo, monospace',
  fontsUrl: '',
}

/** The design system of the host app. The mock-ups of the skills use it; the livery does not. */
export interface Design {
  /** The name of the design system. */
  system: string
  /** Repo paths of the CSS files with the tokens (variables), in order. */
  tokens: string[]
  /** The component catalog: an https URL or a repo path. Empty for none. */
  components: string
  /** Repo paths of the design rule files. */
  rules: string[]
  /** A stylesheet URL for web fonts (https only). Empty for none. */
  fontsUrl: string
  /** Repo path of the HTML shell of the app, with one `<!-- skillsaw:content -->`. Empty for none. */
  chrome: string
  /** The claude.ai link of the design system. Empty for none. */
  claude: string
}

export const DEFAULT_DESIGN: Design = {
  system: '',
  tokens: [],
  components: '',
  rules: [],
  fontsUrl: '',
  chrome: '',
  claude: '',
}

export interface Config {
  /** True when `.skillsaw/config.json` is there. */
  exists: boolean
  livery: Livery
  /** The design section, with empty values for the absent keys. `raw.design` tells if it is there. */
  design: Design
  /** The folder of each artifact type, relative to the repo root. */
  docs: Record<Kind, string>
  /**
   * Where each folder comes from: the `docs` key of the kind (`config`), the folder of the other
   * kinds in the `docs` section (`parent`), or the default `docs/<kind>` (`default`).
   */
  docsSource: Record<Kind, DocsSource>
  /**
   * The folder of the knowledge base page and tree.json (`docs.tree`). It is not a kind. Default:
   * the common parent of the kind folders, or `docs` when they have none.
   */
  tree: string
  treeSource: DocsSource
  /** Where the pages of the repo go (`publish.target`). Default: `claude`. */
  target: DocTarget
  /** The parent page, the project or the team of the target that gets a new page (`publish.place`), or ''. */
  place: string
  /** The link of the template of each kind in the doc target (`publish.templates`). */
  templates: Record<string, string>
  /** The file as it is, for the sections that one command owns (`quality`, `walkthrough`, `polish`). */
  raw: Record<string, unknown>
}

export type DocsSource = 'config' | 'parent' | 'default'

/** The places that can receive the pages of a repo. A repo has one. `claude` is claude.ai. */
export const DOC_TARGETS = ['claude', 'lumberyard', 'notion', 'linear'] as const
export type DocTarget = (typeof DOC_TARGETS)[number]
/** The kinds of page that can have a template. `template/template.ts` has the same list. */
const TEMPLATE_KINDS = ['idea', 'prd', 'adr', 'one-pager', 'bug']

export const CONFIG_PATH = '.skillsaw/config.json'
const HEX = /^#[0-9a-fA-F]{6}$/
const FONT = /^[\w\s"',.-]+$/
const HTTPS_URL = /^https:\/\/[\w.-]+\/[\w\-./?=&:;,+@%~]*$/

function fail(key: string, why: string): never {
  throw new UsageError(`${CONFIG_PATH}: ${key} ${why}`)
}

function checkLivery(l: Livery): Livery {
  if (!HEX.test(l.accent)) fail('livery.accent', 'must be a colour such as #e11d48')
  if (l.accentDark && !HEX.test(l.accentDark))
    fail('livery.accentDark', 'must be a colour such as #fb7185')
  for (const key of ['fontSans', 'fontSerif', 'fontMono'] as const) {
    if (!FONT.test(l[key])) fail(`livery.${key}`, 'must be a list of font names')
  }
  if (l.fontsUrl && !HTTPS_URL.test(l.fontsUrl)) {
    fail('livery.fontsUrl', 'must be an https URL')
  }
  if (l.logo) checkInside('livery.logo', l.logo)
  return l
}

/** A repo path that ends with `ext`. */
function checkFile(key: string, path: string, ext: string): string {
  if (!path.toLowerCase().endsWith(ext)) fail(key, `must be a ${ext} file`)
  return checkInside(key, path)
}

/** Checks the form of the design section. `design set` and the mock-ups check that the files exist. */
export function checkDesign(value: unknown): Design {
  if (value === undefined) return { ...DEFAULT_DESIGN }
  if (typeof value !== 'object' || value === null || Array.isArray(value))
    fail('design', 'must be an object')
  const d = { ...DEFAULT_DESIGN, ...value } as Record<keyof Design, unknown>
  const text = (key: keyof Design): string => {
    if (typeof d[key] !== 'string') fail(`design.${key}`, 'must be text')
    return d[key]
  }
  const paths = (key: 'tokens' | 'rules', ext: string): string[] => {
    const v = d[key]
    if (!Array.isArray(v) || !v.every(p => typeof p === 'string'))
      fail(`design.${key}`, 'must be a list of paths')
    return v.map((p: string) => checkFile(`design.${key}`, p, ext))
  }
  const components = text('components')
  if (/^https?:/i.test(components)) {
    if (!HTTPS_URL.test(components))
      fail('design.components', 'must be an https URL or a repo path')
  } else if (components) checkInside('design.components', components)
  const fontsUrl = text('fontsUrl')
  if (fontsUrl && !HTTPS_URL.test(fontsUrl)) fail('design.fontsUrl', 'must be an https URL')
  const claude = text('claude')
  if (claude && !/^https:\/\/claude\.ai\/[^\s"'<>]*$/.test(claude))
    fail('design.claude', 'must be a URL that starts with https://claude.ai/')
  const chrome = text('chrome')
  return {
    system: text('system'),
    tokens: paths('tokens', '.css'),
    components,
    rules: paths('rules', ''),
    fontsUrl,
    chrome: chrome && checkFile('design.chrome', chrome, '.html'),
    claude,
  }
}

function checkInside(key: string, path: string): string {
  const clean = normalize(path)
  if (isAbsolute(clean) || clean.startsWith('..')) fail(key, 'must be a path inside the repo')
  return clean
}

function readRaw(root: string): Record<string, unknown> | undefined {
  const file = join(root, CONFIG_PATH)
  if (!existsSync(file)) return undefined
  try {
    const value: unknown = JSON.parse(readFileSync(file, 'utf8'))
    if (typeof value !== 'object' || value === null || Array.isArray(value))
      throw new Error('not an object')
    return value as Record<string, unknown>
  } catch (e) {
    throw new UsageError(`${CONFIG_PATH} is not valid JSON: ${(e as Error).message}`)
  }
}

const strings = (value: unknown): Record<string, string> =>
  Object.fromEntries(
    Object.entries((value ?? {}) as Record<string, unknown>).filter(
      (e): e is [string, string] => typeof e[1] === 'string',
    ),
  )

/** The folder that holds all the given folders, or '' when they have none in common below the root. */
function commonParent(dirs: string[]): string {
  const parents = dirs.map(d => d.split(/[\\/]/).slice(0, -1))
  const first = parents[0] ?? []
  let n = 0
  while (n < first.length && parents.every(p => p[n] === first[n])) n++
  return first.slice(0, n).join('/')
}

/**
 * The folder of each kind. A kind with no key in a `docs` section goes next to the other folders
 * (`skillsaw/adr` gives `skillsaw/design-reviews`), not into `docs/`, which can have another use.
 */
function docsFolders(
  given: Record<string, string>,
): Pick<Config, 'docs' | 'docsSource' | 'tree' | 'treeSource'> {
  const kinds = Object.keys(KINDS) as Kind[]
  const set = kinds.filter(k => given[k]).map(k => checkInside(`docs.${k}`, given[k]!))
  const parent = commonParent(set)
  const pick = (k: Kind): [string, DocsSource] => {
    if (given[k]) return [checkInside(`docs.${k}`, given[k]), 'config']
    const name = KINDS[k].dir.split('/').at(-1)!
    return parent ? [`${parent}/${name}`, 'parent'] : [KINDS[k].dir, 'default']
  }
  const picked = kinds.map(k => [k, pick(k)] as const)
  const common = commonParent(picked.map(([, v]) => v[0]))
  const tree: [string, DocsSource] = given.tree
    ? [checkInside('docs.tree', given.tree), 'config']
    : common
      ? [common, 'parent']
      : ['docs', 'default']
  return {
    docs: Object.fromEntries(picked.map(([k, v]) => [k, v[0]])) as Record<Kind, string>,
    docsSource: Object.fromEntries(picked.map(([k, v]) => [k, v[1]])) as Record<Kind, DocsSource>,
    tree: tree[0],
    treeSource: tree[1],
  }
}

/** Checks the doc target of the `publish` section. Its other keys belong to other commands. */
function docTarget(value: unknown): Pick<Config, 'target' | 'place' | 'templates'> {
  const templates = strings((value as { templates?: unknown } | undefined)?.templates)
  for (const [kind, url] of Object.entries(templates)) {
    if (!TEMPLATE_KINDS.includes(kind))
      fail(`publish.templates.${kind}`, `the kind must be one of: ${TEMPLATE_KINDS.join(', ')}`)
    if (!HTTPS_URL.test(url)) fail(`publish.templates.${kind}`, 'must be an https URL')
  }
  const { target = 'claude', place = '' } = strings(value)
  if (!(DOC_TARGETS as readonly string[]).includes(target))
    fail('publish.target', `must be one of: ${DOC_TARGETS.join(', ')}`)
  if (place && !HTTPS_URL.test(place)) fail('publish.place', 'must be an https URL')
  return { target: target as DocTarget, place, templates }
}

/** Reads `.skillsaw/config.json` of the repo at `root`, with a default for each key that is absent. */
export function loadConfig(root: string): Config {
  const raw = readRaw(root)
  const livery = checkLivery({ ...DEFAULT_LIVERY, ...strings(raw?.livery) })
  return {
    exists: raw !== undefined,
    livery,
    design: checkDesign(raw?.design),
    ...docsFolders(strings(raw?.docs)),
    ...docTarget(raw?.publish),
    raw: raw ?? {},
  }
}

/** The folder of an artifact type, relative to the repo root. */
export function docsDir(config: Config, kind: Kind): string {
  return config.docs[kind]
}

const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null

/** One level of the merge: two objects merge, and any other `value` replaces `old`. */
const mergeValue = (old: unknown, value: unknown) =>
  isObject(value) && !Array.isArray(value) && isObject(old) ? { ...old, ...value } : value

/**
 * Merges `patch` into `.skillsaw/config.json`, one level deep, and keeps all other keys.
 * It checks the result before it writes.
 */
export function saveConfig(root: string, patch: Record<string, unknown>): void {
  const raw = readRaw(root) ?? {}
  for (const [key, value] of Object.entries(patch)) {
    raw[key] = mergeValue(raw[key], value)
  }
  const file = join(root, CONFIG_PATH)
  mkdirSync(join(root, '.skillsaw'), { recursive: true })
  const before = existsSync(file) ? readFileSync(file, 'utf8') : undefined
  writeFileSync(file, JSON.stringify(raw, null, 2) + '\n')
  try {
    loadConfig(root)
  } catch (e) {
    if (before === undefined) rmSync(file)
    else writeFileSync(file, before)
    throw e
  }
}
