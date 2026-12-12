import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { main } from '../../src/cli'
import { pageRow } from '../../src/core/index-page'

async function run(cwd: string, ...argv: string[]) {
  const out: string[] = []
  const err: string[] = []
  const code = await main(['walkthrough', ...argv], {
    cwd,
    out: l => out.push(l),
    err: l => err.push(l),
  })
  return { code, out: out.join('\n'), err: err.join('\n') }
}

const ID = '2026-01-02-sign-in'
const DIR = `docs/walkthroughs/${ID}`
const STEPS = {
  audience: 'both',
  steps: [
    {
      id: 'open',
      title: 'Open the <sign-in> page',
      actions: [
        { goto: '/login' },
        { fill: { label: 'Email' }, value: 'qa@example.com' },
        { fill: { label: 'Password' }, value: { env: 'WT_PASSWORD' } },
      ],
      after: [{ click: { role: 'button', name: 'Sign in' } }],
      highlight: { role: 'button', name: 'Sign in' },
      expected: 'The form has the email address. The "Sign in" button is available.',
      expectedAfter: 'The home page shows.',
      help: 'Enter your email address and your password.\n\nThen select Sign in.',
      tip: 'Your browser can keep the password.',
      warning: 'Five incorrect passwords lock the account.',
    },
    {
      id: 'home',
      title: 'See the home page',
      actions: [{ waitFor: { text: 'Welcome' } }],
      expected: 'A welcome message shows.',
      help: 'The home page shows your name.',
    },
  ],
}

/** A repo with one new walkthrough, its steps file and its screenshots. */
async function repo(steps: object = STEPS, shots = ['01-open.png', '02-home.png']) {
  const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
  const made = await run(
    cwd,
    'new',
    'sign-in',
    '--title',
    'Sign in & start',
    '--owner',
    'Joe',
    '--date',
    '2026-01-02',
  )
  expect(made.err).toBe('')
  writeFileSync(join(cwd, DIR, 'steps.json'), JSON.stringify(steps))
  for (const shot of shots) {
    mkdirSync(join(cwd, DIR, 'shots', shot.includes('/') ? 'phone' : ''), { recursive: true })
    writeFileSync(join(cwd, DIR, 'shots', shot), 'PNG')
  }
  return cwd
}

const page = (cwd: string) => readFileSync(join(cwd, DIR, 'index.html'), 'utf8')

/** Does the work of the agent: replaces each placeholder of the template. */
function finish(cwd: string) {
  const text = page(cwd)
    .replace(/<p class="lead" data-todo>[^<]*/, '<p class="lead">How a user signs in.')
    .replace(
      /<tr data-todo>[\s\S]*?<\/tr>/,
      '<tr><td>Who reads it?</td><td>QA and users</td><td>Interview</td></tr>',
    )
    .replace(/<ul data-todo>[\s\S]*?<\/ul>/, '<ul><li>An account with the role Member.</li></ul>')
    .replace(
      /<p data-todo><strong>Before you start:<\/strong>[^<]*/,
      '<p><strong>Before you start:</strong> Use the test app.',
    )
    .replace(
      /<p data-todo>Write one sentence with the number[^<]*/,
      '<p>1 question made this walkthrough.',
    )
    .replace(/<summary data-todo>[^<]*/, '<summary>Show the 1 question')
  expect(text).not.toContain('data-todo')
  writeFileSync(join(cwd, DIR, 'index.html'), text)
}

describe('walkthrough help', () => {
  it('prints the usage for help and for --help', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
    for (const argv of [['help'], ['--help']]) {
      const r = await run(cwd, ...argv)
      expect(r.code).toBe(0)
      expect(r.out).toMatch(/^skillsaw walkthrough <action>/)
    }
  })
})

describe('walkthrough new', () => {
  it('makes the page, a steps file and the index', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
    const r = await run(
      cwd,
      'new',
      'sign-in',
      '--title',
      'Sign in & start',
      '--owner',
      'Joe',
      '--date',
      '2026-01-02',
      '--audience',
      'qa',
    )
    expect(r.code).toBe(0)
    expect(r.out).toContain(`${DIR}/index.html`)
    expect(pageRow(join(cwd, DIR, 'index.html'), ID)).toMatchObject({
      title: 'Sign in & start',
      state: 'draft',
      author: 'Joe',
      updated: '2026-01-02',
    })
    expect(page(cwd)).toContain('--accent:')
    expect(JSON.parse(readFileSync(join(cwd, DIR, 'steps.json'), 'utf8'))).toMatchObject({
      audience: 'qa',
      steps: [],
    })
    expect(readFileSync(join(cwd, 'docs/walkthroughs/index.html'), 'utf8')).toContain(
      `"href":"${ID}/index.html"`,
    )
  })

  it('refuses a bad slug, a bad audience and a page that is there', async () => {
    const cwd = await repo()
    expect((await run(cwd, 'new', 'Sign In', '--title', 'T', '--owner', 'O')).code).toBe(2)
    expect(
      (await run(cwd, 'new', 'x', '--title', 'T', '--owner', 'O', '--audience', 'all')).code,
    ).toBe(2)
    expect((await run(cwd, 'new', 'x', '--title', 'T')).code).toBe(2)
    const again = await run(
      cwd,
      'new',
      'sign-in',
      '--title',
      'T',
      '--owner',
      'O',
      '--date',
      '2026-01-02',
    )
    expect(again.code).toBe(2)
    expect(again.err).toContain('is there already')
  })
})

describe('walkthrough build', () => {
  it('writes the two documents as tabs between the markers and keeps the prose of the agent', async () => {
    const cwd = await repo()
    finish(cwd)
    const r = await run(cwd, 'build', `${DIR}/index.html`)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
    const html = page(cwd)
    expect(html).toContain('How a user signs in.')
    expect(html).toContain('An account with the role Member.')
    expect(html).toMatch(
      /<button data-tab="test"[^>]*>Test script<\/button>\s*<button data-tab="help"[^>]*>Help guide<\/button>/,
    )
    expect(html).toContain('Open the &lt;sign-in&gt; page')
    // test script: what to do, the screenshot with what it shows, then the action after it
    const test = /<article class="wt-step" id="test-open"[\s\S]*?<\/article>/.exec(html)![0]
    const order = [
      '<h4>Do this</h4>',
      'Enter <code>qa@example.com</code> in the &quot;Email&quot; field',
      '<h4>You see</h4>',
      'The form has the email address. The &quot;Sign in&quot; button is available.',
      '<figure class="wt-figure">',
      '<h4>Then</h4>',
      'Click the &quot;Sign in&quot; button',
      'The home page shows.',
      '<input type="radio" name="r-open" value="pass"',
    ].map(part => test.indexOf(part))
    expect(order.every(at => at >= 0)).toBe(true)
    expect(order).toEqual([...order].sort((a, b) => a - b))
    // The build does not change the quotation marks of the step text, and it uses the same marks.
    expect(test).not.toMatch(/[“”]/)
    // No base URL in the profile: the path only.
    expect(test).toContain('Go to <code>/login</code>.')
    // A step with only a check has no action for the tester, and no "Then".
    const home = /<article class="wt-step" id="test-home"[\s\S]*?<\/article>/.exec(html)![0]
    expect(home).toContain('No action. Look at the page.')
    expect(home).not.toContain('Make sure that')
    expect(home).not.toContain('<h4>Then</h4>')
    // help guide
    expect(html).toContain(
      '<p>Enter your email address and your password.</p><p>Then select Sign in.</p>',
    )
    expect(html).toContain('Your browser can keep the password.')
    expect(html.indexOf('Five incorrect passwords')).toBeLessThan(
      html.indexOf('<p>Enter your email address'),
    )
    expect(html).toContain('src="shots/01-open.png"')
    // the secret shows as its variable name and a mask
    expect(html).toContain('WT_PASSWORD')
    expect(html).toContain('••••••••')
    expect(readFileSync(join(cwd, 'docs/walkthroughs/index.html'), 'utf8')).toContain(
      'How a user signs in.',
    )
    await run(cwd, 'build', DIR)
    expect(page(cwd)).toBe(html)
  })

  it('shows the address of the app with a goto, and the states of a waitFor', async () => {
    const steps = {
      audience: 'qa',
      steps: [
        {
          id: 'open',
          title: 'Open',
          actions: [
            { goto: '/login' },
            { click: { role: 'button', name: 'Save' } },
            { waitFor: { text: 'Saving' }, state: 'hidden' },
            { waitFor: { role: 'button', name: 'Save' }, state: 'disabled' },
          ],
          expected: 'x',
        },
      ],
    }
    const cwd = await repo(steps, ['01-open.png'])
    await run(cwd, 'profile', 'set', '--base-url', 'http://localhost:4327/app')
    finish(cwd)
    await run(cwd, 'build', DIR)
    const html = page(cwd)
    expect(html).toContain('Go to <code>http://localhost:4327/app/login</code>.')
    expect(html).toContain('Make sure that the text &quot;Saving&quot; does not show.')
    expect(html).toContain('Make sure that the &quot;Save&quot; button is not available.')
    expect((await run(cwd, 'check', DIR)).out).toBe(`${DIR}: ok`)
    // The page has the address of the profile, so a new address makes the page old.
    await run(cwd, 'profile', 'set', '--base-url', 'http://localhost:9999')
    expect((await run(cwd, 'check', DIR)).out).toMatch(/run `skillsaw walkthrough build/)
  })

  it('writes a tour with a tab for each flow and one step at a time', async () => {
    const tour = {
      ...STEPS,
      flows: [
        { id: 'enter', title: 'Sign in', text: 'Open the app and sign in.' },
        { id: 'look', title: 'Home' },
      ],
      steps: [
        { ...STEPS.steps[0], flow: 'enter' },
        { ...STEPS.steps[1], id: 'menu', title: 'Open the menu', flow: 'enter' },
        { ...STEPS.steps[1], flow: 'look' },
      ],
    }
    const cwd = await repo(tour, ['01-open.png', '02-menu.png', '03-home.png'])
    finish(cwd)
    expect((await run(cwd, 'build', DIR)).code).toBe(0)
    const html = page(cwd)
    const block = /<!-- walkthrough:steps -->[\s\S]*<!-- \/walkthrough:steps -->/.exec(html)![0]
    expect(block).toMatch(
      /<div class="tabs" data-group="flow">\s*<button data-tab="enter" type="button">Sign in<\/button>\s*<button data-tab="look" type="button">Home<\/button>/,
    )
    expect(block).toContain('<div class="tab-panel wt-flow" data-group="flow" data-tab="enter">')
    expect(block).toContain('Open the app and sign in.')
    // The reviewers text is `expected`, the end users text is `help`: the switch picks one.
    expect(block).toContain('data-aud="review"')
    expect(block).toMatch(/<button[^>]*data-aud="users"[^>]*>End users<\/button>/)
    expect(block).toContain('The form has the email address.')
    expect(block).toContain('Then select Sign in.')
    // Each step has the id of the step, a picture that opens the showcase, and its place in the flow.
    expect(block).toMatch(/<li class="wt-tstep" id="open" data-step="open"/)
    expect(block).toMatch(/<img class="shot" src="shots\/02-menu\.png"/)
    expect(block).toContain('src="shots/03-home.png"')
    expect(block).toContain('Step 1 of 2')
    expect(block).toContain('Step 2 of 2')
    expect(block).toContain('Step 1 of 1')
    expect(block).toMatch(/data-wt="back"[^>]*>Back</)
    expect(block).toMatch(/data-wt="next"[^>]*>Next</)
    // The other steps hide with a class, so the Markdown and the print keep them.
    expect(block).not.toMatch(/\shidden[\s>=]/)
    expect(block).not.toContain('wt-test')
    expect((await run(cwd, 'check', DIR)).out).toBe(`${DIR}: ok`)
    await run(cwd, 'build', DIR)
    expect(page(cwd)).toBe(html)
  })

  it('shows one document with no tabs for one audience', async () => {
    const cwd = await repo({ ...STEPS, audience: 'users' })
    await run(cwd, 'build', DIR)
    const html = page(cwd)
    expect(html).not.toContain('data-tab="test"')
    expect(html).not.toContain('name="r-open"')
    expect(html).toContain('Then select Sign in.')
  })

  it('embeds the screenshots with --inline', async () => {
    const cwd = await repo()
    finish(cwd)
    const built = await run(cwd, 'build', DIR, '--inline')
    expect(built.out.split('\n')).toEqual([`${DIR}/index.html`, `${DIR}/index.inline.html`])
    // The page stays the source, with the screenshot files. The copy has the data URIs.
    expect(page(cwd)).toContain('src="shots/01-open.png"')
    expect(page(cwd)).not.toContain('src="data:')
    const copy = readFileSync(join(cwd, DIR, 'index.inline.html'), 'utf8')
    expect(copy).toContain(`src="data:image/png;base64,${Buffer.from('PNG').toString('base64')}"`)
    expect(copy).not.toContain('src="shots/')
    // The check reads the page only: the copy is not a second page, also when it is old.
    writeFileSync(join(cwd, DIR, 'index.inline.html'), 'old')
    const checked = await run(cwd, 'check', DIR)
    expect(checked.out).toBe(`${DIR}: ok`)
    expect(readFileSync(join(cwd, 'docs/walkthroughs/index.html'), 'utf8')).not.toContain(
      'index.inline',
    )
  })

  it('uses the phone screenshot at phone width', async () => {
    const cwd = await repo({ ...STEPS, phone: true }, [
      '01-open.png',
      '02-home.png',
      'phone/01-open.png',
      'phone/02-home.png',
    ])
    await run(cwd, 'build', DIR)
    expect(page(cwd)).toMatch(
      /<source media="\(max-width:640px\)" srcset="shots\/phone\/01-open\.png">/,
    )
  })

  it('tells the reader when a screenshot is not there', async () => {
    const cwd = await repo(STEPS, ['01-open.png'])
    expect((await run(cwd, 'build', DIR)).code).toBe(0)
    expect(page(cwd)).toContain('No screenshot')
  })

  it('refuses a page with no step markers and a bad steps file', async () => {
    const cwd = await repo()
    writeFileSync(join(cwd, DIR, 'steps.json'), '{"audience":"qa","steps":[{"id":"a"}]}')
    const bad = await run(cwd, 'build', DIR)
    expect(bad.code).toBe(2)
    expect(bad.err).toContain('steps[0].title')
    writeFileSync(join(cwd, DIR, 'steps.json'), JSON.stringify(STEPS))
    writeFileSync(join(cwd, DIR, 'index.html'), page(cwd).replace('<!-- walkthrough:steps -->', ''))
    expect((await run(cwd, 'build', DIR)).err).toContain('walkthrough:steps')
  })
})

describe('walkthrough check', () => {
  it('passes a complete page', async () => {
    const cwd = await repo()
    finish(cwd)
    await run(cwd, 'build', DIR)
    const r = await run(cwd, 'check', `${DIR}/index.html`)
    expect(r.out).toBe(`${DIR}/index.html: ok`)
    expect(r.err).toBe('')
    expect(r.code).toBe(0)
  })

  it('warns when the livery name and the README title differ only in case', async () => {
    const cwd = await repo()
    finish(cwd)
    await run(cwd, 'build', DIR)
    writeFileSync(join(cwd, 'README.md'), '# switchyard\n\nA router.\n')
    await main(['livery', 'set', '--name', 'Switchyard'], { cwd, out: () => {}, err: () => {} })
    const r = await run(cwd, 'check', `${DIR}/index.html`)
    expect(r.code).toBe(0)
    expect(r.err).toBe(
      'warning: the livery name "Switchyard" and the README title "switchyard" differ only in case. The video cards and the bar show "Switchyard". To change it: npx @skillsaw/cli livery set --name "switchyard"',
    )
  })

  it('gives one line for each problem and exit code 1', async () => {
    const steps = {
      audience: 'both',
      steps: [
        { ...STEPS.steps[0], expected: '' },
        { ...STEPS.steps[1], help: '' },
      ],
    }
    const cwd = await repo(steps, ['01-open.png'])
    await run(cwd, 'build', DIR)
    writeFileSync(
      join(cwd, DIR, 'index.html'),
      page(cwd).replace('data-status="draft"', 'data-status="done"'),
    )
    const r = await run(cwd, 'check', DIR)
    expect(r.code).toBe(1)
    for (const pattern of [
      /status: "done" is not one of draft, in-review, approved, superseded/,
      /step "open": no expected result/,
      /step "home": no help text/,
      /step "home": no screenshot .*shots\/02-home\.png.*capture/,
      /placeholder .*lead/,
      /interview record/,
    ]) {
      expect(r.out).toMatch(pattern)
    }
    // The form of each `check`: the count, then one indented line for each problem.
    const [first, ...rest] = r.out.split('\n')
    expect(first).toBe(`${DIR}: ${rest.length} problems`)
    expect(rest.every(line => line.startsWith('  - '))).toBe(true)
    expect(r.err).toBe('')
  })

  it('finds a page that is older than its steps file, and a steps file with no steps', async () => {
    const cwd = await repo()
    finish(cwd)
    await run(cwd, 'build', DIR)
    writeFileSync(
      join(cwd, DIR, 'steps.json'),
      JSON.stringify({ ...STEPS, steps: [STEPS.steps[1]] }),
    )
    expect((await run(cwd, 'check', DIR)).out).toMatch(/run `skillsaw walkthrough build/)
    writeFileSync(join(cwd, DIR, 'steps.json'), '{"audience":"qa","steps":[]}')
    expect((await run(cwd, 'check', DIR)).out).toMatch(/no steps/)
  })

  it('reports a screenshot of a failed capture that is still in shots/', async () => {
    const cwd = await repo()
    finish(cwd)
    await run(cwd, 'build', DIR)
    writeFileSync(join(cwd, DIR, 'shots/failed-01-open.png'), 'PNG')
    const r = await run(cwd, 'check', DIR)
    expect(r.code).toBe(1)
    expect(r.out).toMatch(/shots\/failed-01-open\.png.*failed capture/)
  })

  it('finds a missing changelog and a missing file', async () => {
    const cwd = await repo()
    finish(cwd)
    await run(cwd, 'build', DIR)
    writeFileSync(
      join(cwd, DIR, 'index.html'),
      page(cwd).replace(/<section id="changelog">[\s\S]*?<\/section>/, ''),
    )
    expect((await run(cwd, 'check', DIR)).out).toMatch(/changelog/)
    rmSync(join(cwd, DIR, 'index.html'))
    expect((await run(cwd, 'check', DIR)).code).toBe(2)
  })
})

describe('walkthrough profile', () => {
  it('saves the profile, shows it, and exits 1 when the repo has no profile', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
    expect((await run(cwd, 'profile', 'show')).code).toBe(1)
    const set = await run(
      cwd,
      'profile',
      'set',
      '--base-url',
      'http://localhost:4000',
      '--start-command',
      'npm run dev',
      '--viewport',
      '1440x900',
      '--sign-in',
      'steps',
      '--seed',
      'Run `npm run seed`.',
      '--navigation-timeout',
      '90000',
    )
    expect(set.code).toBe(0)
    const shown = await run(cwd, 'profile', 'show')
    expect(shown.code).toBe(0)
    expect(JSON.parse(shown.out)).toMatchObject({
      baseUrl: 'http://localhost:4000',
      start: ['npm', 'run', 'dev'],
      viewportWidth: 1440,
      viewportHeight: 900,
      signIn: 'steps',
      navigationTimeout: 90000,
    })
    const shell = await run(cwd, 'profile', 'set', '--start-command', 'npm run designs && vite')
    expect(shell.code).toBe(2)
    expect(shell.err).toMatch(/&&.*script file/)
    expect(existsSync(join(cwd, '.skillsaw/config.json'))).toBe(true)
  })

  it('sets the default settle of the profile with --settle', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
    expect(JSON.parse((await run(cwd, 'profile', 'show')).out).settle).toBe('animations')
    expect(JSON.parse((await run(cwd, 'profile', 'set', '--settle', '0')).out).settle).toBe(0)
    expect(JSON.parse((await run(cwd, 'profile', 'set', '--settle', '300')).out).settle).toBe(300)
    const back = await run(cwd, 'profile', 'set', '--settle', 'animations')
    expect(JSON.parse(back.out).settle).toBe('animations')
    const bad = await run(cwd, 'profile', 'set', '--settle', 'soon')
    expect(bad.code).toBe(2)
    expect(bad.err).toMatch(/settle/)
  })

  it('takes a start command as a JSON array, and warns about a storage state file that git does not ignore', async () => {
    const cwd = mkdtempSync(join(tmpdir(), 'skillsaw-wt-'))
    const set = await run(
      cwd,
      'profile',
      'set',
      '--start-command',
      '["node","my server.js"]',
      '--sign-in',
      'storage-state',
      '--storage-state',
      '.skillsaw/state.json',
    )
    expect(set.code).toBe(0)
    expect(set.err).toMatch(/\.gitignore/)
    expect(JSON.parse(set.out).start).toEqual(['node', 'my server.js'])
  })
})

describe('walkthrough capture', () => {
  it('needs a profile with a base URL', async () => {
    const cwd = await repo()
    const r = await run(cwd, 'capture', DIR)
    expect(r.code).toBe(2)
    expect(r.err).toMatch(/profile set --base-url/)
  })

  it('refuses a goto that leaves the base URL before it starts a browser', async () => {
    const cwd = await repo({
      audience: 'qa',
      steps: [{ id: 'a', title: 'A', actions: [{ goto: 'https://example.org/' }] }],
    })
    await run(cwd, 'profile', 'set', '--base-url', 'http://localhost:4000')
    const r = await run(cwd, 'capture', DIR)
    expect(r.code).toBe(2)
    expect(r.err).toMatch(/allowOrigins/)
  })
})
