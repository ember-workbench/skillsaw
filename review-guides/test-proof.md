---
name: test-proof
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - '**/*.test.mts'
  - '**/*.test.js'
  - '**/*.test.jsx'
  - '**/*.test.mjs'
  - '**/*.spec.ts'
  - '**/*.spec.tsx'
  - '**/*.spec.mts'
  - '**/*.spec.js'
  - '**/*.spec.jsx'
  - '**/*.spec.mjs'
  - '**/*.cy.ts'
  - '**/*.cy.tsx'
  - '**/*.cy.js'
  - '**/*.cy.jsx'
  - '**/cypress/e2e/**/*.ts'
  - '**/cypress/e2e/**/*.js'
  - '**/*-test.ts'
  - '**/*-test.js'
  - '**/*-test.gts'
  - '**/*-test.gjs'
  - '**/*.steps.ts'
  - '**/*.steps.js'
  - '**/*.feature'
  - '**/test_*.py'
  - '**/*_test.py'
  - '**/*_test.go'
  - '**/*_test.rb'
  - '**/*_spec.rb'
  - '**/*Test.java'
  - '**/*Test.kt'
  - '**/*Tests.cs'
---
# Review guide: Tests that prove something

A tautological test passes when the product is correct, and also when it is broken. It gives
trust that nobody earned, and it stays green while the defect ships.

**Must:** For each test, you can name the change of the product code that makes the test fail.

The `test-audit` skill proves a suspect of this guide: it breaks the product and runs the test.

## An expected value from the code under test (Important)

The two sides of the assertion have the same source, so they are always equal.

Flag:
- An expected value that the test gets from the function, the constant or the query that it tests.
- An expected value that the test calculates with a copy of the formula of the product.
- A snapshot that the change writes again, with no reason for the new content.

Do not flag:
- An enum member or a shared constant as the expected value, when the test proves which one the
  code selects.
- A round trip, such as encode then decode, when a different test has a literal value.

## An assertion that does not run (Important)

A runner reports a test with no failed assertion as passed.

Flag:
- A test with no assertion, when its name promises a result.
- An assertion in a branch, a loop, a callback or a `catch` that possibly does not run.
- An assertion that returns a promise, with no `await` and no `return`: `expect(locator)` of
  Playwright, a `should` of Harnessed, `.resolves` and `.rejects`.
- An assertion that is true for each value, such as "is defined" on an object that the test made.

Do not flag:
- A `cy.get(…).should(…)` chain of Cypress. Cypress puts it in a queue and waits for it.
- A promise assertion with no `await`, when the runner itself fails such a test.
- A test that passes when the code raises no error, when its name says so.
- A type test, which the compiler checks.

## A test of its own setup (Important)

The test makes a value, then reads the same value. The product code between the two does nothing
that the test can see.

Flag:
- A mock or a stub of the unit that the test names.
- An assertion on the return value of a mock, when the product does not change that value.
- An assertion on a field that the factory or the fixture set, and that the action does not change.
- A stub of a response, then an assertion only that the response arrived.

Do not flag:
- A stub of a different system, when the test asserts what the product does with the response.
- An assertion on the arguments of a call to a different system.

## A result that is there before the action (Important)

An end-to-end test can find its result on the page before the user does the action.

Flag:
- A `Then` that is already true after the `Given`, with no check of the state before the action.
- An assertion on a part of the page that each state has, such as the page title or the menu.
- An assertion that an element is not there, on a page that possibly did not load.

Do not flag:
- A smoke test that says that it checks only the load of the page.
- A test that an action changes nothing, when it also proves that the action ran.
