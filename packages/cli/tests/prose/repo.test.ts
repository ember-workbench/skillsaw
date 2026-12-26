// The skills and rules show the agent how to write, and the site shows a person what the skills
// write. They must pass the check that they ask for.
import { spawnSync } from 'node:child_process'
import { mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { WRITE_TOOL } from '../../src/prose/hook'
import { formatProblem, lintText } from '../../src/prose/prose'

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
function files(dir: string, ext: string): string[] {
  return readdirSync(dir).flatMap(name => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return files(path, ext)
    return name.endsWith(ext) ? [path] : []
  })
}

const problemsOf = (paths: string[]) =>
  paths.flatMap(file =>
    lintText(readFileSync(file, 'utf8'), file).map(
      p => `${relative(ROOT, file)} ${formatProblem(p)}`,
    ),
  )

describe('the skills, rules and procedures of this repo', () => {
  it('pass prose check', () => {
    expect(
      problemsOf(['skills', 'rules', 'procedures'].flatMap(dir => files(join(ROOT, dir), '.md'))),
    ).toEqual([])
  })

  it('have a Bash hook that runs the prose hook only for a gh command that writes', () => {
    const hooks = JSON.parse(readFileSync(join(ROOT, 'hooks/hooks.json'), 'utf8'))
    const bash = hooks.hooks.PreToolUse.find((h: { matcher: string }) => h.matcher === 'Bash')
    const bin = mkdtempSync(join(tmpdir(), 'skillsaw-bin-'))
    // A fake npx: the test sees if the hook called it, and its exit code passes through.
    writeFileSync(join(bin, 'npx'), '#!/bin/sh\ncat >/dev/null\necho called "$@"\nexit 2\n', {
      mode: 0o755,
    })
    const { CLAUDE_PLUGIN_DATA: _, ...env } = process.env
    const call = (command: string) =>
      spawnSync('sh', ['-c', bash.hooks[0].command], {
        input: JSON.stringify({ tool_name: 'Bash', tool_input: { command } }),
        encoding: 'utf8',
        cwd: bin, // no copy of the CLI at or above this folder
        env: { ...env, PATH: `${bin}:${process.env.PATH}`, CLAUDE_PLUGIN_ROOT: ROOT },
      })
    const gh = call('gh pr create --title T --body B')
    expect([gh.status, gh.stdout.trim()]).toEqual([2, 'called @skillsaw/cli prose hook'])
    const api = call('gh api repos/o/r/pulls/7/comments -f body=B')
    expect([api.status, api.stdout.trim()]).toEqual([2, 'called @skillsaw/cli prose hook'])
    for (const command of ['ls -la', 'gh api user'])
      expect([call(command).status, call(command).stdout], command).toEqual([0, ''])
  })

  it('have a plugin hook that matches the write tools of the prose hook', () => {
    const hooks = JSON.parse(readFileSync(join(ROOT, 'hooks/hooks.json'), 'utf8'))
    const mcp = hooks.hooks.PreToolUse.find((h: { matcher: string }) =>
      h.matcher.startsWith('mcp__'),
    )
    const matcher = new RegExp(`^(?:${mcp.matcher})$`)
    for (const name of [
      'mcp__Linear__save_issue',
      'mcp__Notion__notion-update-page',
      'mcp__github__add_issue_comment',
      'mcp__github__pull_request_review_write',
      'mcp__claude-artifacts__db_write',
      'mcp__Composio__COMPOSIO_MULTI_EXECUTE_TOOL',
      'mcp__Linear__list_issues',
      'Bash',
    ])
      expect(matcher.test(name), name).toBe(
        WRITE_TOOL.test(name) || name.endsWith('COMPOSIO_MULTI_EXECUTE_TOOL'),
      )
  })
})

describe('the site pages', () => {
  it('pass prose check', () => {
    // The pages in site/examples are copies of a real run (scripts/build-site.mjs), so only the sources.
    expect(problemsOf(files(join(ROOT, 'site/_src/pages'), '.html'))).toEqual([])
  })
})
