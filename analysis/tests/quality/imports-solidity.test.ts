import { describe, expect, it } from 'vitest'
import { solidityGraph } from '../../src/quality/imports-solidity'
import { treeOf } from './helpers'

const graph = (files: Record<string, string>) => solidityGraph(treeOf(files)).deps

describe('solidityGraph', () => {
  it('reads each form of an import', () => {
    expect(
      graph({
        'src/Vault.sol':
          'import "./A.sol";\nimport {B, C as D} from "./lib/B.sol";\nimport * as E from \'../src/E.sol\';\nimport "./F.sol" as F;\nimport {\n  G\n} from "./G.sol";\ncontract Vault {}\n',
        'src/A.sol': '',
        'src/lib/B.sol': '',
        'src/E.sol': '',
        'src/F.sol': '',
        'src/G.sol': '',
      })['src/Vault.sol'],
    ).toEqual(['src/A.sol', 'src/lib/B.sol', 'src/E.sol', 'src/F.sol', 'src/G.sol'])
  })

  it('does not read an import in a comment, and reads the import after it', () => {
    expect(
      graph({
        'A.sol': '// import "./B.sol";\n/* don\'t: import "./B.sol"; */\nimport "./C.sol"; // "\n',
        'B.sol': '',
        'C.sol': '',
      })['A.sol'],
    ).toEqual(['C.sol'])
  })

  it('uses the remappings of the nearest Foundry project, the longest prefix first', () => {
    expect(
      graph({
        'chain/foundry.toml': '[profile.default]\nremappings = [\n  "@token/=src/token/",\n]\n',
        'chain/remappings.txt': '@app/=src/\n@app/math/=src/utils/math/\nctx:@old/=src/old/\n',
        'chain/src/Vault.sol':
          'import "@token/T.sol";\nimport "@app/A.sol";\nimport "@app/math/M.sol";\nimport "@old/O.sol";\nimport "src/S.sol";\nimport "@openzeppelin/contracts/X.sol";\n',
        'chain/src/token/T.sol': '',
        'chain/src/A.sol': '',
        'chain/src/utils/math/M.sol': '',
        'chain/src/old/O.sol': '',
        'chain/src/S.sol': '',
      })['chain/src/Vault.sol'],
    ).toEqual([
      'chain/src/token/T.sol',
      'chain/src/A.sol',
      'chain/src/utils/math/M.sol',
      'chain/src/old/O.sol',
      'chain/src/S.sol',
    ])
  })

  it('has no node for a test, a package or the output of a build', () => {
    expect(
      Object.keys(
        graph({
          'src/A.sol': '',
          'src/A.t.sol': '',
          'test/B.sol': '',
          'node_modules/p/P.sol': '',
          'artifacts/X.sol': '',
        }),
      ),
    ).toEqual(['src/A.sol'])
  })
})
