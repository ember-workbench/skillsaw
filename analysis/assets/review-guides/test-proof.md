---
name: test-proof
paths:
  - '**/*.test.ts'
  - '**/*.test.tsx'
  - '**/*.test.mts'
  - '**/*.test.cts'
  - '**/*.test.js'
  - '**/*.test.jsx'
  - '**/*.test.mjs'
  - '**/*.test.cjs'
  - '**/*.spec.ts'
  - '**/*.spec.tsx'
  - '**/*.spec.mts'
  - '**/*.spec.cts'
  - '**/*.spec.js'
  - '**/*.spec.jsx'
  - '**/*.spec.mjs'
  - '**/*.spec.cjs'
  - '**/__tests__/**/*.ts'
  - '**/__tests__/**/*.tsx'
  - '**/__tests__/**/*.js'
  - '**/__tests__/**/*.jsx'
  - '**/*.cy.ts'
  - '**/*.cy.tsx'
  - '**/*.cy.js'
  - '**/*.cy.jsx'
  - '**/cypress/e2e/**/*.ts'
  - '**/cypress/e2e/**/*.js'
  - '**/*-test.ts'
  - '**/*-test.tsx'
  - '**/*-test.js'
  - '**/*-test.jsx'
  - '**/*-test.gts'
  - '**/*-test.gjs'
  - '**/*_test.ts'
  - '**/*_test.js'
  - '**/*_test.py'
  - '**/*_test.go'
  - '**/*_test.rb'
  - '**/*_test.exs'
  - '**/*_test.dart'
  - '**/*.steps.ts'
  - '**/*.steps.js'
  - '**/*.feature'
  - '**/test_*.py'
  - '**/tests.py'
  - '**/*_spec.rb'
  - '**/*Test.java'
  - '**/*Test.kt'
  - '**/*Test.cs'
  - '**/*Test.php'
  - '**/*Test.swift'
  - '**/*Tests.java'
  - '**/*Tests.kt'
  - '**/*Tests.cs'
  - '**/*Tests.php'
  - '**/*Tests.swift'
---
# Review guide: Tests that prove something

A tautological test passes when the product is correct, and also when it is broken. It gives
trust that nobody earned, and it stays green while the defect ships.

**Must:** For each test, you can name the change of the product code that makes the test fail.

The `test-audit` skill proves a suspect of this guide: it breaks the product and runs the test.

## An expected value from the code under test (Important)

The two sides of the assertion have the same source, so they are always equal.

Flag:
- An expected value that comes from the same call, constant or query as the actual value.
- An expected value that the test calculates with a copy of the formula of the product, also in a
  property test.
- A snapshot that the change writes again, with no reason for the new content.

Do not flag:
- An enum member, a shared constant or a shared formatter as the expected value, when the test
  proves which one the code selects or shows.
- A comparison of two different inputs or paths, such as `slug('A')` with `slug('a')`, that proves
  a property.
- A property test that states a rule for the result, such as a range or an order.
- A round trip, such as encode then decode, when a different test has a literal value.

## An assertion that does not run (Important)

A runner reports a test with no failed assertion as passed.

Flag:
- A test with no assertion, when its name promises a result.
- An assertion in a branch, a loop, a callback or a `catch` that possibly does not run.
- An assertion that returns a promise, with no `await` and no `return`: `expect(locator)` of
  Playwright, a `should` of Harnessed, `.resolves` and `.rejects`.
- A property test whose library gives a promise, with no `await` and no `return`, such as
  `fc.assert(…)` in fast-check 5 and later.
- A property test whose filter or precondition refuses most of the inputs.
- An assertion that is true for each value, such as "is defined" on an object that the test made.

Do not flag:
- A command chain of Cypress, such as `cy.get(…).should(…)`, or an assertion in its `.then`.
  Cypress puts it in a queue and waits for it.
- A query or a command that fails by itself when the thing is not there, such as `cy.contains` or
  `getByRole`.
- A branch that compares the result and calls the failure, such as `if got != want { t.Errorf(…) }`.
- A loop over a literal table that is not empty.
- An assertion in a helper, or a mock that the runner checks at the end of the test.
- A promise assertion with no `await`, when the runner itself fails such a test.
- A test that passes when the code raises no error, when its name says so.
- A type test, which the compiler checks.

## A test of its own setup (Important)

The test makes a value, then reads the same value. The product code between the two does nothing
that the test can see.

Flag:
- A mock or a stub of the unit that the test names.
- An assertion on the return value of a mock, when the product does not change that value.
- An assertion on a field that the test reads from the object of the factory or the fixture, when
  the action does not change that field.
- A stub of a response, then an assertion only that the response arrived.

Do not flag:
- A stub of a different system, when the test asserts what the product does with the response.
- An assertion on the arguments of a call to a different system.
- A value of the factory that comes back through the product, such as in a response or on a screen.

## A result that is there before the action (Important)

An end-to-end test can find its result on the page before the user does the action.

Flag:
- A `Then` that is already true after the `Given`, with no check of the state before the action.
- An assertion on a part of the page that each state has, such as the page title or the menu.
- An assertion that an element is not there, on a page that possibly did not load.

Do not flag:
- A smoke test that says that it checks only the load of the page.
- A test that an action changes nothing, when it also proves that the action ran.
