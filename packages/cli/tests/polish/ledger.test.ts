import { describe, expect, it } from 'vitest'
import { ledgerProblems, ledgerSlug, newLedger, type Ledger } from '../../src/polish/ledger'
import { ledger } from './stack-fixture'

const problems = (change: (l: Ledger) => void) => {
  const l = ledger()
  change(l)
  return ledgerProblems(JSON.parse(JSON.stringify(l)))
}

describe('the ledger of a stack', () => {
  it('makes the folder name from the top branch', () => {
    expect(ledgerSlug('feat/joe/Orders Filter')).toBe('stack-feat-joe-Orders-Filter')
  })

  it('starts at round 0 with the stack and empty lists', () => {
    const l = newLedger([{ number: 1, head: 'a', base: 'main' }], undefined)
    expect(l).toEqual({
      version: 1,
      trunk: 'main',
      round: 0,
      branches: [{ branch: 'a', base: 'main', pr: 1 }],
      waves: [],
      contracts: [],
      messages: [],
      decisions: [],
    })
  })

  it('keeps the title of a pull request, and accepts a report that is a link or a page key', () => {
    const l = newLedger([{ number: 1, head: 'a', base: 'main', title: 'Add a' }], undefined)
    expect(l.branches).toEqual([{ branch: 'a', base: 'main', pr: 1, title: 'Add a' }])
    expect(problems(l => (l.report = 'quality/2026-12-10-stack-orders-filter'))).toEqual([])
    expect(problems(l => (l.report = 'https://claude.ai/code/artifact/abc'))).toEqual([])
    expect(problems(l => (l.waves[0]!.restored = true))).toEqual([])
    expect(problems(l => (l.report = 'docs/quality/x/index.html'))).toEqual([
      '"report" must be an https URL or a page key, quality/<folder>',
    ])
    expect(problems(l => (l.branches[0]!.title = ''))).toEqual([
      'branches 1 (orders-model): "title" must be a text',
    ])
  })

  it('accepts a correct ledger', () => {
    expect(problems(() => {})).toEqual([])
  })

  it('refuses a file that is not a ledger', () => {
    expect(ledgerProblems([])).toEqual(['the ledger must be an object'])
    expect(ledgerProblems({ version: 2 })[0]).toBe('"version" must be 1')
  })

  it('refuses a stack whose bases do not make one chain', () => {
    expect(problems(l => (l.branches[2]!.base = 'main'))).toEqual([
      'branches 3 (orders-page): "base" must be the branch below it, orders-api',
    ])
  })

  it('refuses a contract entry with an owner or a user that is not in the stack, or a user that is not above the owner', () => {
    expect(problems(l => (l.contracts[0]!.owner = 'nope'))).toContain(
      'contracts C-1: "owner" nope is not a branch of the stack',
    )
    expect(problems(l => (l.contracts[0]!.users = ['orders-model']))).toEqual([
      'contracts C-1: the user orders-model is not above the owner orders-api',
    ])
    expect(problems(l => (l.contracts[0]!.users = []))).toEqual([
      'contracts C-1: "users" must name one branch or more',
    ])
    expect(problems(l => l.contracts.push({ ...l.contracts[0]! }))).toEqual([
      'contracts C-1: the ID is there two times',
    ])
  })

  it('refuses a finding with no file, with two owners or for its own branch', () => {
    expect(problems(l => delete l.messages[0]!.file)).toEqual([
      'messages M-1: a finding needs "file"',
    ])
    expect(problems(l => (l.messages[0]!.to = ['orders-filter']))).toEqual([
      'messages M-1: "to" of a finding must name one branch, the owner, and "from" a different branch',
    ])
  })

  it('refuses a contract change that does not name each user of its contract entry', () => {
    const change = (l: Ledger) => {
      l.messages[0] = {
        id: 'M-1',
        round: 1,
        type: 'contract-change',
        from: 'orders-api',
        to: ['orders-page'],
        contract: 'C-1',
        text: 'The response has a new field, `total`.',
        state: 'open',
        decision: 'D-1',
      }
    }
    expect(problems(change)).toEqual([
      'messages M-1: "to" must name each user of C-1: orders-filter is missing',
    ])
    expect(
      problems(l => {
        change(l)
        l.messages[0]!.contract = 'C-9'
      }),
    ).toEqual(['messages M-1: "contract" C-9 is not in the contract map'])
  })

  it('refuses a closed message of a finding or a contract change with no approved decision', () => {
    expect(problems(l => delete l.messages[0]!.decision)).toEqual([
      'messages M-1: a closed finding needs an approved decision',
    ])
    expect(problems(l => (l.decisions[0]!.state = 'pending'))).toEqual([
      'messages M-1: a closed finding needs an approved decision',
    ])
    expect(problems(l => (l.decisions[0]!.state = 'refused'))).toEqual([
      'messages M-1: the decision D-1 is refused, so "state" must be refused',
    ])
    expect(problems(l => delete l.messages[0]!.fixedIn)).toEqual([
      'messages M-1: a closed finding needs "fixedIn", the branch with the fix',
    ])
  })

  it('refuses a bad state, a bad round and text that is not STE', () => {
    expect(problems(l => (l.decisions[0]!.state = 'yes' as never))).toContain(
      'decisions D-1: "state" must be one of pending, approved, refused',
    )
    expect(problems(l => (l.messages[0]!.round = 4))).toEqual([
      'messages M-1: "round" must be a round of the ledger, 1 to 1',
    ])
    const prose = problems(l => (l.messages[0]!.text = 'You must utilize the filter.'))
    expect(prose).toHaveLength(1)
    expect(prose[0]).toMatch(/^messages M-1 text/)
  })

  it('lets a restack notice close with no decision', () => {
    expect(
      problems(l =>
        l.messages.push({
          id: 'M-2',
          round: 1,
          type: 'restack',
          from: 'orders-api',
          to: ['orders-page', 'orders-filter'],
          text: 'The branch has a new head after the fix of M-1.',
          state: 'closed',
        }),
      ),
    ).toEqual([])
  })

  it('accepts a finding of the seam review, and refuses the seam review as an owner', () => {
    expect(problems(l => (l.messages[0]!.from = 'seam'))).toEqual([])
    expect(problems(l => (l.messages[0]!.to = ['seam']))).toEqual([
      'messages M-1: "to": seam is not a branch of the stack',
    ])
    expect(problems(l => (l.messages[0]!.from = 'nope'))).toEqual([
      'messages M-1: "from" nope is not a branch of the stack, and is not "seam"',
    ])
  })
})
