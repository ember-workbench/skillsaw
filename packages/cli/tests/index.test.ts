import { describe, expect, it } from 'vitest'
import * as lib from '../src/index'

describe('the library entry', () => {
  it('exports the functions of each area', () => {
    const names = [
      ...['newAdr', 'checkAdr', 'checkAdrFile'],
      ...['newPrd', 'buildPrd', 'checkPrd', 'checkPrdFile'],
      ...['newOnePager', 'newUi', 'buildOnePager', 'checkOnePager', 'checkOnePagerFile'],
      ...['measure', 'table', 'writeReport', 'checkReport', 'readFindings', 'hints', 'resolveBase'],
      ...['newWalkthrough', 'buildWalkthrough', 'checkWalkthrough', 'capture', 'loadSteps'],
      ...['loadProfile', 'saveProfile', 'addCellLink', 'linkErrors'],
      ...['newNote', 'buildNote', 'checkNote', 'checkNoteFile', 'noteSlug'],
    ]
    for (const name of names)
      expect(typeof (lib as Record<string, unknown>)[name], name).toBe('function')
  })
})
