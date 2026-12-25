import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { UsageError } from '../../src/core/command'
import { capture, type Driver } from '../../src/walkthrough/capture'
import { buildPage, checkPage, newPage, renderSteps, TODO_FLOW } from '../../src/walkthrough/page'
import {
  playwrightDriver,
  type DriverOptions,
  type Playwright,
} from '../../src/walkthrough/playwright'
import { loadProfile, saveProfile } from '../../src/walkthrough/profile'
import { startApp } from '../../src/walkthrough/server'
import { loadSteps, parseSteps, type Target } from '../../src/walkthrough/steps'
import { freePort } from './free-port'

describe('the message of a step that failed', () => {
  it('has no part of a secret that starts with a different secret', async () => {
    const fill = (env: string) => ({ fill: { label: env }, value: { env } })
    const actions = [{ goto: '/' }, fill('A'), fill('B'), { click: { text: 'Go' } }]
    const file = parseSteps(
      JSON.stringify({ audience: 'qa', steps: [{ id: 'a', title: 'A', actions }] }),
    )
    const driver: Driver = {
      act: async a => {
        if (a.kind === 'click') throw new Error('typed hunter2-long and hunter2')
      },
      shot: async () => undefined,
      close: async () => undefined,
    }
    const opts = {
      dir: mkdtempSync(join(tmpdir(), 'skillsaw-wt-steps-')),
      baseUrl: 'http://localhost:4000',
      accent: '#000000',
      env: { A: 'hunter2', B: 'hunter2-long' },
      log: () => {},
    }
    await expect(capture(file, driver, opts)).rejects.toThrow('typed *** and ***')
  })
})

const step = (more: object = {}) => ({ id: 'a', title: 'A', actions: [{ goto: '/' }], ...more })
const read = (steps: unknown, more: object = {}) =>
  parseSteps(JSON.stringify({ audience: 'both', steps, ...more }))
/** The problems of a steps file, one for each line. */
function problems(text: string | object): string[] {
  try {
    parseSteps(typeof text === 'string' ? text : JSON.stringify(text))
  } catch (e) {
    expect(e).toBeInstanceOf(UsageError)
    return (e as Error).message
      .split('\n')
      .slice(1)
      .map(l => l.trim())
  }
  return []
}
const inAction = (action: unknown) =>
  problems({ audience: 'qa', steps: [step({ actions: [action] })] })[0]?.replace('steps[0].', '')

describe('a problem of the steps file', () => {
  const ONE_TARGET =
    'must have one of role, label, text, placeholder, testId, css, for example { "role": "button", "name": "Save" }'
  it.each([
    [null, 'actions[0]: must be one of '],
    [{}, 'actions[0]: must be one of '],
    [{ goto: '/', press: 'Enter' }, 'actions[0]: must have one action, not goto and press'],
    [{ goto: '/', on: {} }, 'actions[0]: has a key that is not known: on'],
    [{ click: { css: 'a' }, value: 'x' }, 'actions[0]: has a key that is not known: value'],
    [{ hover: { css: 'a' }, state: 'x' }, 'actions[0]: has a key that is not known: state'],
    [{ goto: 1 }, 'actions[0].goto: must be a URL or a path'],
    [{ goto: 'http://a:b@c.dev/' }, 'actions[0].goto: has a secret in the URL'],
    [{ goto: '/x?api_key=1' }, 'actions[0].goto: has a secret in the URL'],
    [{ press: '' }, 'actions[0].press: must be a key'],
    [{ press: 'Enter', on: { css: '' } }, `actions[0].on: ${ONE_TARGET}`],
    [{ wait: 0 }, 'actions[0].wait: must be 1 to 10000 milliseconds'],
    [{ wait: 10001 }, 'actions[0].wait: must be 1 to 10000 milliseconds'],
    [{ click: 'a' }, `actions[0].click: ${ONE_TARGET}`],
    [{ click: { css: 'a', text: 'b' } }, `actions[0].click: ${ONE_TARGET}`],
    [{ click: { css: 'a', x: 1 } }, 'actions[0].click: has a key that is not known: x'],
    [{ click: { css: 'a', name: 'b' } }, 'actions[0].click: `name` must be text, with `role`'],
    [{ click: { role: 'a', name: '' } }, 'actions[0].click: `name` must be text, with `role`'],
    [{ click: { css: 'a', exact: 1 } }, 'actions[0].click: `exact` must be true or false'],
    [{ click: { css: 'a', nth: -1 } }, 'actions[0].click: `nth` must be 0 or more'],
    [{ click: { css: 'a', nth: 1.5 } }, 'actions[0].click: `nth` must be 0 or more'],
    [{ select: { css: 'a' } }, 'actions[0].value: must be the label or the value of the option'],
    [{ fill: { css: 'a' } }, 'actions[0].value: must be text or { "env": "NAME" }'],
    [{ fill: { css: 'a' }, value: { env: '1' } }, 'actions[0].value: must be text or'],
    [{ fill: { css: 'a' }, value: { env: 'A', b: 1 } }, 'actions[0].value: must be text or'],
    [{ fill: { testId: 'api-key' }, value: 'x' }, 'actions[0].value: looks like a secret'],
    [{ fill: { css: 'a' }, value: 'ghp_abc' }, 'actions[0].value: looks like a secret'],
    [{ scroll: { css: 'a' }, block: 'x' }, 'actions[0].block: must be one of '],
    [{ waitFor: { css: 'a' }, state: 1 }, 'actions[0].state: must be one of '],
  ])('names the place and the reason: %j', (action, message) => {
    expect(inAction(action)).toContain(message)
  })

  it.each([
    [
      { press: 'Enter', on: { css: 'a' } },
      { kind: 'press', key: 'Enter', target: { css: 'a' } },
    ],
    [{ wait: 10000 }, { kind: 'wait', ms: 10000 }],
    [
      { select: { css: 'a' }, value: 'x' },
      { kind: 'select', value: 'x' },
    ],
    [
      { fill: { css: 'a' }, value: '' },
      { kind: 'fill', value: '' },
    ],
    [
      { click: { role: 'b', name: 'n', exact: true, nth: 0 } },
      { kind: 'click', target: { nth: 0 } },
    ],
  ])('reads the action %j', (action, expected) => {
    expect(read([step({ actions: [action] })]).steps[0]!.actions[0]).toMatchObject(expected)
  })

  it('names each problem of the file, in the order of the file', () => {
    expect(problems('[]')).toEqual([
      'file: must be an object with `audience` and `steps`',
      'audience: must be qa, users or both',
      'steps: must be a list of steps',
    ])
    const all = {
      audience: 'x',
      phone: 1,
      allowOrigins: ['https://ok.dev/a', 'ftp://a', 'https://u:p@a.dev', 5],
      steps: [
        null,
        step({ actions: 1, title: '', tip: 1, settle: 'x', highlight: 1 }),
        step({ after: [], expectedAfter: 'x' }),
      ],
      intro: 1,
      outro: 'the key is ghp_abc',
      video: { detail: 'x', language: 1, helpUrl: 'x', more: 1 },
    }
    expect(problems(all).map(l => l.split(':')[0])).toEqual([
      'audience',
      'phone',
      'allowOrigins[1]',
      'allowOrigins[2]',
      'allowOrigins[3]',
      'steps[0]',
      'steps[0].id',
      'steps[0].title',
      'steps[1].title',
      'steps[1].actions',
      'steps[1].highlight',
      'steps[1].settle',
      'steps[1].tip',
      'steps[2].id',
      'steps[2].expectedAfter',
      'intro',
      'outro',
      'video',
      'video.detail',
      'video.language',
      'video.helpUrl',
    ])
    expect(problems({ audience: 'qa', steps: [], allowOrigins: 1, video: 1 })).toEqual([
      'allowOrigins: must be a list of origins',
      'video: must be an object, for example { "detail": "standard" }',
    ])
    expect(read([], { allowOrigins: ['https://ok.dev/a'], video: {} })).toMatchObject({
      allowOrigins: ['https://ok.dev'],
      video: { detail: 'standard', language: '', helpUrl: '' },
    })
    expect(() => loadSteps('/no/such')).toThrow('steps.json is not there')
  })

  it('names each problem of the flows', () => {
    const flow = (id: unknown, more: object = {}) => ({ id, title: 'T', ...more })
    const file = (flows: unknown, steps: unknown[]) => problems({ audience: 'qa', flows, steps })
    expect(file(1, [step()])).toEqual(['flows: must be a list of flows'])
    expect(file([], [step({ flow: 'x' })])).toEqual([
      'steps[0].flow: names a flow, and the file has no `flows`',
    ])
    expect(
      file(
        [null, flow('A'), flow('b', { title: '', x: 1 }), flow('b', { text: 1 }), flow('c')],
        [step({ flow: 'b' }), step({ id: 'b' }), step({ id: 'c', flow: 'z' })],
      ),
    ).toEqual([
      'flows[0]: must be an object with `id` and `title`',
      'flows[0].id: must be lower-case words with hyphens, for example "check-in"',
      'flows[0].title: must be text',
      'flows[1].id: must be lower-case words with hyphens, for example "check-in"',
      'flows[2]: has a key that is not known: x',
      'flows[2].title: must be text',
      'flows[3].id: "b" is used two times',
      'flows[3].text: must be text',
      'steps[1].flow: is not there; the file has `flows`, so each step needs one',
      'steps[2].flow: "z" is not in `flows`',
      'flows[4]: "c" has no steps',
    ])
  })
})

describe('the page of a walkthrough with each part', () => {
  const dir = () => mkdtempSync(join(tmpdir(), 'skillsaw-wt-page-'))
  const text = (html: string) => html.replace(/<[^>]*>/g, '').replaceAll('&quot;', '"')
  const TARGETS: [Target, string][] = [
    [{ role: 'button', name: 'Save' }, 'the "Save" button'],
    [{ role: 'dialog' }, 'the dialog'],
    [{ label: 'Email' }, 'the "Email" field'],
    [{ text: 'More' }, 'the text "More"'],
    [{ placeholder: 'Find' }, 'the field with the placeholder "Find"'],
    [{ testId: 'x' }, 'the element x'],
    [{ css: '#y' }, 'the element #y'],
  ]

  it('tells the tester each target and each action', () => {
    const target = { label: 'Plan' }
    const actions = [
      ...TARGETS.map(([click]) => ({ click })),
      { press: 'Enter' },
      { press: 'Tab', on: target },
      { select: target, value: 'Pro' },
      { hover: target },
      { check: target },
      { uncheck: target },
      { fill: target, value: 'x' },
      { fill: target, value: { env: 'PIN' } },
      { waitFor: target },
      { waitFor: target, state: 'hidden' },
      { waitFor: target, state: 'enabled' },
      { waitFor: target, state: 'disabled' },
      { wait: 5 },
      { goto: 'https://x.dev/a' },
      { goto: '/a' },
    ]
    const html = renderSteps(read([step({ actions })]), { dir: dir(), baseUrl: 'http://l:1/' })
    const items = /<h4>Do this<\/h4>\n<ol>(.*?)<\/ol>/.exec(html)![1]!.split('</li>').map(text)
    expect(items).toEqual([
      ...TARGETS.map(([, name]) => `Click ${name}.`),
      'Press Enter.',
      'Press Tab in the "Plan" field.',
      'Select "Pro" in the "Plan" field.',
      'Move the pointer to the "Plan" field.',
      'Select the "Plan" option.',
      'Clear the "Plan" option.',
      'Enter x in the "Plan" field.',
      'Enter the secret value of PIN (••••••••) in the "Plan" field.',
      'Make sure that the "Plan" field shows.',
      'Make sure that the "Plan" field does not show.',
      'Make sure that the "Plan" field is available.',
      'Make sure that the "Plan" field is not available.',
      'Go to https://x.dev/a.',
      'Go to http://l:1/a.',
      '',
    ])
  })

  it('has the tabs of the audience and of the video', () => {
    const tabs = (audience: string, more: object = {}) => {
      const html = renderSteps(
        parseSteps(
          JSON.stringify({ audience, steps: [step({ actions: [{ wait: 1 }] })], ...more }),
        ),
        { dir: dir() },
      )
      return [...html.matchAll(/<button data-tab="(\w+)"/g)].map(m => m[1])
    }
    expect(tabs('both')).toEqual(['test', 'help'])
    expect(tabs('both', { video: {} })).toEqual(['test', 'help', 'video'])
    expect(tabs('qa')).toEqual([])
    expect(tabs('users', { video: {} })).toEqual(['help', 'video'])
  })

  it('has the parts of a tour for each audience', () => {
    const flows = [{ id: 'f', title: 'F', text: 'Say.' }]
    const steps = [
      step({ flow: 'f', expected: 'Seen.', help: 'Help.', warning: 'W.', tip: 'Tip.' }),
    ]
    const folder = dir()
    const tour = (audience: string, inline = false) =>
      renderSteps(parseSteps(JSON.stringify({ audience, flows, steps })), { dir: folder, inline })
    expect(tour('both')).toContain('<p class="wt-aud">Reviewers</p><p>Seen.</p>')
    expect(tour('both')).toContain('<p class="wt-aud">End users</p><p>Help.</p>')
    expect(tour('both')).toContain('class="wt-audience"')
    expect(tour('qa')).toContain('data-aud="review"><p>Seen.</p></div>')
    expect(tour('qa')).not.toContain('Help.')
    expect(tour('users')).toContain('data-aud="users"><p>Help.</p></div>')
    expect(tour('users')).not.toContain('Seen.')
    expect(tour('qa')).toMatch(/Warning:.*W\.[\s\S]*Seen\.[\s\S]*Tip:.*Tip\./)
    expect(tour('qa')).toContain('No screenshot. Run ')
    mkdirSync(join(folder, 'shots'))
    writeFileSync(join(folder, 'shots/01-a.png'), 'png')
    expect(tour('qa')).toContain(
      '<img class="shot" src="shots/01-a.png" alt="Screenshot of step 1: A"',
    )
    expect(tour('qa', true)).toContain('src="data:image/png;base64,cG5n"')
    expect(tour('qa')).toContain('<p class="wt-pos">Step 1 of 1</p>')
  })

  it('refuses a new page with a bad slug, date or audience, and gives each problem of a page', () => {
    const root = dir()
    const o = {
      slug: 'x',
      title: 'T & <b>',
      owner: 'O',
      date: '2026-01-02',
      audience: 'qa' as const,
    }
    expect(() => newPage(root, { ...o, slug: 'X' })).toThrow('the slug "X" must be')
    expect(() => newPage(root, { ...o, date: 'x' })).toThrow('the date "x" must be YYYY-MM-DD')
    expect(() => newPage(root, { ...o, audience: 'x' as 'qa' })).toThrow(
      '--audience must be qa, users, both',
    )
    const page = newPage(root, o)
    expect(() => newPage(root, o)).toThrow('is there already')
    const file = join(page, 'index.html')
    const html = readFileSync(file, 'utf8')
    expect(html).toContain('T &amp; &lt;b&gt;')
    const both = newPage(dir(), { ...o, audience: 'both' })
    const SWITCH = 'The switch shows the text for reviewers or for end users.'
    expect(readFileSync(join(both, 'index.html'), 'utf8')).toContain(SWITCH)
    expect(html).not.toContain(SWITCH)
    const flows = [{ id: 'f', title: 'F' }]
    const steps = [step({ flow: 'f' })]
    const save = (more: object) => {
      writeFileSync(
        join(page, 'steps.json'),
        JSON.stringify({ audience: 'both', flows, steps, ...more }),
      )
      buildPage(root, page)
    }
    save({ phone: true })
    mkdirSync(join(page, 'shots/phone'), { recursive: true })
    writeFileSync(join(page, 'shots/phone/failed-01-a.png'), '')
    const found = checkPage(page, root).filter(p => /^step|failed/.test(p))
    expect(found).toEqual([
      'step "a": no expected result ("expected"), and the test script needs it',
      'step "a": no help text ("help"), and the help guide needs it',
      'step "a": no screenshot shots/01-a.png; run `skillsaw walkthrough capture`',
      'step "a": no screenshot shots/phone/01-a.png; run `skillsaw walkthrough capture`',
      'shots/phone/failed-01-a.png is the screenshot of a failed capture; run the capture again until it passes, or delete the file',
    ])
    save({ flows: [{ id: 'f', title: TODO_FLOW.title }] })
    expect(checkPage(page, root)).toContain(
      'steps.json flows[0] has the placeholder text of `new`: write the real flow',
    )
    save({ audience: 'qa' })
    expect(checkPage(page, root).join()).not.toContain('the help guide needs it')
    const check = (from: RegExp, to = '') => {
      const now = readFileSync(file, 'utf8')
      writeFileSync(file, now.replace(from, to))
      const out = checkPage(page, root)
      writeFileSync(file, now)
      return out
    }
    expect(check(/<h1[\s\S]*?<\/h1>/)).toContain('header: no h1')
    expect(check(/class="lead"/)).toContain('header: no p.lead')
    expect(check(/<dd data-meta="owner"/, '<dd')).toContain(
      'header: no dd[data-meta="owner"] with a name',
    )
    expect(check(/<dd data-meta="status"/, '<dd')).toContain('header: no dd[data-meta="status"]')
    expect(check(/data-status="draft"/).join()).toContain('status: "" is not one of ')
    expect(check(/<span class="tag">Draft/i, '<span class="tag">')).toContain(
      'status: no span.tag with the status as text',
    )
    expect(check(/<!-- \/skillsaw:script -->/)).toContain(
      'missing <!-- skillsaw:script --> markers',
    )
    expect(check(/id="changelog"/).join()).toContain('changelog: section#changelog needs one row')
  })
})

describe('the driver, with a browser that is a fake', () => {
  const O: DriverOptions = {
    headed: false,
    width: 100,
    height: 80,
    scale: 1,
    locale: 'en',
    timeout: 5,
    navigationTimeout: 7,
    storageState: '',
  }

  /** A page whose `evaluate` gives each answer of `styles` in turn: an error, or the state of the stylesheets. */
  function fake(styles: (Error | object)[] = []) {
    const calls: string[] = []
    const handlers = new Map<string, (x: unknown) => void>()
    const locator = (name: string): object =>
      new Proxy(
        {},
        {
          get: (_, key: string) => {
            if (key === 'nth') return (n: number) => locator(`${name}.nth(${n})`)
            if (key === 'boundingBox') return async () => ({ x: 0, y: 0, width: 100, height: 80 })
            return async (v: unknown) =>
              void calls.push(
                `${name} ${key} ${typeof v === 'function' ? 'fn' : JSON.stringify(v)}`,
              )
          },
        },
      )
    const by = (kind: string) => (value: string, o?: object) =>
      locator(`${kind}(${value}${o ? ` ${JSON.stringify(o)}` : ''})`)
    const page = {
      on: (event: string, use: (x: unknown) => void) => handlers.set(event, use),
      getByRole: by('role'),
      getByLabel: by('label'),
      getByText: by('text'),
      getByPlaceholder: by('placeholder'),
      getByTestId: by('testId'),
      locator: by('css'),
      keyboard: { press: async (key: string) => void calls.push(`press ${key}`) },
      waitForLoadState: async () => void calls.push('load'),
      waitForTimeout: async (ms: number) => void calls.push(`wait ${ms}`),
      evaluate: async () => {
        const next = styles.shift() ?? { late: '', links: [] }
        if (next instanceof Error) throw next
        return next
      },
    }
    const context = {
      setDefaultTimeout() {},
      setDefaultNavigationTimeout() {},
      newPage: async () => page,
    }
    const pw = { chromium: { launch: async () => ({ newContext: async () => context }) } }
    return { calls, handlers, driver: playwrightDriver(pw as unknown as Playwright, O) }
  }

  it('finds an element with each kind of target', async () => {
    const { calls, driver } = fake()
    const d = await driver
    const targets: Target[] = [
      { role: 'button', name: 'Save', exact: true },
      { label: 'l' },
      { text: 't' },
      { placeholder: 'p' },
      { testId: 'i' },
      { css: 'c', nth: 2 },
    ]
    for (const target of targets) await d.act({ kind: 'click', raw: '', target })
    expect(calls.map(c => c.split(' click')[0])).toEqual([
      'role(button {"name":"Save","exact":true})',
      'label(l {})',
      'text(t {})',
      'placeholder(p {})',
      'testId(i)',
      'css(c).nth(2)',
    ])
    expect(await d.box({ css: 'c' })).toEqual({ x: 0, y: 0, width: 100, height: 80 })
    calls.length = 0
    await d.act({ kind: 'press', raw: '', key: 'Enter' })
    await d.act({ kind: 'press', raw: '', key: 'Tab', target: { css: 'c' } })
    await d.act({ kind: 'wait', raw: '', ms: 3 })
    await d.act({ kind: 'fill', raw: '', target: { css: 'c' }, value: 'v', secret: true })
    expect(calls).toEqual([
      'press Enter',
      'css(c) press "Tab"',
      'wait 3',
      'css(c) evaluate fn',
      'css(c) fill "v"',
    ])
  })

  it('waits again when a new page stops the script, two times at most', async () => {
    const ready = { kind: 'ready', raw: '' } as const
    const gone = () => new Error('Execution context was destroyed')
    const two = fake([gone(), gone()])
    await (await two.driver).act(ready)
    expect(two.calls).toEqual(['load', 'load', 'load'])
    await expect((await fake([gone(), gone(), gone()]).driver).act(ready)).rejects.toThrow(
      'context was destroyed',
    )
    await expect((await fake([new Error('odd')]).driver).act(ready)).rejects.toThrow('odd')
  })

  it('names the stylesheet that did not load, with the reason', async () => {
    const ready = { kind: 'ready', raw: '' } as const
    const late = fake([{ late: '/a.css', links: ['/a.css'] }])
    await expect((await late.driver).act(ready)).rejects.toThrow(
      'the stylesheet /a.css did not load (no answer in 7 ms)',
    )
    const failed = fake([{ late: '', links: ['/a.css', '/b.css'] }])
    const d = await failed.driver
    const request = { url: () => '/b.css', resourceType: () => 'stylesheet', failure: () => null }
    failed.handlers.get('requestfailed')!(request)
    failed.handlers.get('requestfailed')!({
      ...request,
      url: () => '/a.png',
      resourceType: () => 'image',
    })
    await expect(d.act(ready)).rejects.toThrow('the stylesheet /b.css did not load (no response)')
    const absent = fake([{ late: '', links: ['/c.css'] }])
    const act = (await absent.driver).act
    absent.handlers.get('response')!({
      url: () => '/c.css',
      status: () => 404,
      request: () => request,
    })
    await expect(act(ready)).rejects.toThrow('the stylesheet /c.css answered HTTP 404')
  })
})

describe('the profile and the start command', () => {
  const root = () => mkdtempSync(join(tmpdir(), 'skillsaw-wt-profile-'))
  it.each([
    [{ baseUrl: 'x' }, 'baseUrl must be an http or https URL'],
    [{ baseUrl: 'http://u@a.dev' }, 'baseUrl must not have a user name, a password or a query'],
    [{ baseUrl: 'http://a.dev?x' }, 'baseUrl must not have a user name, a password or a query'],
    [{ start: 'x' }, 'start must be a list: the program, then its arguments'],
    [{ start: ['a', ''] }, 'start must be a list: the program, then its arguments'],
    [{ start: ['cd', 'x'] }, 'start has `cd`, but the start command is one program'],
    [{ start: ['a', '&&', 'b'] }, 'start has `&&`, but'],
    [{ start: ['a', 'token=1'] }, 'start must not have a secret'],
    [{ signIn: 'x' }, 'signIn must be one of none, steps, storage-state'],
    [{ signIn: 'storage-state' }, 'storageState is necessary when signIn is storage-state'],
    [{ storageState: 1 }, 'storageState and seed must be text'],
    [{ seed: 1 }, 'storageState and seed must be text'],
    [{ storageState: '/a' }, 'storageState must be a path inside the repo'],
    [{ storageState: 'a/../../b' }, 'storageState must be a path inside the repo'],
    [{ settle: -1 }, 'settle must be "animations", or 0 to 10000'],
    [{ deviceScale: 4 }, 'deviceScale must be a whole number from 1 to 3'],
    [{ viewportWidth: 500.5 }, 'viewportWidth must be a whole number from 320 to 3840'],
    [{ locale: 'x' }, 'locale must be a locale such as en-US'],
    [{ locale: 1 }, 'locale must be a locale such as en-US'],
  ])('refuses %j and writes nothing', (patch, message) => {
    const at = root()
    expect(() => saveProfile(at, patch as object)).toThrow(`walkthrough profile: ${message}`)
    expect(loadProfile(at).exists).toBe(false)
  })

  it('tells why the app did not start', async () => {
    const start = (command: string[], timeout = 3000) =>
      startApp(command, root(), 'http://127.0.0.1:9/', timeout)
    await expect(start([])).rejects.toThrow('the profile has no start command')
    await expect(start(['no-such-program-x'])).rejects.toThrow('did not start: ')
    await expect(start([process.execPath, '-e', 'process.exit(3)'])).rejects.toThrow(
      'stopped with exit code 3',
    )
    await expect(start([process.execPath, '-e', 'setInterval(() => {}, 9)'], 400)).rejects.toThrow(
      'did not answer in 400 ms',
    )
  }, 30_000)

  it('stops an app that ignores the first signal', async () => {
    const port = await freePort()
    const url = `http://127.0.0.1:${port}/`
    const server = `process.on('SIGTERM', () => {})
require('http').createServer((q, s) => s.end('ok')).listen(${port})`
    const stop = await startApp([process.execPath, '-e', server], root(), url, 10_000)
    await stop()
    await expect(fetch(url)).rejects.toThrow()
  }, 20_000)
})
