# Coverage Data Goes to the CLI Through an Explicit Write Call

Architecture decision record · ADR-0001

The test code calls `writeCoverage()` after the tests. In a Node process the call writes report files, and in a browser page it gives the JSON to the reporter side of the test runner, which writes the same files for `switchyard coverage`.

- **Status:** Proposed
- **Deciders:** Joe Gaudet
- **Created:** 2026-12-02
- **Updated:** 2026-12-02
- **PRD:** [Switchyard Coverage Command](../../prd/2026-12-02-coverage-command/index.md)
- **Related:** None

## Context

The roadmap deferred the command `switchyard coverage`, because it "needs reports serialized from test runs" (`SWITCHYARD_PLAN.md:242`). The coverage recorder keeps its data in two `Set` objects in a closure of the test process (`packages/test/src/index.ts:155`). A test reads the data with `report()` in the same process (`packages/test/src/index.ts:185`). No code writes it to a file. The CLI is a different process, and it starts after the tests stop.

Three forces act on the choice of the transport.

- The tests run in two types of runner. Vitest runs each package as a project, in parallel worker processes (`vitest.config.ts:6`). `test-app` runs QUnit in Chrome through testem (`test-app/package.json:15`). A browser page cannot write a file.
- The maintainer put no runner out of scope: "Should support all test runners". The PRD records this as [DEC-2](../../prd/2026-12-02-coverage-command/index.md#DEC-2).
- A test tracks a machine only when it calls `track(machine)` (`packages/test/src/index.ts:160`). The process-wide hooks of core are `reactivity`, `clock`, `track` for promises and `messages` (`packages/core/src/machine.ts:490`). Core has no hook that sees each new machine.

The decision is only about the transport. The format of a report file, the merge and the page are in the PRD. Each option below writes the same report files.

**Diagram: Where the coverage data is, and how it gets to the CLI**

*Current:*

```mermaid
flowchart LR
  subgraph node [Node test process]
    C1[Coverage object]
  end
  subgraph page [Browser page]
    C2[Coverage object]
  end
  CLI[switchyard CLI]
```

*Proposed:*

```mermaid
flowchart LR
  subgraph node [Node test process]
    C1[Coverage object] --> W1[writeCoverage]:::added
  end
  subgraph page [Browser page]
    C2[Coverage object] --> W2[writeCoverage]:::added
  end
  W1 -- writes --> F[(Report files)]:::added
  W2 -- JSON --> RR[Reporter side of the runner]:::added
  RR -- writes --> F
  F --> CLI[switchyard CLI]:::changed
```

Elements of the diagram:

- **Node test process** (`node`): A Vitest worker, Jest or node --test.

  One process for each worker. It has a file system. It stops when its tests are done.

  Paths: `vitest.config.ts:6`
- **Browser page** (`page`): QUnit in Chrome, through testem.

  The tests of an Ember app run here. The page has no file system and does not know when the Node side stops.

  Paths: `test-app/testem.cjs:5`, `test-app/tests/test-helper.ts:12`
- **Coverage object in a Node process** (`C1`): The data is in memory.

  Two Set objects in the closure of coverage(). Today they are gone when the process stops.

  Paths: `packages/test/src/index.ts:155`
- **Coverage object in a browser page** (`C2`): The same code, in a page.

  The recorder has no Node import, so it works in a page. Today its data stays in the page.

  Paths: `packages/test/src/index.ts:3`
- **writeCoverage in Node** (`W1`): Writes one file for each coverage object.

  The test code calls it one time, after the tests. Each process writes only its own files. PRD: FR-2, NFR-2.
- **writeCoverage in a page** (`W2`): Gives the JSON to the runner.

  The same call. It passes the report data to a send function. For testem, the default send function uses the connection that the page has to the testem server. PRD: FR-3.
- **Reporter side of the runner** (`RR`): A Node process that the runner owns.

  For testem, a receiver in testem.cjs gets the JSON and writes the report files. A runner with no receiver can use a send function that the developer writes. PRD: FR-3.

  Paths: `test-app/testem.cjs:4`
- **Report files** (`F`): coverage/switchyard/\*.json

  The only contract between the test run and the CLI. Git ignores the folder. PRD: FR-1, FR-2.

  Paths: `.gitignore:6`
- **switchyard CLI** (`CLI`): Gets the coverage command.

  Today it has no coverage command. After the decision, it reads the report files. It starts no test and loads no machine module. PRD: FR-4.

  Paths: `packages/cli/src/index.ts:153`

## Decision drivers

The agent found the four drivers in the code and in the PRD. The maintainer said which one wins: D-1.

1. The method works in each runner. The measure is 3 cases of 3: Vitest, QUnit in a browser through testem, and a runner that Switchyard has no adapter for.
2. Tests that exist need no change. The measure is 0 new lines in a test file. The repo has 1 test file that makes a coverage object today.
3. No new code in `@switchyard-ts/core`. The measure is 0 changed lines in `packages/core/src`.
4. The counts are correct with parallel workers. The measure is: the merged counts of N processes are equal to the union of the N reports.

## Options considered

### OPT-1 An explicit write call in the test code

The test code calls `writeCoverage(cov)` after the tests. In Node the call writes the files. In a browser page it gives the JSON to the reporter side of the runner.

- One method for Node runners and browser runners
- A runner with no adapter works with a `send` function
- No code in core: the call uses the coverage object that the test has
- Each process writes its own files, so workers do not share a file

- One new line in each test file that makes a coverage object
- A test file with no call gives no data, and no warning
- Each browser runner needs a receiver on its Node side; testem is the first

### OPT-2 A Vitest setup file and reporter

A setup file of `@switchyard-ts/test` tracks each machine that a test makes. A Vitest reporter gets the data of each worker and writes one merged file.

- No change to a test file: one line in the Vitest config
- The reporter merges the workers in one process

- Vitest only: QUnit in a browser gets nothing
- Core needs a new process-wide hook that sees each new machine
- The reporter depends on the reporter API of one Vitest major version (the repo uses `^5.0.4`)
- The run tracks each machine, also the machines that a test uses only as a helper

### OPT-3 The CLI runs the test command

`switchyard coverage -- pnpm test` sets an environment variable. Each test process tracks its machines and writes a file when it stops. The CLI then merges and prints.

- One command for the tests and the report
- No reporter for a Node runner
- Each process writes its own file

- A browser page gets no environment variable and has no event for the stop of the process
- Automatic tracking needs the same new hook in core as OPT-2
- A run in watch mode does not stop, so it writes no file

| Driver | OPT-1 Explicit call | OPT-2 Vitest reporter | OPT-3 CLI runs tests |
| --- | --- | --- | --- |
| D-1 each runner | 3 of 3 cases | 1 of 3: Vitest only | 1 of 3: Node runners only |
| D-2 no test change | 1 line in each test file | 0 lines; 1 config line | 0 lines; a new command line |
| D-3 no core code | 0 lines | A new hook | The same new hook |
| D-4 parallel workers | A file for each process; union | The reporter merges | A file for each process; union |

## Decision

Chosen: OPT-1, an explicit write call in the test code. It is the only option that is good on D-1, the driver that wins, and it is good on D-3 and D-4. It gives away D-2: each test file that makes a coverage object gets one new line. The repo has 1 such file today, and a test that calls `track()` has the coverage object already.

The maintainer chose this option in the interview. The status stays Proposed until the maintainer reads this page and accepts it.

## Consequences

- One method works for Vitest, for QUnit in a browser and for a runner with no adapter. The report file is the only contract between the test run and the CLI.
- `@switchyard-ts/core` does not change. The new code is in `@switchyard-ts/test` and `@switchyard-ts/cli`.
- Parallel workers need no lock: each process writes its own files, and the CLI makes the union.
- Each test file that makes a coverage object needs the call. A file with no call gives no data, and the report does not show that a machine is absent. The last line of the report gives the count of machines, and the guide shows the call.
- Each browser runner needs a receiver on its Node side. The first release has a receiver for testem only. Other browser runners use the `send` option.
- `writeCoverage` is public API after its release. Its removal needs a major version of `@switchyard-ts/test`.
- The way back is to add, not to remove. A setup file with automatic tracking (OPT-2) can write the same report files later, as the PRD says in FW-3.
- The team looks at this decision again at the first GitHub issue that asks for coverage from a runner that the explicit call does not support.
- `SWITCHYARD_PLAN.md` holds the design decisions of the repo. The pull request of the command adds one line there that names this ADR.

## Confirmation

- A test in `packages/cli/tests`: a fixture test calls `writeCoverage`, then `run(['coverage', dir])` prints the same counts as `report()`. This is the first criterion of FR-4 in the PRD.
- The gate: `pnpm test:ember` writes a report file from `test-app`, so the browser path fails the gate when it stops (`CONTRIBUTING.md:17`).
- A test starts 8 Node processes that write for one machine class and compares the merged counts with the union (NFR-2 of the PRD).
- Review check: a pull request of this feature changes no file in `packages/core/src`.
- The signal for a new look: the count of GitHub issues that ask for a runner that the explicit call does not support. The count is 0 today.

## Interview record

The questions of the interview, with the answer and the source of each. An assumption had no question. The user is Joe Gaudet, the maintainer.

| Question | Answer | Source |
| --- | --- | --- |
| For the switchyard decision on how coverage data goes from a test run to `switchyard coverage`: which property is most important when two properties disagree? | "Works in each runner" (the recommended option, after the scope answer "Should support all test runners"). It is D-1. | User |
| Which option does switchyard choose to get coverage data from a test run to `switchyard coverage`? | "Explicit write call" (the recommended option): the test code calls a write function after the run. In Node it writes a file. In a browser it gives the JSON to the reporter of the runner. | User |
| After switchyard publishes the coverage report format, what makes you look at this decision again? | "A runner request" (the recommended option): the first GitHub issue that asks for coverage from a runner that the chosen option does not support. | User |
| Is this an architecture decision or a product decision? | Architecture: the PRD links it as the technical decision DEC-3. | PRD |
| Is this ADR for a PRD? | Yes, the PRD "Switchyard Coverage Command". The request names it. | User |
| What makes the decision necessary now? | The deferred note of Phase 9, and the recorder that keeps its data in memory. | Code: `SWITCHYARD_PLAN.md:242`, `packages/test/src/index.ts:155` |
| Which drivers does the decision have? | The four drivers and their measures are what the agent found in the code and the PRD. The maintainer saw them as the options of the first question and added none. | Code, PRD |
| Which options do we compare? | OPT-1, OPT-2 and OPT-3. The code of today uses none of them: it writes no file. | PRD: DEC-3. Code |
| What becomes harder, slower or more expensive? | The disadvantages in the option cards and the bad consequences. The agent found them in the code. Nobody asked the maintainer. | Code |
| How does the team confirm that the code obeys the decision? | A test (the recommended option). Nobody asked the maintainer. The repo does each phase with tests first (`CLAUDE.md`). | Assumption |
| Who decides? | Joe Gaudet, the only maintainer. | Code: `git log` |
| Does this ADR replace an older one? | No. This is the first ADR of the repo. | Code |
| How does testem give the JSON to its Node side? | That is not known. The spike FW-1 of the PRD finds it. The decision does not depend on the result: the `send` option works with each way. | Assumption |
| Which livery and which folders do the pages get? | The livery and the folders of `.skillsaw/config.json`, which the one-pager skill wrote. | One-pager |

## Changelog

| Date | Author | Change |
| --- | --- | --- |
| 2026-12-02 | Joe Gaudet (agent) | Proposed, with the answers of the maintainer. |
| 2026-12-02 | Joe Gaudet (agent) | Moved the page from `plans/` to `skillsaw/`, the default folder when `docs/` has a different use. Built again with the current CLI. The interview record is one table with the source of each answer. |

The `adr` skill of skillsaw wrote this page. The HTML in this file is the source of truth. The diagrams are the Mermaid sources in it.
