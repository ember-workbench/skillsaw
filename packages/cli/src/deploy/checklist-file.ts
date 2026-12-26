// Reads a release checklist file (skills/release-checklist/reference/checklist-format.md) as the
// items of a deploy: "Before the release" joins the deploy checklist, "The release" gives ask
// steps, and "After the release" joins the release checklist.
import type { Item } from './plan'

export interface ChecklistFile {
  app?: string
  paths: string[]
  deploy: Item[]
  steps: Item[]
  release: Item[]
}

const SECTIONS: Record<string, keyof Pick<ChecklistFile, 'deploy' | 'steps' | 'release'>> = {
  'before the release': 'deploy',
  'the release': 'steps',
  'after the release': 'release',
}

const unquote = (s: string) => s.trim().replace(/^(['"])(.*)\1$/, '$2')

interface FrontMatter {
  fields: Record<string, string>
  paths: string[]
}

/** The keys of the front matter: `app`, `owner`, and the list `paths`. */
function readFields(lines: string[]): FrontMatter {
  const out: FrontMatter = { fields: {}, paths: [] }
  let list: string | undefined
  for (const line of lines) {
    const item = /^\s+-\s+(.+)$/.exec(line)
    if (item && list === 'paths') {
      out.paths.push(unquote(item[1]!))
      continue
    }
    const field = /^([\w-]+):\s*(.*)$/.exec(line)
    if (!field) continue
    list = field[2] ? undefined : field[1]
    if (field[2]) out.fields[field[1]!] = unquote(field[2])
  }
  return out
}

/** The front matter, and the text after it. */
function frontMatter(text: string): FrontMatter & { body: string } {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(text)
  if (!m) return { fields: {}, paths: [], body: text }
  return { ...readFields(m[1]!.split(/\r?\n/)), body: text.slice(m[0].length) }
}

/** An id from the first six words of the text, in kebab-case. */
function slug(text: string): string {
  const words = text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(' ')
    .filter(Boolean)
  return words.slice(0, 6).join('-') || 'item'
}

/** The placeholders of the format, as the variables of a deploy. */
const asVars = (cmd: string) =>
  cmd.replace(/<(sha|short|tag|version|branch|repo)>/g, (_, name: string) => `{${name}}`)

/** The parts of an item line: the text, `**Blocking.**`, `Check:` and `Only when:`. */
function readLine(line: string) {
  let text = line.trim()
  const blocking = /^\*\*Blocking\.\*\*\s*/.test(text)
  text = text.replace(/^\*\*Blocking\.\*\*\s*/, '')
  const marks = [...text.matchAll(/\s*\b(Check|Only when):\s*/g)]
  const main = (marks.length ? text.slice(0, marks[0]!.index) : text).trim()
  const parts: Record<string, string> = {}
  marks.forEach((m, i) => {
    const end = i + 1 < marks.length ? marks[i + 1]!.index : text.length
    parts[m[1]!] = text.slice(m.index! + m[0].length, end).trim()
  })
  return { main, blocking, check: parts.Check, onlyWhen: parts['Only when']?.replace(/\.$/, '') }
}

/** The command of a check: a text in backticks with arguments. A file, a page or plain words go to a person. */
function commandOf(check: string | undefined): string | undefined {
  const command = /^`([^`]+)`\.?$/.exec(check ?? '')?.[1]?.trim()
  return command && /\s/.test(command) ? asVars(command) : undefined
}

function toItem(line: string, stage: 'deploy' | 'steps' | 'release'): Omit<Item, 'id'> {
  const { main, check, onlyWhen, ...marks } = readLine(line)
  // A step that is not done stops the deploy. After the release, each item counts for Done.
  const blocking = stage === 'deploy' ? marks.blocking : true
  const run = commandOf(check)
  if (run && !onlyWhen) return { title: main, run, blocking }
  const question = check ? `${main} Check: ${check}` : main
  const ask = onlyWhen ? `Only when ${onlyWhen}: ${question}` : question
  return { title: main, ask, blocking }
}

/** The slug of the title, with -2, -3 and so on after a slug that an item has. */
function freeId(title: string, items: Item[]): string {
  const base = slug(title)
  const taken = new Set(items.map(i => i.id))
  let id = base
  for (let n = 2; taken.has(id); n++) id = `${base}-${n}`
  return id
}

/** Reads a release checklist file. `file` names it in the ids of no item; it is for errors. */
export function parseChecklistFile(text: string, _file: string): ChecklistFile {
  const { fields, paths, body } = frontMatter(text)
  const out: ChecklistFile = { app: fields.app, paths, deploy: [], steps: [], release: [] }
  let stage: 'deploy' | 'steps' | 'release' | undefined
  for (const line of body.split(/\r?\n/)) {
    const heading = /^##\s+(.+?)\s*$/.exec(line)
    if (heading) {
      stage = SECTIONS[heading[1]!.toLowerCase()]
      continue
    }
    const item = /^\s*-\s+\[[ xX]\]\s+(.+)$/.exec(line)
    if (!item || !stage) continue
    const fields = toItem(item[1]!, stage)
    out[stage].push({ id: freeId(fields.title, out[stage]), ...fields })
  }
  return out
}
