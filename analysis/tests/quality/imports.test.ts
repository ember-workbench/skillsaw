import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { importGraph } from '../../src/quality/imports'
import { measure } from '../../src/quality/measure'
import { fakeRun, pyRepo, write } from './helpers'

function app(): string {
  const root = mkdtempSync(join(tmpdir(), 'skillsaw-imports-'))
  // A tsconfig can have comments and a comma after the last item.
  write(
    root,
    'frontend/tsconfig.json',
    '{\n  // the app\n  "compilerOptions": {\n    "paths": {\n      "my-app/*": ["./app/*", "./lib/extra/*"], /* two roots */\n    },\n  },\n}\n',
  )
  write(
    root,
    'frontend/app/components/card.gts',
    "import Component from '@glimmer/component'\n" +
      "import { money } from 'my-app/utils/money'\n" +
      "import type { Row } from '../models'\n" +
      "import { extra } from 'my-app/extra'\n" +
      "import './card.css'\n" +
      "const lazy = () => import('./lazy.js')\n" +
      'export default class Card extends Component {\n  <template>{{money @row}}</template>\n}\n',
  )
  write(root, 'frontend/app/components/lazy.ts', 'export const lazy = 1\n')
  write(root, 'frontend/app/utils/money.ts', "export { round } from './round'\n")
  write(
    root,
    'frontend/app/utils/round.js',
    "const fs = require('node:fs')\nexport const round = 1\n",
  )
  write(root, 'frontend/app/models/index.ts', 'export interface Row {}\n')
  write(root, 'frontend/lib/extra/extra.ts', 'export const extra = 1\n')
  write(root, 'frontend/app/types.d.ts', "import './components/lazy'\n")
  write(root, 'frontend/node_modules/x/index.js', "import './y'\n")
  write(root, 'frontend/dist/out.js', "import './y'\n")
  return root
}

describe('importGraph', () => {
  it('uses the captured part of an alias as a literal file name', () => {
    const root = app()
    write(root, 'frontend/app/loader.ts', String.raw`import { name } from 'my-app/$&'`)
    write(root, 'frontend/app/$&.ts', 'export const name = 1\n')
    expect(importGraph(root).deps['frontend/app/loader.ts']).toEqual(['frontend/app/$&.ts'])
  })

  it('gives the project imports of each module, with aliases and .gts files', () => {
    expect(importGraph(app()).deps).toEqual({
      'frontend/app/components/card.gts': [
        'frontend/app/utils/money.ts',
        'frontend/app/models/index.ts',
        'frontend/lib/extra/extra.ts',
        'frontend/app/components/lazy.ts',
      ],
      'frontend/app/components/lazy.ts': [],
      'frontend/app/models/index.ts': [],
      'frontend/app/utils/money.ts': ['frontend/app/utils/round.js'],
      'frontend/app/utils/round.js': [],
      'frontend/lib/extra/extra.ts': [],
    })
  })

  it('gives an empty graph for a folder that is absent', () => {
    expect(importGraph('/nope/skillsaw').deps).toEqual({})
  })
})

describe('the coupling of TypeScript', () => {
  it('needs no tool', () => {
    const root = pyRepo()
    write(root, 'web/a.ts', "import { b } from './b'\nexport const a = b\n")
    write(root, 'web/b.ts', 'export const b = 1\n')
    const m = measure(root, { base: 'main', run: fakeRun(root, []) })
    const file = (path: string) => m.files.find(f => f.path === path)!
    expect(file('web/a.ts').head).toMatchObject({ ce: 1, ca: 0, instability: 1 })
    expect(file('web/b.ts').head).toMatchObject({ ce: 0, ca: 1, instability: 0 })
    // The Python tool is absent. The graph of TypeScript does not hide that.
    expect(m.notMeasured.filter(n => n.metrics.includes('CQ-COUP'))).toMatchObject([
      { language: 'python', tool: 'ruff' },
    ])
  })
})
