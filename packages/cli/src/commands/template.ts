import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { parseArgs } from '../core/args'
import { UsageError, type Command } from '../core/command'
import {
  defaultTemplate,
  parseTemplate,
  TEMPLATE_DIR,
  TEMPLATE_KINDS,
  type TemplateKind,
} from '../template/template'

const USAGE = `skillsaw template <action> <kind>

  A template gives the sections and the interview of one kind of page. The team edits it in the
  doc target (a Notion page or a Linear document template). The repo keeps a copy in
  ${TEMPLATE_DIR}/<kind>.md. With no doc target for templates, the copy is the template.

  default <kind>        Print the default template of the kind, as Markdown.
  save <kind>           Read the Markdown of the template from the standard input, check it, and
                        write the copy. Print each section that is new or gone. A template with
                        a problem is not written: exit code 1.
  show <kind> [--json]  Print the sections of the copy: the id, the title, the agent block and
                        the spots of each one, the block of the page, and the necessary sections
                        that the template does not have (kept). With no copy, print null.

  <kind> is one of: ${TEMPLATE_KINDS.join(', ')}.

  In a template, a heading 2 is one section, and "(optional)" in the heading lets the interview
  skip it. A [spot] holds example text in the form of the answer. An <agent> block holds
  instructions for the interview, one on each line: Read:, Ask:, Options: a | b, Skip when:,
  Follow-up:, Write:. A block before the first heading 2 applies to all the interview.`

function kindOf(value: string | undefined): TemplateKind {
  if (!(TEMPLATE_KINDS as readonly string[]).includes(value ?? ''))
    throw new UsageError(`the kind must be one of: ${TEMPLATE_KINDS.join(', ')}`)
  return value as TemplateKind
}

export const command: Command = {
  name: 'template',
  summary: 'The template of a kind of page: template default|save|show <kind>',
  usage: USAGE,
  run(argv, io) {
    const args = parseArgs(argv, { booleans: ['json'] })
    const [action, name] = args.positionals
    if (action !== 'default' && action !== 'save' && action !== 'show')
      throw new UsageError('use `template default`, `template save` or `template show`')
    const kind = kindOf(name)
    const rel = `${TEMPLATE_DIR}/${kind}.md`
    const file = join(io.cwd, rel)
    const old = existsSync(file) ? parseTemplate(readFileSync(file, 'utf8'), kind) : undefined

    if (action === 'default') {
      io.out(defaultTemplate(kind).trimEnd())
      return 0
    }
    if (action === 'show') {
      if (!old) io.err(`no template for ${kind}: the skill uses its question bank`)
      if (args.flags.json === true || !old) io.out(JSON.stringify(old ?? null, null, 2))
      else
        for (const s of old.sections)
          io.out(`${s.id}  ${s.title}  questions: ${s.agent?.questions.length ?? 0}`)
      return 0
    }
    const text = io.stdin?.() ?? ''
    if (!text.trim())
      throw new UsageError('template save reads the Markdown from the standard input')
    const now = parseTemplate(text, kind)
    if (now.problems.length) {
      for (const p of now.problems) io.err(p)
      return 1
    }
    const titles = (t: typeof old) => new Map((t?.sections ?? []).map(s => [s.id, s.title]))
    const [before, after] = [titles(old), titles(now)]
    if (old) {
      for (const [id, title] of after) if (!before.has(id)) io.out(`new section: ${title}`)
      for (const [id, title] of before) if (!after.has(id)) io.out(`removed section: ${title}`)
    }
    mkdirSync(join(io.cwd, TEMPLATE_DIR), { recursive: true })
    writeFileSync(file, text)
    io.out(`wrote ${rel}`)
    return 0
  },
}
