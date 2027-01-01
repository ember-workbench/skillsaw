import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { DEFAULT_LIVERY, docsDir, loadConfig, saveConfig } from '../../src/core/config'
import { parse } from '../../src/core/html'
import { faviconUri, liveryCss, logoMarkup, safeSvg } from '../../src/core/livery'

function repo(config?: unknown): string {
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw-'))
  if (config) {
    mkdirSync(join(dir, '.skillsaw'))
    writeFileSync(join(dir, '.skillsaw', 'config.json'), JSON.stringify(config))
  }
  return dir
}

describe('loadConfig', () => {
  it('gives the neutral livery and default folders when there is no file', () => {
    const c = loadConfig(repo())
    expect(c.exists).toBe(false)
    expect(c.livery).toEqual(DEFAULT_LIVERY)
    expect(docsDir(c, 'adr')).toBe('docs/adr')
    expect(docsDir(c, 'one-pager')).toBe('docs/one-pagers')
  })

  it('merges the file over the defaults', () => {
    const c = loadConfig(
      repo({ livery: { name: 'Acme', accent: '#e11d48' }, docs: { adr: 'adrs' } }),
    )
    expect(c.exists).toBe(true)
    expect(c.livery.name).toBe('Acme')
    expect(c.livery.accent).toBe('#e11d48')
    expect(c.livery.fontSans).toBe(DEFAULT_LIVERY.fontSans)
    expect(docsDir(c, 'adr')).toBe('adrs')
    expect(docsDir(c, 'prd')).toBe('docs/prd')
  })

  it('puts a kind with no docs key next to the other folders, not into docs/', () => {
    const c = loadConfig(
      repo({ docs: { adr: 'skillsaw/adr', prd: 'skillsaw/prd', 'one-pager': 'skillsaw/plans' } }),
    )
    expect(docsDir(c, 'design-review')).toBe('skillsaw/design-reviews')
    expect(docsDir(c, 'quality')).toBe('skillsaw/quality')
    expect(c.docsSource).toMatchObject({
      adr: 'config',
      'design-review': 'parent',
    })
    const mixed = loadConfig(repo({ docs: { adr: 'a/adr', prd: 'b/prd' } }))
    expect(docsDir(mixed, 'quality')).toBe('docs/quality')
    expect(mixed.docsSource.quality).toBe('default')
    const deep = loadConfig(repo({ docs: { adr: 'x/y/adr', prd: 'x/z/prd' } }))
    expect(docsDir(deep, 'quality')).toBe('x/quality')
  })

  it('refuses an accent that is not a hex colour', () => {
    expect(() => loadConfig(repo({ livery: { accent: 'red;}' } }))).toThrow(/accent/)
  })

  it('refuses a docs folder that leaves the repo', () => {
    expect(() => loadConfig(repo({ docs: { adr: '../out' } }))).toThrow(/docs\.adr/)
  })

  it('saves and keeps keys it does not know', () => {
    const dir = repo({ custom: { a: 1 } })
    saveConfig(dir, { livery: { name: 'Acme' } })
    const c = loadConfig(dir)
    expect(c.livery.name).toBe('Acme')
    expect(c.raw.custom).toEqual({ a: 1 })
  })
})

describe('livery', () => {
  it('writes the accent for light and dark as CSS variables', () => {
    const css = liveryCss({ ...DEFAULT_LIVERY, accent: '#e11d48', accentDark: '#fb7185' })
    expect(css).toContain('--accent:#e11d48')
    expect(css).toContain('--accent:#fb7185')
    expect(css).toContain(':root[data-theme="dark"]')
  })

  it('gives the name as the logo when there is no logo file', () => {
    expect(logoMarkup({ ...DEFAULT_LIVERY, name: 'A<b' }, '/nowhere')).toBe(
      '<span class="brand-name">A&lt;b</span>',
    )
  })

  it('adds the missing namespace to a legacy SVG logo', () => {
    const dir = repo()
    writeFileSync(
      join(dir, 'logo.svg'),
      '<?xml version="1.0"?><svg onload="x()"><script>x</script><g/></svg>',
    )
    const html = logoMarkup({ ...DEFAULT_LIVERY, name: 'Acme', logo: 'logo.svg' }, dir)
    const encoded = /data:image\/svg\+xml;base64,([^"]+)/.exec(html)?.[1]
    const svg = Buffer.from(encoded!, 'base64').toString()
    expect(parse(svg).findAll('svg')[0]?.attrs.xmlns).toBe('http://www.w3.org/2000/svg')
    expect(svg).not.toMatch(/<script|onload/)
    expect(html).toContain('Acme')
  })
})

describe('the checks of the config', () => {
  it.each([
    [{ livery: { accentDark: 'red' } }, 'livery.accentDark must be a colour such as #fb7185'],
    [{ livery: { fontSans: 'a{}' } }, 'livery.fontSans must be a list of font names'],
    [{ livery: { fontsUrl: 'http://x.test/a' } }, 'livery.fontsUrl must be an https URL'],
    [{ livery: { logo: '../logo.svg' } }, 'livery.logo must be a path inside the repo'],
    [
      { publish: { target: 'x' } },
      'publish.target must be one of: claude, lumberyard, notion, linear',
    ],
    [{ docs: { tree: '/kb' } }, 'docs.tree must be a path inside the repo'],
  ])('refuses %j', (config, message) => {
    expect(() => loadConfig(repo(config))).toThrow(`.skillsaw/config.json: ${message}`)
  })

  it('refuses a file that is not a JSON object', () => {
    for (const text of ['[]', 'null', '3', '{']) {
      const dir = repo({ a: 1 })
      writeFileSync(join(dir, '.skillsaw/config.json'), text)
      expect(() => loadConfig(dir), text).toThrow('.skillsaw/config.json is not valid JSON')
    }
  })

  it('reads a docs folder with a slash at its end as the same folder with none', () => {
    const c = loadConfig(repo({ docs: { adr: 'kb/adr/', prd: './kb/prd', tree: 'kb//' } }))
    expect([c.docs.adr, c.docs.prd, c.docs['one-pager'], c.tree]).toEqual([
      'kb/adr',
      'kb/prd',
      'kb/one-pagers',
      'kb',
    ])
  })
})

describe('the logo', () => {
  const logo = (name: string, text: string) => {
    const root = repo()
    writeFileSync(join(root, name), text)
    return { l: { ...DEFAULT_LIVERY, name: 'Acme', logo: name }, root }
  }

  it('uses an isolated SVG image with its own styles and fragment references', () => {
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">' +
      '<style>.mark{fill:currentColor}</style><defs><path id="mark" d="M0 0h64v64z"/></defs>' +
      '<use class="mark" href="#mark"/></svg>'
    const brand = logo('mark.svg', svg)
    const html = logoMarkup(brand.l, brand.root)
    expect(html).toContain('<img alt="" src="data:image/svg+xml;base64,')
    expect(html).not.toContain('<svg')
    const bytes = /base64,([^"]+)/.exec(html)?.[1]
    expect(Buffer.from(bytes!, 'base64').toString()).toBe(svg)
  })

  it('keeps local references and rejects external SVG references for inline use', () => {
    const svg =
      '<svg><use href="#mark"/><use href="https://example.org/mark.svg#mark"/>' +
      '<rect fill="url(https://example.org/paint.svg#gradient)"/><style>.mark{color:red}</style></svg>'
    const cleaned = safeSvg(svg)
    expect(cleaned).toContain('href="#mark"')
    expect(cleaned).not.toMatch(/example\.org|<style/)
  })

  it('goes into the page and the favicon as data, or not at all for an unknown type', () => {
    const png = logo('a.PNG', 'x')
    expect(logoMarkup(png.l, png.root)).toBe(
      '<span class="brand-mark"><img alt="" src="data:image/png;base64,eA=="></span><span class="brand-name">Acme</span>',
    )
    expect(faviconUri(png.l, png.root)).toBe('data:image/png;base64,eA==')
    const svg = logo('a.svg', '<?xml version="1.0"?><svg onload="x()"><path/></svg>\n')
    const icon = faviconUri(svg.l, svg.root)
    expect(icon).toMatch(/^data:image\/svg\+xml;base64,/)
    const xml = Buffer.from(icon.split(',')[1]!, 'base64').toString()
    expect(parse(xml).findAll('path')).toHaveLength(1)
    const txt = logo('a.txt', 'x')
    expect(logoMarkup(txt.l, txt.root)).toBe('<span class="brand-name">Acme</span>')
    const none = faviconUri(DEFAULT_LIVERY, txt.root)
    expect(faviconUri(txt.l, txt.root)).toBe(none)
    expect(faviconUri({ ...DEFAULT_LIVERY, logo: 'gone.svg' }, txt.root)).toBe(none)
  })

  it('removes the full value of an event', () => {
    const svg = safeSvg('<svg><path d="M0"onclick="if (a < b) x()"/></svg>')
    expect(parse(svg).findAll('path')[0]?.attrs).toEqual({ d: 'M0' })
  })

  it('keeps an SVG with no code as it is', () => {
    const plain =
      '<svg viewBox="0 0 1 1"><a href="#x" data-on="a"><text>on x</text></a><use xlink:href=\'#y\'/></svg>'
    const svg = safeSvg(` ${plain}\n`)
    expect(svg).toContain('viewBox="0 0 1 1"')
    const doc = parse(svg)
    expect(doc.findAll('a')[0]?.attrs).toEqual({ href: '#x', 'data-on': 'a' })
    expect(doc.findAll('use')[0]?.attrs).toEqual({ 'xlink:href': '#y' })
  })

  it.each([
    '<svg/onload=alert(1)></svg>',
    '<svg><path d="M0"onclick="alert(1)"/></svg>',
    '<svg><scr<script>x</script>ipt>alert(1)</script></svg>',
    '<svg><script>alert(1)</svg>',
    '<svg><a href="&#106;ava&#10;script:alert(1)"><text>x</text></a></svg>',
    '<svg><a href="&#106avascript&colon;alert(1)"><text>x</text></a></svg>',
    '<svg><a href="java&Tab;script&#58;alert(1)"><text>x</text></a></svg>',
    '<svg><a href="&#x6A;avascript:alert(1)"><text>x</text></a></svg>',
    '<svg><a href=javascript:alert(1)><text>x</text></a></svg>',
    '<svg><a><animate attributeName="href" values="#;javascript:alert(1)"/></a></svg>',
    '<svg><foreignObject><img src="x">alert(1)</svg>',
    // A text or a comment with the form of an attribute does not hide the code after it.
    '<svg><text> y="</text><image href=x onerror=alert(1)><text>"</text></svg>',
    `<svg><!-- a=' --><g onload=alert(1)></g><!-- ' --></svg>`,
    '<svg><text> y="</text><a href="javascript:alert(1)"><text>"</text></a></svg>',
    '<svg><text> y="</text><image/onerror=alert(1)><text>"</text></svg>',
    `<svg><!-- a=' --><a href="&#106;avascript:alert(1)">x</a><!-- ' --></svg>`,
    '<svg><path d="M0"onclick="if (a < b) alert(1)"/></svg>',
    `<svg><text> y=<image/onerror='alert(1)'/></text></svg>`,
    '<svg><g é=/y=" onload=alert(1) z=""/></svg>',
    '<svg><a é=/y=" href="javascript:alert(1)"><path/></a></svg>',
    '<svg><scriptx src="x"/><path/></svg>',
    '<svg></svg><script src="x"',
  ])('removes the code of %s', svg => {
    const clean = safeSvg(svg)
    expect(clean).not.toMatch(/<script|foreignobject|\bon\w+=|script(:|&|$)|href=.?(java|&#)/i)
    expect(clean).toMatch(/^<svg[\s\S]*<\/svg>$/)
  })
})
