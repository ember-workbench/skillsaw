import { describe, expect, it } from 'vitest'
import { reviewMarkdown, type ResponseRecord, type Review } from '../../src/design-review/core'
import { sample } from './helpers'

const review: Review = sample({
  context: 'The shelf has 400 holds on a busy day.',
  steps: [
    {
      ...sample().steps[0]!,
      evidence: [{ ref: 'src/app.ts:2' }, { ref: 'FR-1', href: '../../prd/x/index.html#FR-1' }],
      source: { prd: 'DEC-1' },
    },
    {
      id: 'flow',
      section: 'Screens',
      type: 'compare',
      title: 'The pick flow',
      prompt: 'Do you accept the flow?',
      reason: 'One step less.',
      variants: [
        {
          key: 'proposal',
          label: 'The flow',
          stage: { kind: 'mermaid', text: 'flowchart LR\n  A --> B' },
        },
      ],
    },
    sample().steps[1]!,
  ],
})

const record = (reviewer: string, answers: ResponseRecord['answers']): ResponseRecord => ({
  reviewer,
  role: 'design',
  round: 1,
  answers,
  updated: '2026-12-03T10:00:00.000Z',
})

describe('reviewMarkdown', () => {
  it('writes each step under its section, with its stages, choices and evidence', () => {
    const text = reviewMarkdown(review)
    expect(text).toContain('## Context\n\nThe shelf has 400 holds on a busy day.')
    expect(text).toContain(
      '## Screens\n\n### The shelf list\n\n*Step `shelf`, compare.* Which list is easier to scan?',
    )
    expect(text).toContain(
      '#### proposed: Proposed\n\n[Mock-up: ../../../mock/b.html#view=grid](../../../mock/b.html#view=grid)',
    )
    expect(text).toContain('**Choices:**\n\n- Use proposed\n- Keep current\n- Needs change')
    expect(text).toContain(
      '**Evidence:**\n\n- `src/app.ts:2`\n- [`FR-1`](../../prd/x/index.html#FR-1)',
    )
    expect(text).toContain('**Source:** prd DEC-1')
    expect(text).toContain('#### proposal: The flow\n\n```mermaid\nflowchart LR\n  A --> B\n```')
    // One section heading for the two steps of "Screens".
    expect(text.match(/## Screens/g)).toHaveLength(1)
    expect(text).toContain('## Other\n\n### Anything else')
    expect(text).not.toContain('**Results:**')
  })

  it('writes a link target with a space or an angle bracket so that Markdown can read it', () => {
    const evidence = [
      { ref: 'a', href: 'my page.html' },
      { ref: 'b', href: 'x<y>.html' },
    ]
    const text = reviewMarkdown(sample({ steps: [{ ...sample().steps[0]!, evidence }] }))
    expect(text).toContain('- [`a`](<my page.html>)\n- [`b`](<x%3Cy%3E.html>)')
  })

  it('writes the results of the records, with the name that the page gives each reviewer', () => {
    const records = [
      record('u_1', { shelf: { value: 'proposed', time: '2026-12-03T10:00:00.000Z' } }),
      record('name:Ana Lee', {
        shelf: { value: 'change', note: 'Bigger names.', time: '2026-12-03T10:00:00.000Z' },
        words: { value: 'Add a print view.', time: '2026-12-03T10:00:00.000Z' },
      }),
    ]
    const text = reviewMarkdown(review, records, id => (id === 'u_1' ? 'Sam' : id.slice(5)))
    expect(text).toContain(
      '**Results:** 2 answers, split\n\n- Use proposed: 1\n- Keep current: 0\n- Needs change: 1\n- Note (design, Ana Lee, Needs change): Bigger names.',
    )
    expect(text).toContain('**Results:** 1 answer\n\n- design, Ana Lee: Add a print view.')
  })
})
