import { existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import type { IO } from '../../src/core/command'
import { loadConfig } from '../../src/core/config'

const CHROME = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<title>Harbor app</title>
</head>
<body>
<nav class="harbor-nav">Harbor</nav>
<main class="harbor-main"><!-- skillsaw:content --></main>
</body>
</html>
`
const TOKENS = ':root { --harbor-ink: #102030; }\n'

/** A repo with a chrome, a token file and a rule file. `design` is the design section, if any. */
function makeRepo(design?: Record<string, unknown>): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-design-'))
  const files: Record<string, string> = {
    'design/chrome.html': CHROME,
    'app/styles/tokens.css': TOKENS,
    'app/styles/type.css': 'body { font: 16px/1.5 "Harbor Sans"; }\n',
    '.claude/rules/ui-kit.md': '# Harbor UI\n',
  }
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true })
    writeFileSync(join(root, path), text)
  }
  if (design) {
    mkdirSync(join(root, '.skillsaw'), { recursive: true })
    writeFileSync(join(root, '.skillsaw/config.json'), JSON.stringify({ design }))
  }
  return root
}

const HARBOR = {
  system: 'Harbor UI',
  tokens: ['app/styles/tokens.css'],
  chrome: 'design/chrome.html',
  fontsUrl: 'https://fonts.example.com/css?family=Harbor+Sans&display=swap',
}

async function run(root: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const io: IO = { cwd: root, out: l => out.push(l), err: l => err.push(l) }
  const code = await main(argv, io)
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const read = (root: string, path: string) => readFileSync(join(root, path), 'utf8')
const config = (root: string) =>
  JSON.parse(read(root, '.skillsaw/config.json')) as Record<string, Record<string, unknown>>

describe('design config', () => {
  it('gives empty values when the config has no design section', () => {
    expect(loadConfig(makeRepo()).design).toEqual({
      system: '',
      tokens: [],
      components: '',
      rules: [],
      fontsUrl: '',
      chrome: '',
      claude: '',
    })
  })

  it('reads each key of the design section', () => {
    const c = loadConfig(
      makeRepo({
        ...HARBOR,
        components: 'https://storybook.example.com/',
        rules: ['.claude/rules/ui-kit.md'],
        claude: 'https://claude.ai/artifact/abc',
      }),
    )
    expect(c.design.system).toBe('Harbor UI')
    expect(c.design.tokens).toEqual(['app/styles/tokens.css'])
    expect(c.design.rules).toEqual(['.claude/rules/ui-kit.md'])
    expect(c.design.components).toBe('https://storybook.example.com/')
    expect(c.design.claude).toBe('https://claude.ai/artifact/abc')
  })

  it.each([
    [{ tokens: 'app/styles/tokens.css' }, /design\.tokens/],
    [{ tokens: [3] }, /design\.tokens/],
    [{ tokens: ['../out.css'] }, /design\.tokens/],
    [{ tokens: ['app/styles/tokens.scss'] }, /design\.tokens.*\.css/],
    [{ rules: ['/etc/passwd'] }, /design\.rules/],
    [{ chrome: 'design/chrome.txt' }, /design\.chrome.*\.html/],
    [{ chrome: '../chrome.html' }, /design\.chrome/],
    [{ fontsUrl: 'http://fonts.example.com/x' }, /design\.fontsUrl/],
    [{ components: 'http://storybook.example.com/' }, /design\.components/],
    [{ components: '../ui' }, /design\.components/],
    [{ claude: 'https://claude.example.com/x' }, /design\.claude/],
    [{ system: 7 }, /design\.system/],
    [['Harbor'], /design/],
  ])('refuses the bad design section %j', (design, message) => {
    expect(() => loadConfig(makeRepo(design as Record<string, unknown>))).toThrow(message)
  })

  it('accepts a repo path for the component catalog', () => {
    expect(loadConfig(makeRepo({ components: 'docs/ui/' })).design.components).toBe('docs/ui/')
  })
})

describe('design show', () => {
  it('prints the empty values with exit code 1 when the config has no design section', async () => {
    const res = await run(makeRepo(), 'design', 'show')
    expect(res.code).toBe(1)
    expect(JSON.parse(res.out)).toMatchObject({ system: '', tokens: [] })
  })

  it('prints the design section with exit code 0', async () => {
    const res = await run(makeRepo(HARBOR), 'design', 'show')
    expect(res.code).toBe(0)
    expect(JSON.parse(res.out)).toMatchObject({ system: 'Harbor UI', rules: [], claude: '' })
  })
})

describe('design set', () => {
  it('writes each flag into the design section and prints it', async () => {
    const root = makeRepo()
    const res = await run(
      root,
      'design',
      'set',
      '--system',
      'Harbor UI',
      '--tokens',
      'app/styles/tokens.css, app/styles/type.css',
      '--components',
      'docs/ui/',
      '--rules',
      '.claude/rules/ui-kit.md',
      '--fonts-url',
      'https://fonts.example.com/css',
      '--chrome',
      'design/chrome.html',
      '--claude',
      'https://claude.ai/artifact/abc',
    )
    expect(res.code).toBe(0)
    expect(config(root).design).toEqual({
      system: 'Harbor UI',
      tokens: ['app/styles/tokens.css', 'app/styles/type.css'],
      components: 'docs/ui/',
      rules: ['.claude/rules/ui-kit.md'],
      fontsUrl: 'https://fonts.example.com/css',
      chrome: 'design/chrome.html',
      claude: 'https://claude.ai/artifact/abc',
    })
    expect(JSON.parse(res.out).system).toBe('Harbor UI')
  })

  it('merges with the keys that are there', async () => {
    const root = makeRepo(HARBOR)
    expect((await run(root, 'design', 'set', '--system', 'Acme')).code).toBe(0)
    expect(config(root).design).toMatchObject({ system: 'Acme', chrome: 'design/chrome.html' })
  })

  it('needs one flag or more', async () => {
    const res = await run(makeRepo(), 'design', 'set')
    expect(res.code).toBe(2)
    expect(res.err).toMatch(/one flag or more/)
  })

  it.each([
    [['--tokens', 'app/styles/none.css'], /app\/styles\/none\.css/],
    [['--rules', '.claude/rules/none.md'], /none\.md/],
    [['--chrome', 'design/none.html'], /design\/none\.html/],
    [['--tokens', 'app/styles/tokens.scss'], /\.css/],
    [['--claude', 'https://example.com/x'], /design\.claude/],
  ])('refuses %j and writes nothing', async (flags, message) => {
    const root = makeRepo()
    const res = await run(root, 'design', 'set', ...flags)
    expect(res.code).toBe(2)
    expect(res.err).toMatch(message)
    expect(existsSync(join(root, '.skillsaw/config.json'))).toBe(false)
  })

  it('refuses a chrome that does not have exactly one content marker', async () => {
    const root = makeRepo()
    writeFileSync(join(root, 'design/none.html'), '<html><body></body></html>')
    writeFileSync(
      join(root, 'design/two.html'),
      '<body><!-- skillsaw:content --><!-- skillsaw:content --></body>',
    )
    for (const file of ['design/none.html', 'design/two.html']) {
      const res = await run(root, 'design', 'set', '--chrome', file)
      expect(res.code).toBe(2)
      expect(res.err).toContain('<!-- skillsaw:content -->')
    }
  })
})

describe('design mockup', () => {
  it('fills the chrome: the design block in the head and the content markers', async () => {
    const root = makeRepo(HARBOR)
    const res = await run(root, 'design', 'mockup', 'ui/billing.html', '--title', 'Billing <beta>')
    expect(res.code).toBe(0)
    expect(res.out).toBe('ui/billing.html')
    const html = read(root, 'ui/billing.html')
    expect(html).toContain(
      '<main class="harbor-main"><!-- skillsaw:content -->\n<!-- TODO: the screen -->\n<!-- /skillsaw:content --></main>',
    )
    expect(html).toContain('<nav class="harbor-nav">Harbor</nav>')
    const block = html.slice(
      html.indexOf('<!-- skillsaw:design -->'),
      html.indexOf('<!-- /skillsaw:design -->'),
    )
    expect(block).toContain('<meta name="skillsaw:design" content="Harbor UI">')
    expect(block).toContain(
      '<link rel="stylesheet" href="https://fonts.example.com/css?family=Harbor+Sans&amp;display=swap">',
    )
    expect(block).toContain(TOKENS)
    expect(block).toContain('<title>Billing &lt;beta&gt;</title>')
    expect(html.match(/<title>/g)).toHaveLength(1)
    expect(html.indexOf('<!-- /skillsaw:design -->')).toBeLessThan(html.indexOf('</head>'))
  })

  it('keeps the title of the chrome when there is no --title', async () => {
    const root = makeRepo(HARBOR)
    await run(root, 'design', 'mockup', 'ui/a.html')
    expect(read(root, 'ui/a.html')).toContain('<title>Harbor app</title>')
  })

  it('puts the token files in order into one style, and escapes </style', async () => {
    const root = makeRepo({ ...HARBOR, tokens: ['app/styles/type.css', 'app/styles/tokens.css'] })
    writeFileSync(join(root, 'app/styles/type.css'), '/* </style><script>x()</script> */\n')
    await run(root, 'design', 'mockup', 'ui/a.html')
    const html = read(root, 'ui/a.html')
    expect(html.match(/<style>/g)).toHaveLength(1)
    expect(html).not.toContain('</style><script>')
    expect(html.indexOf('<\\/style><script>')).toBeLessThan(html.indexOf('--harbor-ink'))
  })

  it('makes a minimal page with a main when there is no chrome', async () => {
    const root = makeRepo({ system: 'Acme' })
    expect((await run(root, 'design', 'mockup', 'a.html', '--title', 'Acme')).code).toBe(0)
    const html = read(root, 'a.html')
    expect(html.startsWith('<!doctype html>')).toBe(true)
    expect(html).toMatch(
      /<main>\s*<!-- skillsaw:content -->\n<!-- TODO: the screen -->\n<!-- \/skillsaw:content -->\s*<\/main>/,
    )
    expect(html).toContain('<meta name="skillsaw:design" content="Acme">')
    expect(html).not.toContain('<style>')
    expect(html).not.toContain('<link')
  })

  it('makes a head when the chrome has none', async () => {
    const root = makeRepo({ ...HARBOR, chrome: 'design/bare.html' })
    writeFileSync(
      join(root, 'design/bare.html'),
      '<html><body><!-- skillsaw:content --></body></html>',
    )
    await run(root, 'design', 'mockup', 'a.html')
    expect(read(root, 'a.html')).toMatch(
      /^<html>\n?<head>\n<!-- skillsaw:design -->[\s\S]*<!-- \/skillsaw:design -->\n<\/head>/,
    )
  })

  it('replaces the title of a chrome with no head, and keeps the title of the content', async () => {
    const root = makeRepo({ ...HARBOR, chrome: 'design/bare.html' })
    writeFileSync(
      join(root, 'design/bare.html'),
      '<title>Old</title>\n<body><!-- skillsaw:content --><title>In the content</title></body>',
    )
    await run(root, 'design', 'mockup', 'a.html', '--title', 'New')
    const html = read(root, 'a.html')
    expect(html).toMatch(
      /^<head>\n<!-- skillsaw:design -->[\s\S]*<title>New<\/title>[\s\S]*<!-- \/skillsaw:design -->\n<\/head>\n<body>/,
    )
    expect(html).not.toContain('<title>Old</title>')
    expect(html).toContain('<title>In the content</title>')
  })

  it('refuses to write over a file without --force', async () => {
    const root = makeRepo(HARBOR)
    writeFileSync(join(root, 'a.html'), 'mine')
    const res = await run(root, 'design', 'mockup', 'a.html')
    expect(res.code).toBe(2)
    expect(res.err).toMatch(/--force/)
    expect(read(root, 'a.html')).toBe('mine')
    expect((await run(root, 'design', 'mockup', 'a.html', '--force')).code).toBe(0)
    expect(read(root, 'a.html')).toContain('skillsaw:content')
  })

  it('refuses when the config has no design section', async () => {
    const res = await run(makeRepo(), 'design', 'mockup', 'a.html')
    expect(res.code).toBe(2)
    expect(res.err).toMatch(/design set/)
  })

  it('refuses when a token file is missing', async () => {
    const root = makeRepo({ ...HARBOR, tokens: ['app/styles/gone.css'] })
    const res = await run(root, 'design', 'mockup', 'a.html')
    expect(res.code).toBe(2)
    expect(res.err).toContain('app/styles/gone.css')
  })
})

/** Puts the screen of the agent between the content markers of a mock-up. */
function fill(root: string, path: string, screen: string) {
  const html = read(root, path)
  const start = html.indexOf('<!-- skillsaw:content -->') + '<!-- skillsaw:content -->'.length
  const end = html.indexOf('<!-- /skillsaw:content -->')
  writeFileSync(join(root, path), html.slice(0, start) + screen + html.slice(end))
}

const SCREEN = '\n  <section class="card">$& $1 Price: $10</section>\n  '

describe('design refresh', () => {
  it('rebuilds from the current chrome and tokens and keeps the content byte for byte', async () => {
    const root = makeRepo(HARBOR)
    await run(root, 'design', 'mockup', 'ui/a.html', '--title', 'Billing')
    fill(root, 'ui/a.html', SCREEN)
    writeFileSync(join(root, 'app/styles/tokens.css'), ':root { --harbor-ink: #000; }\n')
    writeFileSync(
      join(root, 'design/chrome.html'),
      CHROME.replace(
        '<nav class="harbor-nav">Harbor</nav>',
        '<nav class="harbor-nav v2">Harbor</nav>',
      ),
    )
    const res = await run(root, 'design', 'refresh', 'ui/a.html')
    expect(res.code).toBe(0)
    expect(res.out).toBe('ui/a.html: refreshed')
    const html = read(root, 'ui/a.html')
    expect(html).toContain(`<!-- skillsaw:content -->${SCREEN}<!-- /skillsaw:content -->`)
    expect(html).toContain('harbor-nav v2')
    expect(html).toContain('--harbor-ink: #000;')
    expect(html).not.toContain('#102030')
    expect(html).toContain('<title>Billing</title>')
  })

  it('does not write a file that is current', async () => {
    const root = makeRepo(HARBOR)
    await run(root, 'design', 'mockup', 'a.html')
    fill(root, 'a.html', SCREEN)
    const before = statSync(join(root, 'a.html')).mtimeMs
    const res = await run(root, 'design', 'refresh', 'a.html')
    expect(res.out).toBe('a.html: current')
    expect(res.code).toBe(0)
    expect(statSync(join(root, 'a.html')).mtimeMs).toBe(before)
  })

  it('skips a file with no content markers, and exits 1 at the end', async () => {
    const root = makeRepo(HARBOR)
    writeFileSync(join(root, 'old.html'), '<p>hand made</p>')
    await run(root, 'design', 'mockup', 'a.html')
    writeFileSync(
      join(root, 'design/chrome.html'),
      CHROME.replace('Harbor</nav>', 'Harbor 2</nav>'),
    )
    const res = await run(root, 'design', 'refresh', 'old.html', 'a.html')
    expect(res.code).toBe(1)
    expect(res.out).toContain('old.html: skipped')
    expect(res.out).toContain('a.html: refreshed')
    expect(read(root, 'old.html')).toBe('<p>hand made</p>')
  })

  it('needs a file', async () => {
    expect((await run(makeRepo(HARBOR), 'design', 'refresh')).code).toBe(2)
  })
})

describe('design check', () => {
  it('passes a filled mock-up that is current', async () => {
    const root = makeRepo(HARBOR)
    await run(root, 'design', 'mockup', 'a.html', '--title', 'Billing')
    fill(root, 'a.html', SCREEN)
    const res = await run(root, 'design', 'check', 'a.html')
    expect(res.out).toBe('a.html: ok')
    expect(res.code).toBe(0)
  })

  it('finds the TODO that the agent left', async () => {
    const root = makeRepo(HARBOR)
    await run(root, 'design', 'mockup', 'a.html')
    const res = await run(root, 'design', 'check', 'a.html')
    expect(res.code).toBe(1)
    expect(res.out).toMatch(/a\.html: 1 problem\n {2}- .*TODO:/)
  })

  it('finds a file that design mockup did not make', async () => {
    const root = makeRepo(HARBOR)
    writeFileSync(join(root, 'old.html'), '<p>hand made</p>')
    const res = await run(root, 'design', 'check', 'old.html')
    expect(res.code).toBe(1)
    expect(res.out).toContain('not made with `design mockup`')
  })

  it('finds old tokens, an old font URL and a missing block', async () => {
    const root = makeRepo(HARBOR)
    await run(root, 'design', 'mockup', 'a.html')
    fill(root, 'a.html', SCREEN)
    writeFileSync(join(root, 'app/styles/tokens.css'), ':root { --harbor-ink: #000; }\n')
    const res = await run(root, 'design', 'check', 'a.html')
    expect(res.code).toBe(1)
    expect(res.out).toMatch(/design block .*design refresh/)
    expect(res.out).not.toMatch(/chrome/)

    await run(root, 'design', 'refresh', 'a.html')
    await run(root, 'design', 'set', '--fonts-url', 'https://fonts.example.com/v2')
    expect((await run(root, 'design', 'check', 'a.html')).out).toMatch(/design block/)

    await run(root, 'design', 'refresh', 'a.html')
    const html = read(root, 'a.html')
    writeFileSync(
      join(root, 'a.html'),
      html.slice(0, html.indexOf('<!-- skillsaw:design -->')) +
        html.slice(html.indexOf('<!-- /skillsaw:design -->') + '<!-- /skillsaw:design -->'.length),
    )
    expect((await run(root, 'design', 'check', 'a.html')).out).toMatch(/design block is missing/)
  })

  it('finds a chrome that is not current', async () => {
    const root = makeRepo(HARBOR)
    await run(root, 'design', 'mockup', 'a.html')
    fill(root, 'a.html', SCREEN)
    writeFileSync(
      join(root, 'design/chrome.html'),
      CHROME.replace('Harbor</nav>', 'Harbor 2</nav>'),
    )
    const res = await run(root, 'design', 'check', 'a.html')
    expect(res.code).toBe(1)
    expect(res.out).toMatch(/chrome .*design refresh/)
    expect(res.out).not.toMatch(/design block/)
  })
})
