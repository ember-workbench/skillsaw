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

const LIVERY_RULES: [key: keyof Livery, form: RegExp, why: string][] = [
  ['accent', HEX, 'must be a colour such as #e11d48'],
  ['accentDark', HEX, 'must be a colour such as #fb7185'],
  ['fontSans', FONT, 'must be a list of font names'],
  ['fontSerif', FONT, 'must be a list of font names'],
  ['fontMono', FONT, 'must be a list of font names'],
  ['fontsUrl', HTTPS_URL, 'must be an https URL'],
]
/** The keys of the livery that can be empty. */
const OPTIONAL: (keyof Livery)[] = ['accentDark', 'fontsUrl']

function checkLivery(l: Livery): Livery {
  for (const [key, form, why] of LIVERY_RULES) {
    if (!l[key] && OPTIONAL.includes(key)) continue
    if (!form.test(l[key])) fail(`livery.${key}`, why)
  }
  if (l.logo) checkInside('livery.logo', l.logo)
  return l
}

/** A repo path that ends with `ext`. */
function checkFile(key: string, path: string, ext: string): string {
  if (!path.toLowerCase().endsWith(ext)) fail(key, `must be a ${ext} file`)
  return checkInside(key, path)
}

const isObject = (v: unknown): v is object => typeof v === 'object' && v !== null

type DesignKey = keyof Design

function designText(d: Record<DesignKey, unknown>, key: DesignKey): string {
  const value = d[key]
  if (typeof value !== 'string') fail(`design.${key}`, 'must be text')
  return value
}

/** A list of repo paths that end with `ext`. */
function designPaths(d: Record<DesignKey, unknown>, key: 'tokens' | 'rules', ext: string) {
  const value = d[key]
  if (!Array.isArray(value) || !value.every(p => typeof p === 'string'))
    fail(`design.${key}`, 'must be a list of paths')
  return value.map((p: string) => checkFile(`design.${key}`, p, ext))
}

/** The component catalog: an https URL or a repo path, or '' for none. */
function checkComponents(components: string): string {
  if (!/^https?:/i.test(components)) {
    if (components) checkInside('design.components', components)
  } else if (!HTTPS_URL.test(components))
    fail('design.components', 'must be an https URL or a repo path')
  return components
}

/** A URL in the form of `form`, or '' for none. */
function checkUrl(key: string, url: string, form: RegExp, why: string): string {
  if (url && !form.test(url)) fail(key, why)
  return url
}

const CLAUDE_LINK = /^https:\/\/claude\.ai\/[^\s"'<>]*$/

/** Checks the form of the design section. `design set` and the mock-ups check that the files exist. */
export function checkDesign(value: unknown): Design {
  if (value === undefined) return { ...DEFAULT_DESIGN }
  if (!isObject(value) || Array.isArray(value)) fail('design', 'must be an object')
  const d = { ...DEFAULT_DESIGN, ...value } as Record<DesignKey, unknown>
  const text = (key: DesignKey) => designText(d, key)
  const components = checkComponents(text('components'))
  const fontsUrl = checkUrl('design.fontsUrl', text('fontsUrl'), HTTPS_URL, 'must be an https URL')
  const claude = checkUrl(
    'design.claude',
    text('claude'),
    CLAUDE_LINK,
    'must be a URL that starts with https://claude.ai/',
  )
  const chrome = text('chrome')
  return {
    system: text('system'),
    tokens: designPaths(d, 'tokens', '.css'),
    components,
    rules: designPaths(d, 'rules', ''),
    fontsUrl,
    chrome: chrome && checkFile('design.chrome', chrome, '.html'),
    claude,
  }
}

/** `docs/adr/` is the folder `docs/adr`: with the slash, its parent folder is a different one. */
const noSlash = (path: string) => path.replace(/[\\/]+$/, '')

function checkInside(key: string, path: string): string {
  const clean = normalize(path)
  if (isAbsolute(clean) || clean.startsWith('..')) fail(key, 'must be a path inside the repo')
  return noSlash(clean)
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
  inside: (key: string, path: string) => string = checkInside,
): Pick<Config, 'docs' | 'docsSource' | 'tree' | 'treeSource'> {
  const kinds = Object.keys(KINDS) as Kind[]
  const set = kinds.filter(k => given[k]).map(k => inside(`docs.${k}`, given[k]!))
  const parent = commonParent(set)
  const pick = (k: Kind): [string, DocsSource] => {
    if (given[k]) return [inside(`docs.${k}`, given[k]), 'config']
    const name = KINDS[k].dir.split('/').at(-1)!
    return parent ? [`${parent}/${name}`, 'parent'] : [KINDS[k].dir, 'default']
  }
  const picked = kinds.map(k => [k, pick(k)] as const)
  const common = commonParent(picked.map(([, v]) => v[0]))
  const tree: [string, DocsSource] = given.tree
    ? [inside('docs.tree', given.tree), 'config']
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

/**
 * A warning for each folder that an earlier version used and that no command reads now. That version
 * put the other kinds and tree.json into a kind folder that the config gives with a slash at its end.
 */
export function movedFolders(root: string): string[] {
  const given = strings(readRaw(root)?.docs)
  const now = docsFolders(given)
  const before = docsFolders(given, (_, path) => normalize(path))
  const warning = (key: string, from: string, file: string, to: string): string[] =>
    noSlash(from) === to || !existsSync(join(root, file))
      ? []
      : [
          `${file} is not read: the ${key} folder is ${to} now. Move it, or run \`skillsaw docs set --${key} ${from}\``,
        ]
  return [
    ...Object.entries(now.docs).flatMap(([kind, to]) => {
      const from = before.docs[kind as Kind]
      return warning(kind, from, from, to)
    }),
    ...warning('tree', before.tree, `${before.tree}/tree.json`, now.tree),
  ]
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
