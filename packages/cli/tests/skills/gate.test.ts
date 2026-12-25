import { execFileSync, spawnSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { main } from '../../src/cli'

const RULE = {
  skill: 'build-component',
  files: ['src/components/**/*.tsx'],
  ignore: ['**/*.test.tsx'],
}
const NEW = 'src/components/StarRating.tsx'

function repo(config: unknown = { skills: { require: [RULE] } }): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-gate-'))
  execFileSync('git', ['init', '-q', root])
  mkdirSync(join(root, '.skillsaw'))
  mkdirSync(join(root, 'src/components'), { recursive: true })
  writeFileSync(join(root, 'src/components/Button.tsx'), 'x\n')
  writeFileSync(
    join(root, '.skillsaw/config.json'),
    typeof config === 'string' ? config : JSON.stringify(config),
  )
  execFileSync('git', ['-C', root, 'add', '-A'])
  return root
}

async function cli(argv: string[], cwd: string, stdin = '') {
  const out: string[] = []
  const err: string[] = []
  const code = await main(argv, {
    cwd,
    out: l => out.push(l),
    err: l => err.push(l),
    stdin: () => stdin,
  })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

/** One Claude Code session in the repo at `root`. `cwd` is the folder that the session runs in. */
function session(root: string, cwd = root) {
  const session_id = randomUUID()
  const send = async (event: object) => {
    const r = await cli(['skills', 'hook'], cwd, JSON.stringify({ session_id, cwd, ...event }))
    expect(r.code).toBe(0) // exit code 2 stops the call with no reason that the agent can use
    expect(r.err).toBe('')
    return r.out
  }
  return {
    send,
    async write(file: string, more: object = {}) {
      const tool_input = { file_path: join(root, file), content: 'x' }
      const out = await send({
        hook_event_name: 'PreToolUse',
        tool_name: 'Write',
        tool_input,
        ...more,
      })
      if (!out) return ''
      const answer = JSON.parse(out).hookSpecificOutput
      expect(answer).toMatchObject({ hookEventName: 'PreToolUse', permissionDecision: 'deny' })
      return answer.permissionDecisionReason as string
    },
    opened: (skill: string, more: object = {}) =>
      send({
        hook_event_name: 'PostToolUse',
        tool_name: 'Skill',
        tool_input: { skill },
        ...more,
      }),
  }
}

describe('the skill gate', () => {
  afterEach(() => vi.unstubAllEnvs())

  it('stops a new file until the agent opens the skill', async () => {
    const s = session(repo())
    const reason = await s.write(NEW)
    expect(reason).toContain(NEW)
    expect(reason).toContain('`build-component`')
    expect(reason).toContain('skills.require')
    expect(reason).toContain('If the skill is not available, stop and tell the user')
    expect(await s.write(NEW)).not.toBe('') // a second try is not sufficient
    expect(await s.opened('skillsaw:build-component')).toBe('')
    expect(await s.write(NEW)).toBe('')
  })

  it('gives the path of the skill file for an agent with no Skill tool', async () => {
    const root = repo()
    const plugin = mkdtempSync(join(tmpdir(), 'skillsaw-plugin-'))
    const add = (dir: string) => {
      mkdirSync(join(dir, 'build-component'), { recursive: true })
      writeFileSync(join(dir, 'build-component/SKILL.md'), 'x')
      return join(dir, 'build-component/SKILL.md')
    }
    vi.stubEnv('CLAUDE_PLUGIN_ROOT', plugin)
    expect(await session(root).write(NEW)).not.toContain('SKILL.md')
    const inPlugin = add(join(plugin, 'skills'))
    expect(await session(root).write(NEW)).toContain(`read ${inPlugin}`)
    add(join(root, '.claude/skills')) // the skill of the repo wins
    expect(await session(root).write(NEW)).toMatch(/read \S+\/\.claude\/skills\/build-component/)
  })

  it('does not open for a different skill', async () => {
    const s = session(repo())
    await s.opened('skillsaw:build-backend')
    expect(await s.write(NEW)).not.toBe('')
  })

  it.each([
    ['a file that is there', 'src/components/Button.tsx'],
    ['a file that no rule names', 'src/pages/Book.tsx'],
    ['an ignored file', 'src/components/StarRating.test.tsx'],
  ])('permits %s', async (_, file) => {
    expect(await session(repo()).write(file)).toBe('')
  })

  it.each([
    ['no config', {}],
    ['an empty list', { skills: { require: [] } }],
  ])('permits each file with %s', async (_, config) => {
    expect(await session(repo(config)).write(NEW)).toBe('')
  })

  it('opens for a skill that the user types', async () => {
    const s = session(repo())
    const typed = {
      hook_event_name: 'UserPromptExpansion',
      command_name: 'skillsaw:build-component',
    }
    expect(await s.send(typed)).toBe('')
    expect(await s.write(NEW)).toBe('')
  })

  it('opens for an agent with no Skill tool that reads the file of the skill', async () => {
    const s = session(repo())
    const read = (file_path: string) =>
      s.send({ hook_event_name: 'PostToolUse', tool_name: 'Read', tool_input: { file_path } })
    await read('/plugins/skillsaw/skills/build-component/reference/x.md')
    expect(await s.write(NEW)).not.toBe('')
    await read('/plugins/skillsaw/skills/build-component/SKILL.md')
    expect(await s.write(NEW)).toBe('')
  })

  it('asks each agent and each session on its own', async () => {
    const root = repo()
    const s = session(root)
    await s.opened('build-component')
    expect(await s.write(NEW, { agent_id: 'a1' })).not.toBe('')
    await s.opened('build-component', { agent_id: 'a1' })
    expect(await s.write(NEW, { agent_id: 'a1' })).toBe('')
    expect(await s.write(NEW, { agent_id: 'a2' })).not.toBe('')
    expect(await session(root).write(NEW)).not.toBe('')
  })

  it('compares the plugin names only when both names have one', async () => {
    const s = session(repo({ skills: { require: [{ ...RULE, skill: 'acme:build-component' }] } }))
    await s.opened('skillsaw:build-component')
    expect(await s.write(NEW)).not.toBe('')
    await s.opened('build-component')
    expect(await s.write(NEW)).toBe('')
  })

  it.each(['/build-component', '/skillsaw:build-component'])(
    'reads the rule %s as a skill name',
    async skill => {
      const s = session(repo({ skills: { require: [{ ...RULE, skill }] } }))
      expect(await s.write(NEW)).not.toBe('')
      await s.opened('skillsaw:build-component')
      expect(await s.write(NEW)).toBe('')
    },
  )

  it('gives no path for a skill of a different plugin', async () => {
    const plugin = mkdtempSync(join(tmpdir(), 'skillsaw-plugin-'))
    mkdirSync(join(plugin, 'skills/build-component'), { recursive: true })
    writeFileSync(join(plugin, 'skills/build-component/SKILL.md'), 'x')
    vi.stubEnv('CLAUDE_PLUGIN_ROOT', plugin)
    const reason = (skill: string) =>
      session(repo({ skills: { require: [{ ...RULE, skill }] } })).write(NEW)
    expect(await reason('acme:build-component')).not.toContain('SKILL.md')
    expect(await reason('skillsaw:build-component')).toContain('SKILL.md')
  })

  it('permits the write and warns when it cannot record a skill', async () => {
    const root = repo()
    const s = session(root)
    const file = join(mkdtempSync(join(tmpdir(), 'skillsaw-tmp-')), 'file')
    writeFileSync(file, 'x')
    vi.stubEnv('TMPDIR', file) // not a folder, so the gate cannot write in it
    const warning = { systemMessage: expect.stringContaining('the skill gate did not run') }
    expect(JSON.parse(await s.opened('build-component'))).toEqual(warning)
    const tool_input = { file_path: join(root, NEW) }
    const out = await s.send({ hook_event_name: 'PreToolUse', tool_name: 'Write', tool_input })
    expect(JSON.parse(out)).toEqual(warning)
  })

  it('works when a different part of the config is wrong', async () => {
    const s = session(repo({ livery: { accent: 'red' }, skills: { require: [RULE] } }))
    expect(await s.write(NEW)).not.toBe('')
  })

  it('matches a name in each script, composed or not', async () => {
    const rule = { ...RULE, files: ['src/Caf\u00e9/*.tsx', 'src/\u738b\u4f1f/*.tsx'] }
    const s = session(repo({ skills: { require: [rule] } }))
    expect(await s.write('src/Cafe\u0301/A.tsx')).not.toBe('')
    expect(await s.write('src/\u738b\u4f1f/A.tsx')).not.toBe('')
  })

  it('names each skill that is missing', async () => {
    const second = { skill: 'design', files: ['src/**'] }
    const s = session(repo({ skills: { require: [RULE, second] } }))
    expect(await s.write(NEW)).toMatch(/`build-component`.*`design`/)
    await s.opened('build-component')
    expect(await s.write(NEW)).not.toContain('`build-component`')
  })

  it('uses the config of the repo of the file, in a folder that is not there yet', async () => {
    const elsewhere = mkdtempSync(join(tmpdir(), 'skillsaw-else-'))
    const s = session(repo(), elsewhere)
    expect(await s.write('src/components/rating/deep/Star.tsx')).not.toBe('')
  })

  it('sees a repo through a symbolic link', async () => {
    const link = join(mkdtempSync(join(tmpdir(), 'skillsaw-link-')), 'repo')
    symlinkSync(repo(), link)
    expect(await session(link).write(NEW)).not.toBe('')
  })

  it.each([
    ['text that is not JSON', '{'],
    ['a rule with no files', { skills: { require: [{ skill: 'x' }] } }],
    ['a rule with no skill', { skills: { require: [{ files: ['**'] }] } }],
    ['a list that is not a list', { skills: { require: 'x' } }],
    ['a name that is not a skill name', { skills: { require: [{ ...RULE, skill: 'a b' }] } }],
    ['the rules in the wrong place', { skills: [RULE] }],
    ['an unknown key', { skills: { requires: [RULE] } }],
    ['an unknown key in a rule', { skills: { require: [{ ...RULE, ignores: [] }] } }],
  ])('permits the write and warns the user for a config with %s', async (_, config) => {
    const root = repo(config)
    const file_path = join(root, NEW)
    const out = await session(root).send({
      hook_event_name: 'PreToolUse',
      tool_name: 'Write',
      tool_input: { file_path },
    })
    const answer = JSON.parse(out)
    expect(Object.keys(answer)).toEqual(['systemMessage'])
    expect(answer.systemMessage).toContain('.skillsaw/config.json')
  })

  it.each(['', '{', '[]', '{"hook_event_name":"PreToolUse"}'])(
    'permits the call for the event %j',
    async event => {
      expect(await cli(['skills', 'hook'], repo(), event)).toEqual({ code: 0, out: '', err: '' })
    },
  )
})

describe('skills show', () => {
  it('prints each rule with the number of files that it matches now', async () => {
    const r = await cli(['skills', 'show'], repo())
    expect(r.code).toBe(0)
    expect(r.out).toContain('build-component')
    expect(r.out).toContain('1 file')
  })

  it('warns for a rule that matches no file', async () => {
    const rule = { skill: 'x', files: ['app/{a,b}/*.tsx'] }
    const r = await cli(['skills', 'show'], repo({ skills: { require: [rule] } }))
    expect(r.out).toContain('0 files')
    expect(r.out).toContain('Make sure that the globs are correct')
  })

  it('warns for a skill that is not in a skills folder', async () => {
    const root = repo()
    expect((await cli(['skills', 'show'], root)).out).toContain('Make sure that the name is correct')
    mkdirSync(join(root, '.claude/skills/build-component'), { recursive: true })
    writeFileSync(join(root, '.claude/skills/build-component/SKILL.md'), 'x')
    expect((await cli(['skills', 'show'], root)).out).not.toContain('Make sure')
  })

  it('has exit code 1 with no rule, and 2 for a bad rule', async () => {
    expect((await cli(['skills', 'show'], repo({}))).code).toBe(1)
    expect((await cli(['skills', 'show'], repo({ skills: { require: [{}] } }))).code).toBe(2)
  })
})

describe('the plugin hooks of the gate', () => {
  const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../../../..')
  type Hook = { matcher?: string; hooks: { command: string; async?: boolean }[] }
  const { hooks } = JSON.parse(readFileSync(join(ROOT, 'hooks/hooks.json'), 'utf8')) as {
    hooks: Record<string, Hook[]>
  }
  const gateOf = (event: string, tool = '') =>
    hooks[event]!.filter(h => new RegExp(`^(?:${h.matcher ?? '.*'})$`).test(tool))
      .flatMap(h => h.hooks)
      .filter(h => /skill-gate|skills hook/.test(h.command))

  /** A fake npx: it writes its call to a file, prints `out` and gives the exit code. */
  function fakeNpx(code: number, out = '') {
    const bin = mkdtempSync(join(tmpdir(), 'skillsaw-bin-'))
    const log = join(bin, 'log')
    const script = `#!/bin/sh\necho "$* $(cat)" >> '${log}'\nprintf '%s' '${out}'\nexit ${code}\n`
    writeFileSync(join(bin, 'npx'), script, { mode: 0o755 })
    return (command: string, event: object, cwd = bin) => {
      writeFileSync(log, '')
      const r = spawnSync('sh', ['-c', command], {
        input: JSON.stringify(event),
        encoding: 'utf8',
        cwd,
        env: { ...process.env, CLAUDE_PLUGIN_ROOT: ROOT, PATH: `${bin}:${process.env.PATH}` },
      })
      const called = readFileSync(log, 'utf8').startsWith('@skillsaw/cli skills hook {')
      return { status: r.status, called, out: r.stdout }
    }
  }
  const NOT_CALLED = { status: 0, called: false, out: '' }
  const write = (root: string, file: string) => ({
    tool_name: 'Write',
    tool_input: { file_path: join(root, file), content: '"file_path":"/x"' },
  })

  it.each(['Write', 'Edit', 'MultiEdit'])('check a %s of a new file only', tool => {
    const [hook, ...rest] = gateOf('PreToolUse', tool)
    expect(rest).toEqual([])
    expect(hook!.async).toBeUndefined() // a hook in the background cannot stop the call
    const call = fakeNpx(0, '{"deny":1}')
    const root = repo()
    writeFileSync(join(root, 'an old file.tsx'), 'x')
    for (const file of ['a new file.tsx', 'no/folder/yet.tsx', 'say "hi".tsx', '\u738b\u4f1f.tsx'])
      expect(call(hook!.command, write(root, file)), file).toEqual({
        status: 0,
        called: true,
        out: '{"deny":1}',
      })
    // A path of Windows, with each separator as `\\\\` in the JSON.
    const windows = write(root, NEW)
    windows.tool_input.file_path = windows.tool_input.file_path.replaceAll('/', '\\')
    expect(call(hook!.command, windows).called).toBe(true)
    for (const file of ['an old file.tsx', 'src/components/Button.tsx'])
      expect(call(hook!.command, write(root, file)), file).toEqual(NOT_CALLED)
  })

  it('do not start the CLI for a new file when no config above it has rules', () => {
    const [hook] = gateOf('PreToolUse', 'Write')
    const call = fakeNpx(0)
    expect(call(hook!.command, write(repo({ docs: {} }), NEW))).toEqual(NOT_CALLED)
    expect(call(hook!.command, write(mkdtempSync(join(tmpdir(), 'no-')), 'a.ts'))).toEqual(
      NOT_CALLED,
    )
    // A folder of the repo can have its own config. The rules of the root still apply.
    const root = repo()
    mkdirSync(join(root, 'src/.skillsaw'))
    writeFileSync(join(root, 'src/.skillsaw/config.json'), '{}')
    expect(call(hook!.command, write(root, NEW)).called).toBe(true)
  })

  it('permit the write and warn the user when the CLI is old or npx fails', () => {
    const [hook] = gateOf('PreToolUse', 'Write')
    const r = fakeNpx(2)(hook!.command, write(repo(), NEW))
    expect(r.status).toBe(0)
    expect(JSON.parse(r.out).systemMessage).toContain('the skill gate did not run')
  })

  it('record a skill, a typed command and a read of a skill file, and never wait', () => {
    const call = fakeNpx(2)
    const skill = '/skills/pr/SKILL.md'
    for (const [event, tool, file, called] of [
      ['PostToolUse', 'Skill', '', true],
      ['UserPromptExpansion', '', '', true],
      ['PostToolUse', 'Read', skill, true],
      ['PostToolUse', 'Read', '/src/a.ts', false],
    ] as const) {
      const [hook] = gateOf(event, tool)
      expect(hook!.async).toBe(true)
      expect(call(hook!.command, { tool_input: { file_path: file } })).toEqual({
        status: 0,
        called,
        out: '',
      })
    }
  })
})
