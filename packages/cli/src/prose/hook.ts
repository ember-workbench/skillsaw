// The Claude Code PreToolUse hook: it stops a write to an issue tracker, a document tool or GitHub
// (through gh in Bash) when its text is not ASD-STE100. The agent gets the problems and writes the
// text again.
import { loadConfig } from '../core/config'
import { ghTexts } from './gh'
import { formatProblem, lintText } from './prose'

export { ghTexts } from './gh'

// The tools that write text for people: save_issue, create_comment, notion-update-page, and the
// GitHub tools that end in _write (issue_write, pull_request_review_write).
export const WRITE_TOOL =
  /^mcp__.+__(?:(?:[\w-]*[_-])?(?:save|create|update|add|post)[_-]|\w*(?:issue|pull_request|review|comment)\w*_write$)/i
// Mail, chat and calendar tools send messages. They are not in scope.
const MESSAGE_TOOL = /mail|outlook|slack|teams|discord|chat|calendar/i
// A Composio call runs other tools. Only the writes to a tracker or a document tool are in scope.
const COMPOSIO = /COMPOSIO_MULTI_EXECUTE_TOOL$/
const COMPOSIO_WRITE =
  /^(?:LINEAR|GITHUB|GITLAB|JIRA|CONFLUENCE|NOTION|ASANA|CLICKUP|SHORTCUT|TRELLO)_.*(?:CREATE|UPDATE|ADD|POST|SAVE|COMMENT)/i
// The fields that hold text for people. Ids, names and URLs are not in scope.
const TEXT_KEYS = new Set([
  'title',
  'description',
  'body',
  'content',
  'text',
  'comment',
  'summary',
  'message',
])

type Json = unknown

/** Each text field below `value`, at any depth. */
function texts(value: Json, key = ''): string[] {
  if (typeof value === 'string') return TEXT_KEYS.has(key.toLowerCase()) ? [value] : []
  if (Array.isArray(value)) return value.flatMap(v => texts(v, key))
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([k, v]) => texts(v, k))
}

const record = (v: Json): Record<string, Json> =>
  typeof v === 'object' && v !== null && !Array.isArray(v) ? (v as Record<string, Json>) : {}

/** The texts of the tracker writes of a Composio call. */
function composioTexts(input: Json): string[] {
  const { tools } = record(input)
  return (Array.isArray(tools) ? tools : [])
    .map(record)
    .filter(t => COMPOSIO_WRITE.test(String(t.tool_slug ?? '')))
    .flatMap(t => texts(t.arguments))
}

/**
 * The texts that the tool call writes, or none when the tool is not a write. A Bash call writes
 * when it runs `gh pr` or `gh issue` with a title, a body or a body file (relative to `cwd`), or a
 * `gh api` call that writes to a pull request or an issue.
 */
export function writtenTexts(toolName: string, input: Json, cwd = '.'): string[] {
  if (toolName === 'Bash') return ghTexts(String(record(input).command ?? ''), cwd)
  if (COMPOSIO.test(toolName)) return composioTexts(input)
  return WRITE_TOOL.test(toolName) && !MESSAGE_TOOL.test(toolName) ? texts(input) : []
}

/**
 * The answer of the hook to one PreToolUse event: the reason to stop the call, or null.
 * A repo turns the hook off with `"prose": { "hook": false }` in `.skillsaw/config.json`.
 */
export function hookReason(event: string, root: string): string | null {
  const e = record(JSON.parse(event) as Json)
  if (record(loadConfig(root).raw.prose).hook === false) return null
  const cwd = typeof e.cwd === 'string' ? e.cwd : root
  const problems = writtenTexts(String(e.tool_name ?? ''), e.tool_input, cwd).flatMap(t =>
    lintText(t).map(formatProblem),
  )
  if (!problems.length) return null
  return [
    'skillsaw: this text is not ASD-STE100 (rules/simplified-technical-english.md). Write it again, then call the tool again.',
    ...problems.map(p => `  - ${p}`),
  ].join('\n')
}
