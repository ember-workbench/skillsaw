# Switchyard Coverage Command

Product requirements

A test run writes the coverage of each machine to report files, from each test runner. The new command `switchyard coverage` reads the files, prints the states and transitions that no test reached, and can write one HTML page with the chart of each machine. The roadmap deferred this command because no test run writes its report to a file.

- **Status:** Draft
- **Owner:** Joe Gaudet
- **Created:** 2026-12-02
- **Updated:** 2026-12-02
- **One-pager:** [switchyard coverage: see what the tests did not reach](../../one-pagers/2026-12-02-coverage-command/index.md)
- **Related:** [ADR-0001 Coverage Data Goes to the CLI Through an Explicit Write Call](../../adr/0001-coverage-data-transport/index.md)

> The context of WI-2: the item, the items that it waits for, the requirements that it covers and each part of the PRD that cites them, the endpoints, the data and the diagrams of the items that it waits for, and the rollout. The last section tells what is not in this text.

## Summary

The coverage recorder of `@switchyard-ts/test` keeps its data in the memory of the test process, so no tool can read it after the run. This PRD adds a JSON form of the report, a writer that works in Node runners and in browser runners, and the command `switchyard coverage` with a text report and an HTML page. It has 9 functional requirements, 4 non-functional requirements, 5 work items and 5 decisions. The part with the most risk is parallel test workers: two processes record the same machine class at the same time, and the merged counts must lose no data ([NFR-2](#NFR-2)).

## Glossary

- **Coverage object:** The object that `coverage(Class)` returns, with `track()` and `report()` (`packages/test/src/index.ts:142`).
- **Report data:** The JSON form of one coverage object, with the type name `CoverageData`: the full lists, the reached parts and the graph.
- **Report file:** One JSON file that holds one report data, with the name `<machine>.<id>.json`.
- **Report folder:** The folder that holds the report files: `coverage/switchyard/` below the working directory, unless the developer gives a different folder.
- **Reached, taken:** A state is reached when a tracked machine was in it. A transition is taken when a tracked machine did it. These are the words of the text report of today.
- **Merged report:** The union of the report files of one machine: a part is reached when one file or more says so.
- **Same graph:** Two report files have the same graph when their `states.all` lists are equal and their `transitions.all` lists are equal.
- **Node runner:** A test runner whose tests run in a Node process: Vitest, Jest, `node --test`.
- **Browser runner:** A test runner whose tests run in a browser page: QUnit through testem, as `test-app` does.
- **Hand-off:** The step in which a browser page gives report data to the Node side of its runner, which writes the report file.

## Work item

### WI-2 writeCoverage writes report files in Node runners

Step 1. `writeCoverage` writes one file for each coverage object, with the folder rules of FR-2. A test starts 8 processes and proves NFR-2. A test reads the static imports of the built file for NFR-4. The pull request has the two medians of NFR-1, a changeset for a minor version, and the new text of `packages/test/README.md`.

- **Covers:** [`FR-2`](#FR-2) [`NFR-1`](#NFR-1) [`NFR-2`](#NFR-2) [`NFR-4`](#NFR-4)
- **Depends on:** [`WI-1`](#WI-1)
- **Estimate:** 3 days
- **Team:** Maintainer
- **Issue:** No issue yet

## Depends on

### WI-1 The coverage object gives its report as data

Step 1. `coverage(Class).toJSON()` and the type `CoverageData` are in `packages/test/src/index.ts`. The three criteria of FR-1 are tests in `packages/test/tests/test.test.ts`. `report()` gives the same text as before. No changeset release yet: this item ships with WI-2.

- **Covers:** [`FR-1`](#FR-1)
- **Depends on:** None
- **Estimate:** 2 days
- **Team:** Maintainer
- **Issue:** No issue yet

## Users and scenarios

**Diagram: Use cases of the coverage command**

```mermaid
flowchart LR
  D([Developer]) --> U1((Write report files in a test run))
  D --> U2((Read the text report))
  D --> U3((Open the coverage page))
  D --> U4((Delete old report files))
  CI([CI job]) --> U1
  CI --> U2
  U2 --> E{Report files found?}
  U3 --> E
  E -- no --> X[Message and exit code 1]
```

Elements of the diagram:

- **Developer** (`D`): Writes tests for a machine.

  Uses a Node runner or a browser runner. Wants to know which states and transitions have no test.
- **CI job** (`CI`): Runs the gate with no person.

  Runs the tests and then the command. The text report stays in the log of the job.
- **Write report files in a test run** (`U1`): One call in the test code.

  The test code calls writeCoverage() after the tests. A Node process writes the files. A browser page gives the data to its runner.

  Requirements: FR-1, FR-2, FR-3
- **Read the text report** (`U2`): switchyard coverage

  The command prints the counts and the missing parts of each machine.

  Requirements: FR-4, FR-5, FR-6
- **Open the coverage page** (`U3`): switchyard coverage --html

  The command writes one HTML file with the chart of each machine.

  Requirements: FR-8, NFR-3
- **Delete old report files** (`U4`): switchyard coverage --clean

  The developer deletes the report files before a run, so that a test that is gone does not count.

  Requirements: FR-9
- **Report files found?** (`E`): The error case that must work.

  The command looks in the report folder. With no file, it does not print an empty report.

  Requirements: FR-7
- **Message and exit code 1** (`X`): The command says how to get report files.

  The message names the folder and the call that writes the files.

  Requirements: FR-7

## [To-be] Proposed state

**Diagram: From the test run to the report**

*Current:*

```mermaid
flowchart LR
  T[Test] --> C[Coverage object] --> R[Report in the test process]
```

*Proposed:*

```mermaid
flowchart LR
  T[Test] --> C[Coverage object]:::changed
  C --> R[Report in the test process]
  C --> W[writeCoverage]:::added
  W -- Node process --> F[(Report files)]:::added
  W -- browser page --> H[Hand-off to the runner]:::added
  H --> F
  F --> CMD[switchyard coverage]:::added
  CMD --> TXT[Text report]:::added
  CMD --> PG[Coverage page]:::added
```

Elements of the diagram:

- **Test** (`T`): Gets one new line.

  The test tracks its machines as it does today. After the tests, it calls writeCoverage() one time.

  Requirements: FR-2
- **Coverage object** (`C`): Gets toJSON().

  track() and report() do not change. toJSON() returns the report data.

  Requirements: FR-1

  Paths: `packages/test/src/index.ts:142`
- **Report in the test process** (`R`): No change.

  report() and its text stay as they are. The change does not touch them.

  Paths: `packages/test/src/index.ts:185`
- **writeCoverage** (`W`): The explicit write call.

  A new function of @switchyard-ts/test. It takes coverage objects and writes or sends their report data.

  ADR-0001 records why the call is explicit.

  Requirements: FR-2, FR-3, NFR-1, NFR-4
- **Report files** (`F`): coverage/switchyard/\*.json

  One file for each coverage object of each process. No process changes the file of a different process.

  Requirements: FR-2, NFR-2
- **Hand-off to the runner** (`H`): For a browser page.

  The page gives the report data to a send function. For testem, a receiver in the testem config writes the files.

  Requirements: FR-3
- **switchyard coverage** (`CMD`): Reads, merges, reports.

  A new command of @switchyard-ts/cli. It reads only report files.

  Requirements: FR-4, FR-5, FR-6, FR-7, FR-9

  Paths: `packages/cli/src/index.ts:171`
- **Text report** (`TXT`): The lines of report().toString().

  One block for each machine, then one line with the count of machines and files.

  Requirements: FR-4
- **Coverage page** (`PG`): One HTML file.

  The chart of each machine with marks on the parts that no test reached.

  Requirements: FR-8, NFR-3

## User interface and prior art

A test run writes the report files

[Proposed]

[Embedded page: A test file with the writeCoverage call, a terminal, and the report folder with one file for each worker](../../one-pagers/2026-12-02-coverage-command/ui/write-report.html#run=done)

1. One new line in the test file calls the writer after the tests. The line is the same in Vitest and in QUnit.
2. The report folder gets one file for each coverage object of each worker, so two workers do not write the same file.
3. The output of the tests does not change: the writer prints nothing.

## Requirements

### FR-2 In a Node process, the writer writes one report file for each coverage object

`writeCoverage(...coverages)` writes each report data to `<folder>/<machine>.<id>.json` and returns the paths. The folder is the `dir` option, then the variable `SWITCHYARD_COVERAGE_DIR`, then `coverage/switchyard`. The function makes the folder. The id is random and belongs to one coverage object, so a second call for the same object replaces its own file.

- **Given** the Fetch run in a Node process and no report folder  
  **When** the test calls `await writeCoverage(cov)`  
  **Then** the folder `coverage/switchyard` exists  
  **And** it has one file with a name that starts with `Fetch.` and ends with `.json`  
  **And** the file content is equal to `cov.toJSON()`
- **Given** a report file of `cov`  
  **When** the machine takes one more transition and the test calls `writeCoverage(cov)` again  
  **Then** the folder has one file for `cov`, with the new transition
- **Given** the variable `SWITCHYARD_COVERAGE_DIR=tmp/cov`  
  **When** the test calls `writeCoverage(cov)` with no `dir` option  
  **Then** the file is in `tmp/cov`

### NFR-1 The writer adds 5% or less to the test time

The limit is for the test suite of switchyard. The measure is the median time of 5 runs of `pnpm test` with the `writeCoverage` calls, divided by the median of 5 runs with no calls, on one machine.

- **Given** the test suite of switchyard with a `writeCoverage` call in each test file that makes a coverage object  
  **When** the maintainer measures 5 runs with the calls and 5 runs with no calls  
  **Then** the median with the calls is 1.05 times the other median, or less

### NFR-2 Parallel processes lose no data

No process reads or changes the report file of a different process. The merged report of N processes is the union of the N reports.

- **Given** 8 Node processes that each track one `Fetch` machine with different events  
  **When** the 8 processes call `writeCoverage` at the same time  
  **Then** the folder has 8 report files of `Fetch`  
  **And** the counts of the command are equal to the counts of one process that does all the events

### NFR-4 The test package stays safe for a browser bundle

The main entry of `@switchyard-ts/test` has no static import of a Node module and no new runtime dependency. `writeCoverage` loads `node:fs` only when it runs in a Node process. The package keeps `"sideEffects": false`.

- **Given** the built file `packages/test/dist/index.js`  
  **When** a test reads its static imports  
  **Then** no import starts with `node:`
- **Given** `test-app` with an import of `writeCoverage`  
  **When** the developer runs `pnpm test:ember`  
  **Then** the Vite build has no error
- **Given** `packages/test/package.json` after the change  
  **When** a reviewer compares `dependencies` with the version of today  
  **Then** the list has no new package

## Data model and API changes

**Diagram: The types of a coverage report**

*Current:*

```mermaid
erDiagram
  COVERAGE_REPORT {
    object states
    object transitions
  }
  GRAPH {
    string name
    object root
    array transitions
  }
```

*Proposed:*

```mermaid
erDiagram
  COVERAGE_DATA ||--|| GRAPH : contains
  MERGED_REPORT ||--|{ COVERAGE_DATA : merges
  MERGED_REPORT ||--|| COVERAGE_REPORT : gives
  COVERAGE_REPORT {
    object states
    object transitions
  }
  GRAPH {
    string name
    object root
    array transitions
  }
  COVERAGE_DATA {
    int version
    string machine
    string id
    array states_all
    array states_reached
    array transitions_all
    array transitions_taken
  }
  MERGED_REPORT {
    string machine
    int files
    int ignored
    array reached
    array taken
  }
```

Elements of the diagram:

- **CoverageReport** (`COVERAGE_REPORT`): No change.

  The return type of report(): the counts, the missing parts and toString(). The command makes the same type from a merged report, so the text is the same.

  Paths: `packages/test/src/index.ts:123`
- **Graph** (`GRAPH`): No change.

  The states and transitions of a machine class, as toGraph() reads them. It is plain data, so it can go into a JSON file.

  Paths: `packages/graph/src/graph.ts:43`
- **CoverageData (new)** (`COVERAGE_DATA`): The content of one report file.

  version is 1. machine is the class name. id is a random string for one coverage object.

  In the file, the lists are states.all, states.reached, transitions.all and transitions.taken. A transition is its label, as report() prints it.

  Why: The report of today has no form that leaves the process. The file must have the full lists and the graph, so that the command needs no machine code.

  Requirements: FR-1, FR-2
- **MergedReport (new)** (`MERGED_REPORT`): One machine, all its files.

  The command makes it in memory. files is the count of merged files. ignored is the count of files with an older graph.

  Why: Parallel workers give many files for one machine. The command needs one place that holds their union before it prints.

  Requirements: FR-5, FR-6, NFR-2

**Diagram: Modules of the test package and the CLI**

*Current:*

```mermaid
classDiagram
  class Coverage {
    +track(machine) stop
    +report() CoverageReport
  }
  class Cli {
    +run(argv, out) number
    +render(file, format) string
    +design(sub, dir, flags) string
  }
```

*Proposed:*

```mermaid
classDiagram
  class Coverage {
    +track(machine) stop
    +report() CoverageReport
    +toJSON() CoverageData
  }
  class Writer {
    +writeCoverage(coverages, options) paths
    -writeFiles(data, dir) paths
    -findSend() send
  }
  class TestemReceiver {
    +switchyardCoverage(config, options) config
    -onCoverage(data)
  }
  class Cli {
    +run(argv, out) number
    +render(file, format) string
    +design(sub, dir, flags) string
    +coverage(dir, flags) string
  }
  class CoverageCommand {
    +readReports(dir) files
    +mergeReports(files) merged
    +textReport(merged) string
    +cleanReports(dir) number
  }
  class CoveragePage {
    +coveragePage(merged) html
  }
  Writer --> Coverage : reads toJSON
  TestemReceiver ..> Writer : same file format
  Cli --> CoverageCommand
  CoverageCommand --> CoveragePage
```

Elements of the diagram:

- **The coverage object** (`Coverage`): Gets toJSON().

  The object that coverage(Class) returns. toJSON() reads the two sets and the graph that the closure has already.

  Why: Only the closure of coverage() can read the sets of reached states and taken transitions. The data form must come from it.

  Requirements: FR-1

  Paths: `packages/test/src/index.ts:142`
- **writeCoverage (new)** (`Writer`): Writes files or sends data.

  A function of packages/test/src/index.ts. In a Node process it loads node:fs with a dynamic import and writes one file for each coverage object. In a browser page it calls the send function.

  Why: The decision of ADR-0001 is one explicit call that works in each runner. One function hides the difference between Node and a browser.

  Requirements: FR-2, FR-3, NFR-1, NFR-4
- **The testem receiver (new)** (`TestemReceiver`): The Node side of a browser run.

  A new entry of the package, packages/test/src/testem.ts. It wraps the testem config, gets the report data from the page and writes the files. It checks the machine name and the size of the data.

  Why: A browser page cannot write a file. The receiver is an entry of the test package, not a new package, because a new package cannot publish through OIDC the first time.

  Requirements: FR-3

  Paths: `test-app/testem.cjs:4`, `CONTRIBUTING.md:77`
- **The CLI entry** (`Cli`): Gets the coverage branch.

  run() gets a branch for coverage before the check of the file argument, as design has. The usage text gets the command.

  Why: The check of today needs a file argument for each command. The folder of coverage is optional.

  Requirements: FR-4

  Paths: `packages/cli/src/index.ts:196`, `packages/cli/src/index.ts:212`
- **The coverage command (new)** (`CoverageCommand`): Reads, merges, prints, deletes.

  A new folder, packages/cli/src/coverage/. Pure functions: the tests give them fixture files from packages/cli/tests/fixtures.

  Why: The CLI keeps each command in its own module, as design/commands.ts does. The merge has rules that need unit tests.

  Requirements: FR-4, FR-5, FR-6, FR-7, FR-9, NFR-2

  Paths: `packages/cli/src/design/commands.ts:57`
- **The page builder (new)** (`CoveragePage`): Makes the HTML file.

  It calls toSvg() for each graph, adds the marks and fills the page template. It escapes each name from a report file.

  Why: The page has its own template and script. The text report must not depend on them.

  Requirements: FR-8, NFR-3

  Paths: `packages/graph/src/svg.ts:29`, `packages/cli/src/design/page.ts:56`

## Rollout and migration

The release steps are the four steps of the one-pager. The repo has no feature flag. Each step is a pull request with a changeset, and a release is a tag that the maintainer pushes (`CONTRIBUTING.md:58`). There is no migration and no backfill.

| Step | Work items | Package version | Way back |
| --- | --- | --- | --- |
| 1\. Node runners write the report files | WI-1, WI-2 | `@switchyard-ts/test`, minor | Revert, publish a patch version, run `npm deprecate` on the bad version. |
| 2\. Browser runners write the same files | WI-3 | `@switchyard-ts/test`, minor | Revert, publish a patch version. Remove the receiver from `test-app/testem.cjs`. |
| 3\. The command prints the text report | WI-4 | `@switchyard-ts/cli`, minor | Revert, publish a patch version. The report files stay valid. |
| 4\. The coverage page | WI-5 | `@switchyard-ts/cli`, minor | Revert, publish a patch version. The text report continues to work. |

Each step has a way back. A version that is on npm stays there. After the release of step 1, the report format of version 1 is public.

## Alternatives considered

[product]

### DEC-2 Which test runners does the first release support?

The agent recommended Vitest only, to keep the feature small. The repo itself uses two runners, and the main users of Switchyard are Ember apps, which test in a browser.

| Option | Cost | Verdict |
| --- | --- | --- |
| All test runners [Chosen] | 5 points more: WI-3 and the spike FW-1 | The answer of the maintainer: "Should support all test runners". [FR-3](#FR-3) |
| Do nothing: no runner writes a file | No command is possible | The reason for the deferred note stays. |
| Node runners only, browser runners later | 0 points more | The Ember apps that use Switchyard get no report. |

**Revisit if:** the spike FW-1 finds no hand-off for testem in 2 days.

[technical]

### DEC-3 How does the coverage data go from a test run to the command?

The data is in a closure of the test process. Three methods can get it to disk. They differ in the change to the tests, the runners that they support and the new code in `@switchyard-ts/core`.

| Option | Cost | Verdict |
| --- | --- | --- |
| An explicit write call in the test code [Chosen] | One line in each test file that makes a coverage object | It works in each runner and adds no code to core. [FR-2](#FR-2), [FR-3](#FR-3) |
| A Vitest setup file and reporter | A process-wide hook in core, and one reporter for each runner | No change to tests, but Vitest only. It does not agree with DEC-2. |
| The CLI runs the test command | A write when a process stops, in core or in the test package | A browser page does not know when the process stops. |

**Revisit if:** a GitHub issue asks for coverage from a runner that the explicit call does not support.

Recorded in [ADR-0001 Coverage Data Goes to the CLI Through an Explicit Write Call](../../adr/0001-coverage-data-transport/index.md).

[technical]

### DEC-4 How many files does a test run write?

Vitest runs the packages in parallel workers (`vitest.config.ts:6`). Two workers can track the same machine class at the same time.

| Option | Cost | Verdict |
| --- | --- | --- |
| One file for each coverage object of each process; the command merges [Chosen] | Many small files, and a merge step in the command | No process reads the file of a different process, so no lock is necessary. [NFR-2](#NFR-2) |
| One file for each machine; each process reads, merges and writes it | A file lock, or lost data | Two writes at the same time lose one result. This is the largest risk. |
| One file for the run; each process adds a line | An append that is safe on each platform | A browser hand-off and a Node process then need the same lock. |

**Revisit if:** a project has more than 1000 report files and the command takes more than 2 seconds.

[In review] In review: [switchyard coverage choices](../../design-reviews/2026-12-02-coverage-choices/index.md).

## Risks

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Parallel test workers: two processes record one machine class, and the merge loses data. The maintainer named this risk as the largest. | High with no mitigation: the root config runs each package as a project. | High: the counts are too low, and nobody trusts the report. | One file for each coverage object of each process (DEC-4). The merge is a union (FR-5). The test of NFR-2 runs 8 processes. |
| Report files of an older run stay in the folder. | High | Medium: a test that is gone continues to count. | `--clean` (FR-9). The guide shows `switchyard coverage --clean` before the tests. The last line gives the count of files. |
| The folder has files from two versions of one class. | Medium | Medium: wrong counts. | The command merges only files with the same graph and uses the newest group (FR-6). |
| testem gives no way to send data from the page to Node in `testem ci`. | Low | High for step 2: browser runs need a different hand-off. | The spike FW-1, with a limit of 2 days, tries two ways before WI-3. The `send` option works with no adapter. |
| The report format is public after step 1. | High | Medium: a later change breaks other tools. | The `version` field. The command refuses an unknown version (FR-6). |
| The writer makes the tests slower. | Low: one write for each coverage object. | Medium: developers remove the call. | The limit and the measure of NFR-1. |
| A static import of `node:fs` breaks browser builds that import the test package. | Medium | High: `pnpm test:ember` fails. | A dynamic import in the Node branch only, and the tests of NFR-4. |

## Open questions

- Does the maintainer approve the feature one-pager? It has the status In review. Joe Gaudet answers. This PRD stays a Draft until then.
- Which hand-off does testem permit in `testem ci`? The spike FW-1 answers it, before work item 3. Joe Gaudet decides.
- Are `toJSON`, `writeCoverage`, `SWITCHYARD_COVERAGE_DIR` and `--clean` the correct names? The agent proposed them. Joe Gaudet answers in the review of this PRD.
- The release has no date. Joe Gaudet sets one if a date becomes necessary.

## Not in this text

- **Requirements:** FR-1 A coverage object gives its report as data; FR-3 In a browser page, the writer gives the data to the runner; FR-4 The command prints the text report; FR-5 The command merges the files of one machine as a union; FR-6 The command refuses files that it cannot merge; FR-7 With no report file, the command says how to get one; FR-8 The command writes the coverage page; FR-9 The command can delete the report files; NFR-3 The coverage page does not depend on colour or on a mouse
- **Decisions:** DEC-1 What does the developer see when the command runs?; DEC-5 Does the command load the machine module?
- **Items:** WI-3, WI-4, WI-5, FW-1, FW-2, FW-3
- **Sections:** Problem and context; Goals and non-goals; Customers; Internal stakeholders; Current state; Security and permissions; Observability and success metrics; Future work and research; Interview record; Changelog

The full PRD: the file `index.md` of the folder of the PRD.
