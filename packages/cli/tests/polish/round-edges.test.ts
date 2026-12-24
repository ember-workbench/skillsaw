import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { polishCommand } from '../../src/commands/polish'
import { appToken, readKey, type AppDeps } from '../../src/polish/app'
import { diffLines, unquote } from '../../src/polish/diff'
import type { Exec } from '../../src/polish/exec'
import { changedFiles, missingGuides, reviewGuides } from '../../src/polish/guides'
import { ledgerProblems, newLedger } from '../../src/polish/ledger'
import { postReview } from '../../src/polish/post'
import { readRecord, recordBlocks, type RoundRecord } from '../../src/polish/record'
import { buildPlan } from '../../src/polish/review'
import { roundSection } from '../../src/polish/round-section'
import { DIFF, HEAD, KEY, fakeExec, fakeFetch, fullRecord, record, type Call } from './helpers'
import { ladderRepo, reportPage, seedLadders, treeJson } from './ladder-fixture'
import { ledger } from './stack-fixture'

const temp = () => mkdtempSync(join(tmpdir(), 'polish-edges-'))

describe('the paths of a diff', () => {
  it('decodes each escape of git, and keeps a character that git does not escape', () => {
    expect(unquote('a\\"b\\\\c\\td\\ne')).toBe('a"b\\c\td\ne')
    expect(unquote('\\303\\251')).toBe('é')
    expect(unquote('é\u{1F4A1}\\"')).toBe('é\u{1F4A1}"')
    expect(unquote('\\a\\b\\v\\f\\r')).toBe('\u0007\b\v\f\r')
    expect(unquote('x\\')).toBe('x\u0000')
  })
})
