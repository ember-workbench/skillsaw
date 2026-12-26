import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'
import { assetDir } from '../../src/core/paths'
import { diagramDiff, diagramElements } from '../../src/prd/diagrams'
import { workGantt } from '../../src/prd/diagrams-mermaid'

const els = (code: string) => {
  const found = diagramElements(code)
  return found ? [...found].sort() : null
}
const sorted = (...names: string[]) => names.sort()

describe('diagramElements', () => {
  it('flowchart', () => {
    const code =
      'flowchart LR\n  P([Member]) --> U((Send a file))\n  U --> V{Over 100 MB?}\n' +
      '  V -- yes --> C[Chunked upload]:::added\n  V -->|no| S[Single PUT]\n  subgraph API\n    C\n    S\n  end\n' +
      '  classDef added fill:#fff\n  click C call x()\n  S & C --> Done'
    expect(els(code)).toEqual(sorted('P', 'U', 'V', 'C', 'S', 'API', 'Done'))
  })

  it('sequence', () => {
    const code =
      'sequenceDiagram\n  autonumber\n  participant B as Browser\n  actor U\n  B->>API: POST\n' +
      '  activate API\n  API-->>B: urls\n  loop each\n    B-)S3: put\n  end\n' +
      '  Note over B,API: note\n  U-xB: cancel'
    expect(els(code)).toEqual(sorted('B', 'U', 'API', 'S3', '1', '2', '3', '4'))
  })

  it('class', () => {
    const code =
      'classDiagram\n  class Upload {\n    +int id\n    +start() None\n  }\n  class UploadPart\n' +
      '  Upload "1" --> "*" UploadPart : parts\n  Service ..> Upload\n  Base <|-- Service\n' +
      '  Upload : +str status\n  cssClass "UploadPart" added'
    expect(els(code)).toEqual(sorted('Upload', 'UploadPart', 'Service', 'Base'))
  })

  it('state', () => {
    const code =
      'stateDiagram-v2\n  [*] --> Pending\n  Pending --> Receiving: go\n' +
      '  state Receiving {\n    [*] --> Sending\n' +
      '    Sending --> Confirmed\n  }\n  state "Long name" as Paused\n  Paused : waiting\n  Confirmed --> [*]\n' +
      '  class Paused added\n  note right of Pending : hi'
    expect(els(code)).toEqual(sorted('Pending', 'Receiving', 'Sending', 'Confirmed', 'Paused'))
  })

  it('er', () => {
    const code =
      'erDiagram\n  TEAM ||--o{ UPLOAD : has\n  UPLOAD ||--o{ UPLOAD_PART : "confirmed parts"\n' +
      '  UPLOAD {\n    int id PK\n  }\n  NOTE { string body }\n  TEAM }|..|{ TAG : labels'
    expect(els(code)).toEqual(sorted('TEAM', 'UPLOAD', 'UPLOAD_PART', 'NOTE', 'TAG'))
  })

  it('does not read the text of a block note as states', () => {
    const code =
      'stateDiagram-v2\n  [*] --> Pending\n  note right of Pending\n    Retry: keep the same upload id\n' +
      '    Done --> Again\n  end note\n  note left of Pending : one line\n  Pending --> Sent'
    expect(els(code)).toEqual(sorted('Pending', 'Sent'))
  })

  it('keeps flowchart ids that end in an arrowhead letter', () => {
    expect(els('flowchart LR\n  Repo-->Inbox\n  Inbox-->DB')).toEqual(sorted('Repo', 'Inbox', 'DB'))
    expect(els('flowchart LR\n  A --o B\n  C --x D')).toEqual(sorted('A', 'B', 'C', 'D'))
  })

  it('reads semicolons and the one-line form', () => {
    expect(els('graph TD;\n  A-->B;\n  B-->C;')).toEqual(sorted('A', 'B', 'C'))
    expect(els('graph TD; A-->B; B-->C')).toEqual(sorted('A', 'B', 'C'))
  })

  it('keeps a semicolon in a quoted label', () => {
    expect(els('flowchart LR\n  A["First; then retry"] --> B[Done]')).toEqual(sorted('A', 'B'))
    expect(els('flowchart LR\n  subgraph "a; b"\n    A\n  end')).toEqual(sorted('A'))
  })

  it('reads a quoted subgraph, a dashed label, acc lines and a hexagon', () => {
    const code =
      'flowchart LR\n  accTitle: Upload flow\n  accDescr: How uploads move\n  subgraph "My group"\n' +
      '    A -- re-try --> B\n  end\n  B --> Hex{{Decide}}\n  Hex --> F>Flag]\n  F --> Db@{ shape: cyl }'
    expect(els(code)).toEqual(sorted('A', 'B', 'Hex', 'F', 'Db'))
  })

  it('keeps ids with a hyphen that start as a keyword', () => {
    const code = 'flowchart LR\n  end-svc --> B\n  style-guide --> C\n  click-handler --> D'
    expect(els(code)).toEqual(sorted('end-svc', 'B', 'style-guide', 'C', 'click-handler', 'D'))
  })

  it('ignores acc lines in a class diagram', () => {
    expect(els('classDiagram\n  accTitle: Classes\n  A --> B')).toEqual(sorted('A', 'B'))
  })

  it('keeps state names that start as a keyword', () => {
    const code =
      'stateDiagram-v2\n  classified --> noted\n  directional : x\n  upload_start --> [*]'
    expect(els(code)).toEqual(sorted('classified', 'noted', 'directional', 'upload_start'))
  })

  it('ignores front matter', () => {
    expect(els('\n  ---\n  title: Flow\n  ---\n  flowchart LR\n    A --> B\n')).toEqual(
      sorted('A', 'B'),
    )
  })

  it('ignores front matter with a config for the diagram type', () => {
    const front = (type: string) => `---\nconfig:\n  ${type}:\n    curve: linear\n---\n${type}`
    expect(els(`${front('flowchart')} LR\n  A --> B`)).toEqual(['A', 'B'])
    expect(els(`${front('gantt')}\n  section Team\n  One :a, 3d`)).toEqual(['One', 'Team'])
    expect(els('---\nflowchart: no end')).toBeNull()
  })

  it('gantt tasks and sections', () => {
    const code =
      'gantt\n  title Rollout\n  dateFormat YYYY-MM-DD\n  axisFormat %b %d\n  excludes weekends\n' +
      '  section Backend\n  Model and API :a1, 2026-11-02, 5d\n  Cleanup job   :after a1, 3d\n' +
      '  section Frontend\n  Uploader behind flag :crit, b1, 2026-11-04, 6d'
    expect(els(code)).toEqual(
      sorted('Backend', 'Frontend', 'Model and API', 'Cleanup job', 'Uploader behind flag'),
    )
  })

  it('gives null for a type with no element rules', () => {
    expect(els('journey\n  title X\n  section A\n    Step: 5: Me')).toBeNull()
  })
})

const ER_NOW =
  'erDiagram\n  TEAM ||--o{ SOURCE : has\n  TEAM ||--o{ OLD : had\n  SOURCE {\n    string role\n  }'
const ER_NEXT =
  'erDiagram\n  TEAM ||--o{ SOURCE : has\n  SOURCE ||--o{ NOTE : notes\n' +
  '  SOURCE {\n    string role\n    int type_id\n  }\n  NOTE { int id }'
const CLASS_NOW =
  'classDiagram\n  class Viewer {\n    +page\n  }\n  class Pad\n  class Old\n  Viewer --> Pad\n  Viewer --> Old'
const CLASS_NEXT =
  'classDiagram\n  class Viewer {\n    +page\n    +zoomLevel\n  }\n  class Pad\n' +
  '  class Manager {\n    +load()\n  }\n  Viewer --> Pad\n  Pad --> Manager : modes'

describe('diagramDiff', () => {
  it('marks added, changed and removed entities and classes', () => {
    expect(diagramDiff('erDiagram', ER_NOW, ER_NEXT)).toEqual({
      added: ['NOTE'],
      changed: ['SOURCE'],
      removed: ['OLD'],
    })
    expect(diagramDiff('classDiagram', CLASS_NOW, CLASS_NEXT)).toEqual({
      added: ['Manager'],
      changed: ['Viewer'],
      removed: ['Old'],
    })
  })
})

// The functions of prd.js that do not use the DOM, between the `// skillsaw:pure` markers.
describe('diagramDiff with front matter', () => {
  it('reads no class from the front matter', () => {
    const code = (title: string) =>
      `---\ntitle: ${title}\n---\nclassDiagram\n  class A {\n    +x\n  }`
    const none = { added: [], changed: [], removed: [] }
    expect(diagramDiff('classDiagram', code('Now'), code('Next'))).toEqual(none)
  })
})

describe('prd.js pure functions', () => {
  const source = readFileSync(assetDir('prd', 'prd.js'), 'utf8')
  const pure = /\/\/ skillsaw:pure\n([\s\S]*?)\/\/ \/skillsaw:pure/.exec(source)
  const js = (expr: string): unknown => new Function(`${pure?.[1] ?? ''}\nreturn ${expr}`)()

  it('has a pure block', () => {
    expect(pure).not.toBeNull()
  })

  it('gives the same diff as the check', () => {
    const args = (a: string, b: string) => `${JSON.stringify(a)}, ${JSON.stringify(b)}`
    expect(js(`diagramDiff('erDiagram', ${args(ER_NOW, ER_NEXT)})`)).toEqual(
      diagramDiff('erDiagram', ER_NOW, ER_NEXT),
    )
    expect(js(`diagramDiff('classDiagram', ${args(CLASS_NOW, CLASS_NEXT)})`)).toEqual(
      diagramDiff('classDiagram', CLASS_NOW, CLASS_NEXT),
    )
  })

  it('makes a gantt from the work items, by team, with bars as long as the points', () => {
    const items = [
      { id: 'WI-1', title: 'Model: setup', team: 'Backend', estimate: 3, depends: [] },
      { id: 'WI-2', title: 'Uploader', team: 'Frontend', estimate: 5, depends: ['WI-1'] },
      { id: 'WI-3', title: 'Cleanup', team: 'Backend', estimate: 0, depends: ['WI-1', 'WI-2'] },
    ]
    const code = js(`workGantt(${JSON.stringify(items)})`) as string
    expect(code).toContain('\ngantt\n')
    expect(code.indexOf('section Backend')).toBeLessThan(code.indexOf('section Frontend'))
    expect(code).toContain('WI-1 :wi1, 2026-01-05, 3d')
    expect(code).toContain('WI-2 :wi2, after wi1, 5d')
    expect(code).toContain('WI-3 :wi3, after wi1 wi2, 1d')
    expect(code).toContain('barHeight')
    // `skillsaw markdown` makes the gantt with no browser: the copy in the CLI gives the same text.
    expect(workGantt(items)).toBe(code)
    const odd = [{ id: 'WI-7', title: '', team: '', estimate: Number.NaN, depends: [] }]
    expect(workGantt(odd)).toBe(js(`workGantt(${JSON.stringify(odd)})`))
  })

  it('puts the diff classes after the declaration, not into front matter', () => {
    const code =
      '---\nconfig:\n  flowchart:\n    curve: basis\n---\nflowchart LR\n  A:::added --> B'
    expect(js(`${JSON.stringify(code)}.match(DIFF_TYPES)[0].trim()`)).toBe('flowchart LR')
    expect(js(`'classDiagram\\n  class A'.match(DIFF_TYPES)[0]`)).toBe('classDiagram')
  })
})
