// A `.gts` or `.gjs` file is TypeScript or JavaScript with `<template>` blocks. lizard does not
// read the blocks, so skillsaw gives lizard a copy without them and counts each block here.
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, extname, join } from 'node:path'
import type { Fn } from './health'

/** The extension of the copy that lizard reads. */
const COPY_EXT: Record<string, string> = { '.gts': '.ts', '.gjs': '.js' }
export const copyExt = (file: string) => COPY_EXT[extname(file).toLowerCase()]

// shortcut: the text `<template>` in a string or a comment is read as a block; use the
// `content-tag` parser if a real file shows this.
const TEMPLATE = /<template>[\s\S]*?<\/template>/g
const COMMENT = /\{\{!--[\s\S]*?--\}\}|\{\{![\s\S]*?\}\}|<!--[\s\S]*?-->/g
const BLOCK = 'if|unless|each|each-in'
const BRANCH = new RegExp(
  `\\{\\{~?#(?:${BLOCK})\\b|\\{\\{~?else (?:if|unless)\\b|[({]~?\\s*(?:if|unless|and|or)\\s`,
  'g',
)
const EDGE = new RegExp(`\\{\\{~?([#/])(?:${BLOCK})\\b`, 'g')
const lines = (text: string) => text.replace(/[^\n]/g, '')

/** The source with each template replaced by `""`. Each line keeps its number. */
export function blank(source: string): string {
  return source.replace(TEMPLATE, m => '""' + lines(m))
}

function nesting(text: string): number {
  let depth = 0
  let deepest = 0
  for (const m of text.matchAll(EDGE)) {
    depth = Math.max(0, depth + (m[1] === '#' ? 1 : -1))
    deepest = Math.max(deepest, depth)
  }
  return deepest
}

/** One function for each template: a branch for each block and each inline helper with a condition. */
export function templateFns(source: string): Fn[] {
  return [...source.matchAll(TEMPLATE)].map(m => {
    const text = m[0].replace(COMMENT, lines)
    const line = lines(source.slice(0, m.index)).length + 1
    const owner = /(?:const|let|var)\s+(\w+)[^=;]*=\s*$/.exec(source.slice(0, m.index))?.[1]
    return {
      name: owner ? `template ${owner}` : 'template',
      line,
      end: line + lines(m[0]).length,
      floc: text.split('\n').filter(l => l.trim()).length,
      cc: 1 + (text.match(BRANCH)?.length ?? 0),
      param: 0,
      nest: nesting(text),
      template: true,
    }
  })
}

/**
 * Writes the copies of the files into a new folder. `done` removes the folder.
 * A file that is not there (deleted at this side) gets no copy.
 */
export function copies(cwd: string, files: string[]) {
  const dir = mkdtempSync(join(tmpdir(), 'skillsaw-embedded-'))
  const sources: Record<string, string> = {}
  for (const file of files) {
    try {
      sources[file] = readFileSync(join(cwd, file), 'utf8')
    } catch {
      continue
    }
    const copy = join(dir, file + copyExt(file))
    mkdirSync(dirname(copy), { recursive: true })
    writeFileSync(copy, blank(sources[file]!))
  }
  return { dir, sources, done: () => rmSync(dir, { recursive: true, force: true }) }
}
