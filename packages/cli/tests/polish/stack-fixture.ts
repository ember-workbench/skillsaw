import { newLedger, type Ledger } from '../../src/polish/ledger'

const SHA = (c: string) => c.repeat(40)

/** A ledger of an invented shop app: four pull requests, one contract, one message, one decision. */
export const ledger = (): Ledger => ({
  ...newLedger(
    [
      { number: 11, head: 'orders-model', base: 'main' },
      { number: 12, head: 'orders-api', base: 'orders-model' },
      { number: 13, head: 'orders-page', base: 'orders-api' },
      { number: 14, head: 'orders-filter', base: 'orders-page' },
    ],
    5,
  ),
  round: 1,
  waves: [
    {
      round: 1,
      start: {
        'orders-model': SHA('a'),
        'orders-api': SHA('b'),
        'orders-page': SHA('c'),
        'orders-filter': SHA('d'),
      },
    },
  ],
  contracts: [
    {
      id: 'C-1',
      kind: 'response shape',
      name: 'GET /api/orders',
      owner: 'orders-api',
      users: ['orders-page', 'orders-filter'],
      where: 'server/orders/routes.ts',
      changed: [1],
    },
  ],
  messages: [
    {
      id: 'M-1',
      round: 1,
      type: 'finding',
      from: 'orders-filter',
      to: ['orders-api'],
      file: 'server/orders/routes.ts',
      line: 42,
      text: 'The route ignores the `status` filter when the page is 2 or more.',
      state: 'closed',
      fixedIn: 'orders-api',
      decision: 'D-1',
    },
  ],
  decisions: [
    {
      id: 'D-1',
      round: 1,
      question: 'Do you approve the fix of the `status` filter in the route?',
      effect: 'The test of the route changes in #12. No caller changes.',
      branches: ['orders-api', 'orders-filter'],
      state: 'approved',
    },
  ],
})
