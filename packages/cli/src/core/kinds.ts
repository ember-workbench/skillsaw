/**
 * The artifact types that skillsaw builds. Each type has one folder of pages and one index.
 * `emoji` marks the kind in the heading of its index. `skill` is the skill that writes the pages
 * of the type. A type with no skill has pages that a person writes: its command makes and builds
 * them.
 */
export const KINDS = {
  idea: {
    label: 'Idea',
    emoji: '\u{1F4A1}',
    title: 'Ideas',
    dir: 'docs/ideas',
    skill: 'idea',
  },
  adr: {
    label: 'ADR',
    emoji: '⚖️',
    title: 'Architecture decision records',
    dir: 'docs/adr',
    skill: 'adr',
  },
  prd: {
    label: 'PRD',
    emoji: '\u{1F4CB}',
    title: 'Product requirements',
    dir: 'docs/prd',
    skill: 'prd',
  },
  'one-pager': {
    label: 'One-pager',
    emoji: '\u{1F4C4}',
    title: 'Release one-pagers',
    dir: 'docs/one-pagers',
    skill: 'one-pager',
  },
  walkthrough: {
    label: 'Walkthrough',
    emoji: '\u{1F3AC}',
    title: 'Walkthroughs',
    dir: 'docs/walkthroughs',
    skill: 'walkthrough',
  },
  quality: {
    label: 'Quality report',
    emoji: '\u{1F9EA}',
    title: 'Code quality reports',
    dir: 'docs/quality',
    skill: 'code-quality',
  },
  'design-review': {
    label: 'Design review',
    emoji: '\u{1F5F3}️',
    title: 'Design reviews',
    dir: 'docs/design-reviews',
    skill: 'design-review',
  },
  triage: {
    label: 'Triage',
    emoji: '\u{1F9F9}',
    title: 'Triage runs',
    dir: 'docs/triage',
    skill: 'triage',
  },
  note: {
    label: 'Note',
    emoji: '\u{1F5D2}️',
    title: 'Notes',
    dir: 'docs/notes',
  },
  'qa-steps': {
    label: 'Q/A steps',
    emoji: '✅',
    title: 'Q/A steps',
    dir: 'docs/qa-steps',
    skill: 'qa-steps',
  },
  bug: {
    label: 'Bug report',
    emoji: '\u{1F41E}',
    title: 'Bug reports',
    dir: 'docs/bugs',
    skill: 'bug-report',
  },
} as const

export type Kind = keyof typeof KINDS

export function isKind(value: string): value is Kind {
  return Object.hasOwn(KINDS, value)
}
