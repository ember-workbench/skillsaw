# Switchyard Coverage Command

Product requirements

A test run writes the coverage of each machine to report files, from each test runner. The new command `switchyard coverage` reads the files, prints the states and transitions that no test reached, and can write one HTML page with the chart of each machine. The roadmap deferred this command because no test run writes its report to a file.

- **Status:** Draft
- **Owner:** Joe Gaudet
- **Created:** 2026-12-02
- **Updated:** 2026-12-02
- **One-pager:** [switchyard coverage: see what the tests did not reach](../../one-pagers/2026-12-02-coverage-command/index.md)
- **Related:** [ADR-0001 Coverage Data Goes to the CLI Through an Explicit Write Call](../../adr/0001-coverage-data-transport/index.md)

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

## Problem and context

A developer who tests a machine can ask which states and transitions the tests did not reach. The answer exists only while the test process runs: the test must call `report()` and print the result itself. No command shows the result for all machines of a project after the run, and CI logs do not have it.

The roadmap has the command. Decision 35 lists the CLI as `switchyard diagram|export|import|coverage` (`SWITCHYARD_PLAN.md:116`), and the acceptance list of Phase 9 names `coverage` (`PHASES.md:150`). Phase 9 deferred it, because the command "needs reports serialized from test runs" (`SWITCHYARD_PLAN.md:242`). The README lists the CLI without it (`README.md:41`).

The repo has no number for how many developers ask for the command: GitHub has no open issue for it. The evidence is the roadmap and the deferred note. The [feature one-pager](../../one-pagers/2026-12-02-coverage-command/index.md) is the plan that this PRD gives the details of.

## Goals and non-goals

### Goals

- Same counts: for each machine in the test suite of switchyard, the command prints the same state and transition counts as `coverage().report()` in the test process. The target is 100% agreement, and a test proves it ([FR-4](#FR-4)).
- Each test runner can write report files: Node runners with no extra part, browser runners through a hand-off ([FR-2](#FR-2), [FR-3](#FR-3)).
- Parallel workers lose no data: the merged counts of N processes are the union of the N reports ([NFR-2](#NFR-2)).
- The writer adds 5% or less to the time of `pnpm test` ([NFR-1](#NFR-1)).
- The roadmap item closes: the "Deferred" note of Phase 9 goes away.

### Non-goals

- A minimum coverage that fails CI, for example a `--min` option. It is a stretch goal ([FW-2](#FW-2)).
- A change to how `coverage()` counts states and transitions.
- Line coverage of the code. Istanbul and V8 do that job.
- Tracking with no call in the test code. It is a stretch goal ([FW-3](#FW-3)).

## Customers

- Developers who test machines with a Node runner: one new line in a test file gives report files, and one command gives the report.
- Developers of Ember apps who test with QUnit in a browser: the same line, plus one entry in the testem config.
- Readers of CI logs: the text report is in the log of the test job.

## Internal stakeholders

None. The project has one maintainer, Joe Gaudet, who owns and approves this PRD. The repo has no code owners file.

## Users and scenarios

One role uses the feature: a developer who writes tests for a machine. A CI job does the same steps with no person.

1. **Find the missing tests.** The developer runs the tests, then runs `switchyard coverage`. The report names the transition `loading -> done: resolve`. The developer adds a test and runs the two commands again.
2. **Look at the chart.** The developer runs `switchyard coverage --html` and opens the page. The chart shows the parts that no test reached. A click on a transition shows its line.
3. **Error case: no report files.** The developer runs the command before the tests wrote a file. The command says what is missing and how to get it, with exit code 1 ([FR-7](#FR-7)).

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

## [As-is] Current state

`coverage(Class)` reads the graph of the class and makes the list of states and the list of transition labels (`packages/test/src/index.ts:143`, `packages/test/src/index.ts:148`). It keeps what the tests reached in two `Set` objects in the closure (`packages/test/src/index.ts:155`). `track(machine)` listens to the microsteps and the snapshots of one machine (`packages/test/src/index.ts:160`). `report()` returns the counts and the missing parts, and `toString()` gives the text (`packages/test/src/index.ts:185`, `packages/test/src/index.ts:201`).

Nothing writes the report. The package imports no file module (`packages/test/src/index.ts:3`). The guide tells the developer to print the report in the test (`docs-app/app/templates/testing.gts:17`).

The CLI has the commands `diagram`, `export`, `import` and `design` (`packages/cli/src/index.ts:153`). `run()` prints the usage text and returns 1 for each other command (`packages/cli/src/index.ts:212`). So `switchyard coverage` prints the usage text today.

The tests of the repo run in two runners. Vitest runs each package as a project (`vitest.config.ts:6`). `test-app` runs QUnit in Chrome through testem (`test-app/package.json:15`, `test-app/testem.cjs:5`). Git and Prettier ignore the folder `coverage/` (`.gitignore:6`, `.prettierignore:4`).

**Diagram: Coverage of today: all in the test process**

```mermaid
sequenceDiagram
  participant T as Test
  participant C as Coverage object
  participant M as Machine
  T->>C: coverage(Fetch)
  T->>C: track(machine)
  C->>M: inspect() and subscribe()
  T->>M: fetch(), reject(), retry()
  M-->>C: microsteps and snapshots
  T->>C: report()
  C-->>T: counts and missing parts
  Note over T,M: The process stops. The data is gone.
```

Elements of the diagram:

- **coverage(Fetch)** (`1`): Reads the graph of the class.

  The call makes the list of the 7 states and the 6 transition labels of Fetch.

  Paths: `packages/test/src/index.ts:143`
- **track(machine)** (`2`): Starts the record of one machine.

  The test calls it one time for each machine that it makes.

  Paths: `packages/test/src/index.ts:160`
- **inspect() and subscribe()** (`3`): Two listeners on the machine.

  inspect() gives the transitions of each microstep. subscribe() gives the active states.

  Paths: `packages/test/src/index.ts:167`, `packages/test/src/index.ts:177`
- **The events of the test** (`4`): The test drives the machine.

  The example is the test of the repo: fetch, reject, retry.

  Paths: `packages/test/tests/test.test.ts:108`
- **Microsteps and snapshots** (`5`): The recorder adds to its sets.

  Each transition label and each active state goes into a Set.

  Paths: `packages/test/src/index.ts:171`
- **report()** (`6`): The test asks for the result.

  The test must do this itself, in each file.

  Paths: `packages/test/src/index.ts:185`
- **Counts and missing parts** (`7`): states 4/7, transitions 3/6

  The text of the report is the counts, then one line for each missing part.

  Paths: `packages/test/tests/test.test.ts:119`
- **Test** (`T`): One test file in one process.

  The test makes the coverage object, tracks its machines and reads the report.

  Paths: `packages/test/tests/test.test.ts:104`
- **Coverage object** (`C`): The return value of coverage(Class).

  It holds the reached states and the taken transitions in two Set objects. No other process can read them.

  Paths: `packages/test/src/index.ts:142`, `packages/test/src/index.ts:155`
- **Machine** (`M`): One instance of the machine class.

  It streams its microsteps to inspect() listeners and its snapshots to subscribers.

  Paths: `packages/core/src/machine.ts:895`

## [To-be] Proposed state

The coverage object gets a JSON form ([FR-1](#FR-1)). The test code calls `writeCoverage()` one time after the tests. In a Node process the function writes one report file for each coverage object ([FR-2](#FR-2)). In a browser page it gives the data to the runner, and the Node side of the runner writes the same files ([FR-3](#FR-3)).

`switchyard coverage` reads the report folder, merges the files of each machine as a union and prints the text report ([FR-4](#FR-4), [FR-5](#FR-5)). With `--html` it also writes the coverage page ([FR-8](#FR-8)). The command does not load the machine module: a report file has the full lists and the graph. [DEC-5](#DEC-5) gives the reason.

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

Three surfaces change: the report folder after a test run, the terminal output of the command and the coverage page. Each proposed state is the mock-up page of the one-pager. The feature is not built, so no walkthrough exists: the link is empty while the status is Draft.

Walkthrough Run the tests, run the command, open the page. To come after work item 5. [Not made yet]

A test run writes the report files

[Proposed]

[Embedded page: A test file with the writeCoverage call, a terminal, and the report folder with one file for each worker](../../one-pagers/2026-12-02-coverage-command/ui/write-report.html#run=done)

1. One new line in the test file calls the writer after the tests. The line is the same in Vitest and in QUnit.
2. The report folder gets one file for each coverage object of each worker, so two workers do not write the same file.
3. The output of the tests does not change: the writer prints nothing.

switchyard coverage in the terminal

[Before] ![The terminal of today: switchyard coverage prints the usage text with the commands diagram, export, import and design, and the exit code is 1.](screens/coverage-today.png)

[After]

[Embedded page: The terminal with the text report: Fetch states 4/7, transitions 3/6 and six lines for the missing parts](../../one-pagers/2026-12-02-coverage-command/ui/text-report.html#step=first)

1. The command is known: it prints a report and not the usage text.
2. Each machine has one block: its name, the counts, and one line for each missing part. The lines are the text of `report().toString()`.
3. The last line gives the count of machines and report files, so the developer can see that the command read the expected files.

The coverage page of one machine

[Proposed]

[Embedded page: The coverage page: the chart of Fetch with three red dashed transitions, the list of missing parts and the line of the selected transition](../../one-pagers/2026-12-02-coverage-command/ui/coverage-page.html#pick=resolve)

1. One button for each machine shows its counts. A machine with a missing part has a red mark.
2. The chart is the SVG of `toSvg()`. A part that no test reached has a red dashed line, so the mark does not depend on colour only.
3. Each transition that no test took is also a button in a list, for keyboard users. A click shows the line of the text report.

### Prior art

Two coverage tools and one accessibility standard give the patterns. The agent found them by web search on 2026-12-02.

[Competitor]

### nyc, the command line of Istanbul

The temp directory `.nyc_output`, and the commands `nyc report` and `nyc merge`

![A sketch: three processes each write a raw file, one report command merges the files and gives a text report and an HTML report.](screens/prior-raw-then-report.svg)

nyc writes raw coverage data to a temp directory. A report command reads the data after the run. `nyc merge` makes one file from the results of many test runs.

**Take:** Raw files during the tests, then one command that merges and reports. A folder below the project root that git ignores.

**Avoid:** The `--check-coverage` thresholds in the first release. A gate is not in scope ([FW-2](#FW-2)).

[Source](https://github.com/istanbuljs/nyc)

[Competitor]

### @xstate/test, version 4

The method `testModel.testCoverage()`

![A sketch of a test file: one test calls testModel.testCoverage() after the tests of the paths.](screens/prior-in-process.svg)

The test model checks the coverage of the state nodes in the test process. A `filter` option limits which state nodes count.

**Take:** The unit of coverage is the state and the transition of the machine, not the line of code.

**Avoid:** A check that exists only in the test process. It gives no file and no report for all machines of a project.

[Source](https://xstate.js.org/docs/packages/xstate-test/)

[UX standard]

### WCAG 2.2: Use of Color

Success criterion 1.4.1, level A

![A sketch: a reached state with a solid outline, a state that is not reached with a dashed outline, and a text line that names the missing parts.](screens/prior-not-colour-only.svg)

Colour must not be the only means that gives a piece of information.

**Take:** A dashed line for each part that no test reached, and a text list of the same parts ([NFR-3](#NFR-3)).

**Avoid:** A chart that shows coverage with red and green only.

[Source](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html)

## Requirements

A functional requirement is `FR-n`. A non-functional requirement is `NFR-n`. Each has Given/When/Then acceptance criteria, which become the first tests. "The Fetch run" is the test of the repo at `packages/test/tests/test.test.ts:104`: one `Fetch` machine, then `fetch()`, `reject()`, `retry()`.

### FR-1 A coverage object gives its report as data

`coverage(Class).toJSON()` returns a `CoverageData` object that is safe for JSON. It has `version: 1`, the machine name, an id, the full and the reached lists of states, the full and the taken lists of transitions, and the graph of `toGraph(Class)`. `track()` and `report()` do not change.

- **Given** the Fetch run  
  **When** the test calls `cov.toJSON()`  
  **Then** `states.all` has 7 names and `states.reached` has 4 names  
  **And** `transitions.all` has 6 labels and `transitions.taken` has 3 labels  
  **And** `machine` is `"Fetch"` and `version` is 1
- **Given** the Fetch run  
  **When** the test parses `JSON.stringify(cov)`  
  **Then** the result is equal to `cov.toJSON()`
- **Given** the Fetch run  
  **When** the test calls `cov.report()`  
  **Then** the text starts with `states 4/7, transitions 3/6`, as it does today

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

### FR-3 In a browser page, the writer gives the data to the runner

A browser page has no file system. `writeCoverage(...coverages, { send })` calls `send` with the list of report data. With no `send` option, the function uses the hand-off of the runner that it finds on the page: testem in the first release. With no `send` and no known runner, it rejects with a message. The entry `@switchyard-ts/test/testem` gives the Node side for testem: it writes the report files of [FR-2](#FR-2).

- **Given** a browser page and the Fetch run  
  **When** the test calls `writeCoverage(cov, { send })`  
  **Then** `send` gets a list with one item  
  **And** the item is equal to `cov.toJSON()`
- **Given** `test-app` with the receiver in `testem.cjs` and a QUnit test that tracks a machine  
  **When** the developer runs `pnpm test:ember`  
  **Then** `test-app/coverage/switchyard` has one report file for the machine class  
  **And** `switchyard coverage test-app/coverage/switchyard` prints its counts
- **Given** a browser page with no testem client and no `send` option  
  **When** the test calls `writeCoverage(cov)`  
  **Then** the promise rejects with a message that names the `send` option

### FR-4 The command prints the text report

`switchyard coverage [dir]` reads each `*.json` report file of the folder. The default folder is `coverage/switchyard`. For each machine, in the order of the names, it prints `<machine>:` and the text of `report().toString()`. The last line is `N machines, M report files in <dir>`. The exit code is 0. The usage text lists the command.

- **Given** the report file of the Fetch run  
  **When** the developer runs `switchyard coverage`  
  **Then** the output has the line `Fetch: states 4/7, transitions 3/6`  
  **And** the lines after it are equal to the lines of `String(cov.report())` in the test process  
  **And** the last line is `1 machines, 1 report files in coverage/switchyard`  
  **And** the exit code is 0
- **Given** each test file of `packages/*/tests` that makes a coverage object, with a `writeCoverage` call  
  **When** `pnpm test` completes and the command runs  
  **Then** for each machine, the counts of the command are equal to the counts of `report()` in the test process
- **Given** the built CLI  
  **When** the developer runs `switchyard --help`  
  **Then** the usage text has a line for `coverage [dir]`

### FR-5 The command merges the files of one machine as a union

Report files with the same machine name and the same graph are one group. A state is reached, and a transition is taken, when one file or more of the group says so.

- **Given** one report file of `Fetch` from the events fetch, reject, retry  
  **And** a second report file of `Fetch` from the events fetch, resolve  
  **When** the developer runs `switchyard coverage`  
  **Then** the output has the line `Fetch: states 5/7, transitions 4/6`  
  **And** the last line says `1 machines, 2 report files`
- **Given** a report folder with a copy of each report file  
  **When** the developer runs the command  
  **Then** the counts are the same as with no copies

### FR-6 The command refuses files that it cannot merge

When the files of one machine name have different graphs, the command uses the group with the newest file. It reads the modification time of each file. It ignores the other files of that name and prints their count. A file that is not valid JSON, or that has an unknown `version`, stops the command with exit code 1 and a message that names the file.

- **Given** a report file of `Fetch` with 6 transitions, written today  
  **And** a report file of `Fetch` with 5 transitions, written one day before  
  **When** the developer runs the command  
  **Then** the counts come from the file of today only  
  **And** the output has the line `Fetch: ignored 1 report file of an older graph`
- **Given** a report file with `"version": 2`  
  **When** the developer runs the command  
  **Then** the exit code is 1  
  **And** the message names the file and the version

### FR-7 With no report file, the command says how to get one

When the folder does not exist or has no report file, the command prints one message and returns exit code 1. It does not print an empty report.

- **Given** a project with no `coverage/switchyard` folder  
  **When** the developer runs `switchyard coverage`  
  **Then** the output is `switchyard: no report files in coverage/switchyard. Call writeCoverage() in your tests, then run the tests.`  
  **And** the exit code is 1

### FR-8 The command writes the coverage page

`switchyard coverage --html` prints the text report and writes `<dir>/index.html`, or the file of `--out`. The page is one file with no outside requests. For each machine it has the counts, the chart of `toSvg(graph)` with a mark on each part that no test reached, and the lists of the missing parts. A click on a transition that no test took shows its line of the text report.

- **Given** the report file of the Fetch run  
  **When** the developer runs `switchyard coverage --html`  
  **Then** the file `coverage/switchyard/index.html` exists  
  **And** the chart has 3 states and 3 transitions with the mark "not reached"  
  **And** the page has the text `states 4/7, transitions 3/6`
- **Given** the page in a browser with no network  
  **When** the developer clicks the transition `resolve` in the chart  
  **Then** the page shows `transition not taken: loading -> done: resolve`  
  **And** the browser made no request
- **Given** a machine with each state reached and each transition taken  
  **When** the developer selects it on the page  
  **Then** the page says that no part is missing

### FR-9 The command can delete the report files

`switchyard coverage --clean [dir]` deletes the report files and the coverage page of the folder, prints the count and returns exit code 0. It deletes only files with the name pattern of a report file, and `index.html`. It does not go into folders.

- **Given** a report folder with 3 report files and a file `notes.txt`  
  **When** the developer runs `switchyard coverage --clean`  
  **Then** the output is `deleted 3 report files in coverage/switchyard`  
  **And** `notes.txt` is there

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

### NFR-3 The coverage page does not depend on colour or on a mouse

The page obeys WCAG 2.2 criterion 1.4.1. Each part that no test reached has a dashed line in the chart and a text entry in a list. Each transition that no test took has a button that the keyboard can reach.

- **Given** the page of the Fetch run  
  **When** a user presses Tab to the entry `loading -> done: resolve` and presses Enter  
  **Then** the page shows the line of that transition
- **Given** the page with all colours removed  
  **When** a user looks at the chart  
  **Then** the 3 states and the 3 transitions that no test reached have a dashed line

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

### Data model

The library has no database. The data model is the types of the report: one new type goes to disk, and one new type is in the memory of the command. A click on an entity shows why it is there.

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

No migration and no backfill. A report file is new data in a folder that git ignores (`.gitignore:6`). The `version` field is the way to change the format later: the command refuses a version that it does not know ([FR-6](#FR-6)).

### API

No HTTP endpoint changes: the feature is a library function and a CLI command, and the library has no server.

The contract of the feature is these signatures and this command line.

```
// @switchyard-ts/test
interface CoverageData {
  version: 1
  machine: string
  id: string
  states: { all: string[]; reached: string[] }
  transitions: { all: string[]; taken: string[] }
  graph: Graph
}
coverage(Class).toJSON(): CoverageData
writeCoverage(...coverages, options?: { dir?: string; send?: (data: CoverageData[]) => void | Promise<void> }): Promise<string[]>

// @switchyard-ts/test/testem (Node only)
switchyardCoverage(config: TestemConfig, options?: { dir?: string }): TestemConfig

// @switchyard-ts/cli
switchyard coverage [dir] [--html] [--out <file>] [--clean]
```

The classes below are the modules behind that contract. A click on a class shows why it is there.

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

### Frontend

The coverage page is the only frontend. It is a static template with a small script, in the manner of the design page. The design page does not change.

**Diagram: Parts of the coverage page**

*Current:*

```mermaid
classDiagram
  class DesignPage {
    +template player_html
    +page(dir, result, bundle) string
  }
```

*Proposed:*

```mermaid
classDiagram
  class DesignPage {
    +template player_html
    +page(dir, result, bundle) string
  }
  class CoveragePageTemplate {
    +slot TITLE
    +slot MACHINES
    +slot CHARTS
    +slot DATA
  }
  class CoveragePageScript {
    +selectMachine(name)
    +selectTransition(key)
    +clearSelection()
  }
  CoveragePageTemplate --> CoveragePageScript : includes
```

Elements of the diagram:

- **The design page** (`DesignPage`): No change.

  The page of switchyard design build: a template with placeholders that page() fills in one pass. The coverage page uses the same method and shares no code with it.

  Paths: `packages/cli/src/design/page.ts:56`, `packages/cli/src/design/page.ts:91`
- **The page template (new)** (`CoveragePageTemplate`): packages/cli/assets/coverage/page.html

  The styles, the list of machines, one chart block for each machine and the data of the missing parts. It follows the light or dark theme of the browser.

  Why: The page must be one file with no outside requests, so its styles and its script are in the template.

  Requirements: FR-8, NFR-3
- **The page script (new)** (`CoveragePageScript`): The selection, and no other logic.

  It shows one machine at a time, and it shows the line of the selected transition. It reads the data that the builder put into the page.

  Why: The reader selects a machine and a transition. Static HTML cannot keep that selection.

  Requirements: FR-8, NFR-3

## Security and permissions

- The feature has no user accounts and no permissions. The command reads and writes only in the folder that the developer names.
- A report file is input that the command does not trust. The page builder escapes each machine name, state name and label before it writes HTML, as `page()` does for a design (`packages/cli/src/design/page.ts:15`, `packages/cli/src/design/page.ts:88`).
- The machine name goes into a file name. The writer and the testem receiver replace each character that is not a letter, a digit, `_` or `-`, so a name cannot leave the report folder.
- The testem receiver gets data from a browser page. It accepts only report data of version 1, and it refuses data that is larger than 5 MB.
- `--clean` deletes only files with the name pattern of a report file, and `index.html`, in one folder ([FR-9](#FR-9)).
- No data goes to a different party. The page makes no request ([FR-8](#FR-8)).
- The feature touches no personal data and no sensitive data. A report file has the state names and the transition labels of the machine code of the developer. It stays on the disk of the developer or of the CI job.

## Observability and success metrics

The library sends no telemetry, and this feature adds none. These signals show that the feature works.

- **Same counts: 100%.** The test of [FR-4](#FR-4) compares the counts of the command with the counts of `report()` for each machine of the test suite. It runs in `pnpm test`, so each pull request proves the metric.
- **Test time: 5% or less.** The maintainer measures [NFR-1](#NFR-1) one time before the release of work item 2 and writes the two medians into the pull request.
- **The last line of the report.** `N machines, M report files` shows in each CI log that the command read files. The line `ignored K report files` shows old files.
- **The gate.** `pnpm test:ember` writes report files from `test-app` after work item 3. A browser hand-off that stops shows as a failed test.

## Rollout and migration

The release steps are the four steps of the one-pager. The repo has no feature flag. Each step is a pull request with a changeset, and a release is a tag that the maintainer pushes (`CONTRIBUTING.md:58`). There is no migration and no backfill.

| Step | Work items | Package version | Way back |
| --- | --- | --- | --- |
| 1\. Node runners write the report files | WI-1, WI-2 | `@switchyard-ts/test`, minor | Revert, publish a patch version, run `npm deprecate` on the bad version. |
| 2\. Browser runners write the same files | WI-3 | `@switchyard-ts/test`, minor | Revert, publish a patch version. Remove the receiver from `test-app/testem.cjs`. |
| 3\. The command prints the text report | WI-4 | `@switchyard-ts/cli`, minor | Revert, publish a patch version. The report files stay valid. |
| 4\. The coverage page | WI-5 | `@switchyard-ts/cli`, minor | Revert, publish a patch version. The text report continues to work. |

Each step has a way back. A version that is on npm stays there. After the release of step 1, the report format of version 1 is public.

## Work items

Proposed issues for the tracker. One item or more covers each requirement. The chart below comes from the cards. Click an item for its scope. The repo has one team, the maintainer. The estimates are points.

**Diagram: Work item dependencies · 5 items · 20 days · bar length is days**

```mermaid
---
config:
  gantt:
    barHeight: 22
    barGap: 6
    fontSize: 13
    sectionFontSize: 13
    leftPadding: 110
    rightPadding: 40
    topPadding: 36
    useWidth: 1100
---
gantt
  dateFormat YYYY-MM-DD
  axisFormat %d
  todayMarker off
  section Maintainer
  WI-1 :wi1, 2026-01-05, 2d
  WI-2 :wi2, after wi1, 3d
  WI-3 :wi3, after wi2, 5d
  WI-4 :wi4, after wi1, 5d
  WI-5 :wi5, after wi4, 5d
```

### WI-1 The coverage object gives its report as data

Step 1. `coverage(Class).toJSON()` and the type `CoverageData` are in `packages/test/src/index.ts`. The three criteria of FR-1 are tests in `packages/test/tests/test.test.ts`. `report()` gives the same text as before. No changeset release yet: this item ships with WI-2.

- **Covers:** [`FR-1`](#FR-1)
- **Depends on:** None
- **Estimate:** 2 days
- **Team:** Maintainer
- **Issue:** No issue yet

### WI-2 writeCoverage writes report files in Node runners

Step 1. `writeCoverage` writes one file for each coverage object, with the folder rules of FR-2. A test starts 8 processes and proves NFR-2. A test reads the static imports of the built file for NFR-4. The pull request has the two medians of NFR-1, a changeset for a minor version, and the new text of `packages/test/README.md`.

- **Covers:** [`FR-2`](#FR-2) [`NFR-1`](#NFR-1) [`NFR-2`](#NFR-2) [`NFR-4`](#NFR-4)
- **Depends on:** [`WI-1`](#WI-1)
- **Estimate:** 3 days
- **Team:** Maintainer
- **Issue:** No issue yet

### WI-3 Browser runs give their data to the runner, with testem first

Step 2. The `send` option, the testem hand-off and the entry `@switchyard-ts/test/testem` exist. `test-app` has the receiver in `testem.cjs` and one QUnit test that calls `writeCoverage`, so `pnpm test:ember` proves FR-3. The spike [FW-1](#FW-1) comes before this item.

- **Covers:** [`FR-3`](#FR-3) [`NFR-4`](#NFR-4)
- **Depends on:** [`WI-2`](#WI-2)
- **Estimate:** 5 days
- **Team:** Maintainer
- **Issue:** No issue yet

### WI-4 switchyard coverage reads, merges and prints

Step 3. The command, its usage line and `--clean` are in `@switchyard-ts/cli`. The tests in `packages/cli/tests` use fixture report files for the merge, the older graph, the unknown version and the empty folder. The same-counts test of FR-4 runs in `pnpm test`. The pull request changes the guide page, the two READMEs, the agent skill line and the "Deferred" note of `SWITCHYARD_PLAN.md`.

- **Covers:** [`FR-4`](#FR-4) [`FR-5`](#FR-5) [`FR-6`](#FR-6) [`FR-7`](#FR-7) [`FR-9`](#FR-9)
- **Depends on:** [`WI-1`](#WI-1)
- **Estimate:** 5 days
- **Team:** Maintainer
- **Issue:** No issue yet

### WI-5 switchyard coverage --html writes the coverage page

Step 4. The template is in `packages/cli/assets/coverage/`. A test with jsdom builds the page of the Fetch run and proves the marks, the click and the text of FR-8. A test proves the dashed lines and the buttons of NFR-3. The page has no outside request.

- **Covers:** [`FR-8`](#FR-8) [`NFR-3`](#NFR-3)
- **Depends on:** [`WI-4`](#WI-4)
- **Estimate:** 5 days
- **Team:** Maintainer
- **Issue:** No issue yet

## Future work and research

One spike comes before work item 3. Two stretch goals are not a part of this PRD.

### FW-1 How does a page give data to testem in `testem ci` ?

The spike tries two ways in `test-app`: an event from the testem client on the page to a listener in the testem config, and an HTTP request to a middleware that the config adds. The measure is one report file on disk after `pnpm test:ember`, in headless Chrome, with no change to the test output.

**Decides:** the default hand-off of `writeCoverage` for testem, and the shape of `switchyardCoverage(config)`. Joe Gaudet decides.

- **Kind:** Spike
- **Time box:** 2d
- **Covers:** [`FR-3`](#FR-3)
- **After:** None

### FW-2 A minimum coverage that fails CI

An option such as `--min 90` makes the exit code 1 when a machine is below the limit. The maintainer did not ask for it, so this PRD does not commit to it. The exit code of FR-4 leaves space for it.

- **Kind:** Stretch goal
- **Covers:** None
- **After:** None

### FW-3 Tracking with no call in the test code

A setup file for one runner tracks each machine that a test makes and writes the files when the run stops. It needs a process-wide hook in `@switchyard-ts/core`. It can use the same report files, so it adds to the explicit call and does not replace it.

- **Kind:** Stretch goal
- **Covers:** None
- **After:** None

## Alternatives considered

Two product decisions and three technical decisions had more than one good answer.

### Product decisions

[product]

### DEC-1 What does the developer see when the command runs?

The roadmap names the command but no screen. Text is sufficient for CI. A chart shows where in the machine the tests stop.

| Option | Cost | Verdict |
| --- | --- | --- |
| Text and a page [Chosen] | 10 points: WI-4 and WI-5 | The maintainer chose it. The text works in CI, and the page shows the chart. [The three screens](#ui) |
| Do nothing: the report stays in the test process | The roadmap item stays open | No report for all machines, and none in CI logs. |
| Terminal text only | 5 points: WI-4 | Less work, but the reader must find each transition in the code. |
| A Coverage tab on the design page | Approximately 8 points | It works only for a machine that has a design folder. |

**Revisit if:** developers use the text report and nobody opens the page.

[product]

### DEC-2 Which test runners does the first release support?

The agent recommended Vitest only, to keep the feature small. The repo itself uses two runners, and the main users of Switchyard are Ember apps, which test in a browser.

| Option | Cost | Verdict |
| --- | --- | --- |
| All test runners [Chosen] | 5 points more: WI-3 and the spike FW-1 | The answer of the maintainer: "Should support all test runners". [FR-3](#FR-3) |
| Do nothing: no runner writes a file | No command is possible | The reason for the deferred note stays. |
| Node runners only, browser runners later | 0 points more | The Ember apps that use Switchyard get no report. |

**Revisit if:** the spike FW-1 finds no hand-off for testem in 2 days.

### Technical decisions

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

[technical]

### DEC-5 Does the command load the machine module?

The command needs the full lists of states and transitions, and the graph for the chart. It can read them from the class, as `diagram` does, or from the report file.

| Option | Cost | Verdict |
| --- | --- | --- |
| No: the report file has the full lists and the graph [Chosen] | Approximately 1.6 kB more in each file, for a machine such as Fetch | The command needs no module path, no esbuild compile and no `--legacy` option. The counts are the counts of the test run. [Data model](#data-model) |
| Yes: the developer gives the module, and the command loads the class | A module argument for each machine, and `--legacy` for Ember apps | The class of today can differ from the class that the tests ran. |

**Revisit if:** the graph of a real machine makes a report file larger than 1 MB.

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

## Interview record

The questions of the interview, with the answer and the source of each. An assumption had no question. The user is Joe Gaudet, the maintainer. The one-pager answered most questions of the bank.

| Question | Answer | Source |
| --- | --- | --- |
| Which result shows, with a number, that the `switchyard coverage` command of switchyard works? | "Same counts" (the recommended option): for each machine in the test suite of switchyard, the command prints the same counts as `coverage().report()` in the test process. 100% agreement, and a test proves it. | User |
| Which limit must the `switchyard coverage` feature of switchyard keep? | "Test time" (the recommended option): the writer adds 5% or less to the time of `pnpm test`, measured on the test suite of switchyard. | User |
| Is the one-pager approved? | No. The one-pager has the status In review, not Approved. The skill recommends approval before the PRD. The agent continued, because the task of this run said so. That is not an approval: this PRD stays a Draft. | Assumption |
| Is this a change to a thing that exists, or a new thing? | Standard. `coverage()` and the CLI exist. | Code: `packages/test/src/index.ts:142`, `packages/cli/src/index.ts:153` |
| Who owns the PRD and approves it? | Joe Gaudet. | One-pager: the owner cell |
| Which customers is this for? | Developers who test machines with `@switchyard-ts/test`. | One-pager: section 1 |
| Which persons in the company must review this? | None. The git history has one author, and the repo has no code owners file. | Code: `git log` |
| What does a reader expect that this PRD does not do? | The "Not in scope" list of the one-pager. The `--min` gate is out of scope as an assumption of the one-pager, not as an answer of the maintainer. | One-pager |
| Which scenario is most important, and which error case must work? | The main flow of the mock-ups of the one-pager. The error case "no report files" is a choice of the agent. | One-pager. The error case: Assumption |
| Where does the new logic go in the code? | In the parts that the "Parts of the codebase" table of the one-pager names. | One-pager |
| Which data does the feature add or change? | One new file format, with no migration. | One-pager: section 6 |
| Which endpoints change? | None: the feature has no HTTP API. | Code |
| Which personal or sensitive data does the feature touch? | None (the recommended option). Nobody asked the maintainer. `prd.regimes` of the config is empty, so this PRD has no compliance section: [Security and permissions](#security) says which data the feature touches. | Assumption |
| Which screens change? | The three `ui/` mock-ups of the one-pager. The "before" picture of the terminal is the real output of the CLI of today. | One-pager |
| Which product or UX standard is the best example? | nyc, `@xstate/test` and WCAG 2.2 criterion 1.4.1, from a web search by the agent on 2026-12-02. Nobody asked the maintainer. | Assumption |
| Is there a walkthrough? | Not yet. The feature is not built. The repo has no walkthrough folder. | Code |
| How does the feature go to users, and how do we go back? | With the four release steps of the one-pager. | One-pager |
| Which teams do the work? | One team, the maintainer. The estimates are points. | Code: `git log` |
| What needs research, and what do we want but not commit to? | FW-1, FW-2 and FW-3. They come from the risks and the scope of the one-pager. | One-pager |
| Which decisions had a second good answer? | DEC-1 and DEC-2 are answers of the maintainer in the one-pager interview. DEC-3 is the answer of the maintainer in the ADR interview ("Explicit write call"); ADR-0001 records it. DEC-4 and DEC-5 are choices of the agent from the code. | One-pager, ADR-0001. DEC-4 and DEC-5: Assumption |
| Which risk is the largest? | "Parallel test workers". It is the answer of the maintainer in the one-pager interview. | One-pager |
| Which names and limits does the feature use? | The names `toJSON`, `writeCoverage`, `CoverageData`, `switchyardCoverage`, `SWITCHYARD_COVERAGE_DIR`, the file name pattern, the 5 MB limit and the `--clean` option are proposals of the agent. See the open questions. | Assumption |
| Which livery and which folders do the pages get? | The livery and the folders of `.skillsaw/config.json`, which the one-pager skill wrote. The interview record of the one-pager has their sources. | One-pager |

## Changelog

| Date | Author | Change |
| --- | --- | --- |
| 2026-12-02 | Joe Gaudet (agent) | First draft, from the one-pager in review: 9 FR, 4 NFR, 5 work items, 5 decisions. |
| 2026-12-02 | Joe Gaudet (agent) | Linked ADR-0001 from DEC-3 and from Related. |
| 2026-12-02 | Joe Gaudet (agent) | Moved the page from `plans/` to `skillsaw/`, the default folder when `docs/` has a different use. Built again with the current CLI. The interview record is one table with the source of each answer. The compliance section is gone: `prd.regimes` is empty, and Security and permissions has the sentence about personal data. Each mock-up frame opens in the state that its title names. |

The `prd` skill of skillsaw wrote this page. The HTML in this file is the source of truth. The diagrams are the Mermaid sources in it.
