---
name: ember-tests
needs: ember-source
paths:
  - '**/tests/**/*.gts'
  - '**/tests/**/*.gjs'
  - '**/tests/**/*.ts'
  - '**/tests/**/*.js'
  - '**/e2e/**/*.ts'
  - '**/e2e/**/*.js'
  - '**/cypress/**/*.ts'
  - '**/cypress/**/*.js'
---
# Review guide: Ember tests

Read the changed code of the app too. It shows which behaviour is new.

## Tests

Flag:
- New behaviour of a component or a route, with no rendering test or application test
  that checks that behaviour (Important).
- A behaviour that an ADR or the docs of the change promise, with no test that fails without
  it (Important).
- A selector on a CSS class (Nit).
- A wait on a timer (Nit).
