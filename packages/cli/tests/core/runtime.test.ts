import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { buildText, inlineJs } from '../../src/core/runtime'

const root = mkdtempSync(join(tmpdir(), 'skillsaw-'))
const page = (body = '<h1>T</h1>') =>
  `<!doctype html><title>T</title><!-- skillsaw:style --><!-- /skillsaw:style -->${body}<!-- skillsaw:script --><!-- /skillsaw:script -->`

describe('buildText', () => {
  it('puts the livery, the base styles and the base script into the markers', () => {
    const out = buildText(page(), { root })
    expect(out).toMatch(
      /<!-- skillsaw:style -->.*<style>.*--accent:.*<\/style>.*<!-- \/skillsaw:style -->/s,
    )
    expect(out).toMatch(
      /<!-- skillsaw:script -->.*<script>.*<\/script>.*<!-- \/skillsaw:script -->/s,
    )
    expect(out).toContain('<h1>T</h1>')
  })

  it('gives the same text when it runs two times', () => {
    const once = buildText(page(), { root })
    expect(buildText(once, { root })).toBe(once)
  })

  it('adds the styles and scripts of the kind after the base', () => {
    const out = buildText(page(), { root, css: ['.k{color:red}'], js: ['window.K=1'] })
    expect(out.indexOf('.k{color:red}')).toBeGreaterThan(out.indexOf('--accent:'))
    expect(out).toContain('window.K=1')
  })

  it('adds the Markdown view after the base script and before the scripts of the kind', () => {
    const out = buildText(page(), { root, js: ['window.K=1'] })
    const base = out.indexOf('data.markdownFor')
    const markdown = out.indexOf('window.SkillsawMarkdown = ')
    expect(base).toBeGreaterThan(-1)
    expect(markdown).toBeGreaterThan(base)
    expect(out.indexOf('window.K=1')).toBeGreaterThan(markdown)
  })

  it('leaves the Markdown view out of a page that is not a document', () => {
    const out = buildText(page(), { root, markdown: false })
    expect(out).not.toContain('window.SkillsawMarkdown = ')
  })

  it('adds the share control after the scripts of the kind', () => {
    const out = buildText(page(), { root, js: ['window.K=1'] })
    expect(out.indexOf('window.SkillsawShare = {')).toBeGreaterThan(out.indexOf('window.K=1'))
  })

  it('leaves the share control out of a page that is not a document', () => {
    const out = buildText(page(), { root, markdown: false })
    expect(out).not.toContain('window.SkillsawShare = {')
  })

  it('puts the embed mark in the style block, before the styles, so it runs in the head', () => {
    const out = buildText(page(), { root })
    const style = /<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/.exec(out)![0]
    expect(style).toContain("root.setAttribute('data-sk-embed', '')")
    expect(style.indexOf('data-sk-embed')).toBeLessThan(style.indexOf('<style>'))
  })

  it('leaves the embed mark out of a page that is not a document', () => {
    const out = buildText(page(), { root, markdown: false })
    expect(/<!-- skillsaw:style -->[\s\S]*?<!-- \/skillsaw:style -->/.exec(out)![0]).not.toContain(
      '<script>',
    )
  })

  it('links the web fonts of the livery, before the styles', () => {
    const repo = mkdtempSync(join(tmpdir(), 'skillsaw-'))
    mkdirSync(join(repo, '.skillsaw'))
    const livery = { fontsUrl: 'https://fonts.x.test/css?a=b' }
    writeFileSync(join(repo, '.skillsaw/config.json'), JSON.stringify({ livery }))
    expect(
      buildText(page(), { root: repo, markdown: false, vendor: ['<i></i>', '<b></b>'] }),
    ).toMatch(
      /"><link rel="stylesheet" href="https:\/\/fonts\.x\.test\/css\?a=b"><style>[\s\S]*<!-- skillsaw:script --><i><\/i>\n<b><\/b><script>\nwindow\.SKILLSAW=/,
    )
  })

  it('throws when a marker is missing', () => {
    expect(() => buildText('<h1>T</h1>', { root })).toThrow(/skillsaw:style/)
  })

  it('reports a missing closing marker', () => {
    const incomplete = page().replace('<!-- /skillsaw:script -->', '')
    expect(() => buildText(incomplete, { root })).toThrow(/markers/)
  })
})

describe('inlineJs', () => {
  it('makes a script end tag in a string safe', () => {
    expect(inlineJs('const a = "</script>"')).toBe('const a = "\\x3C/script>"')
  })
})
