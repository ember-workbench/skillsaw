# Switchyard Coverage Command

Product requirements

A test run writes the coverage of each machine to report files, from each test runner. The new command `switchyard coverage` reads the files, prints the states and transitions that no test reached, and can write one HTML page with the chart of each machine. The roadmap deferred this command because no test run writes its report to a file.

- **Status:** Draft
- **Owner:** Joe Gaudet
- **Created:** 2026-12-02
- **Updated:** 2026-12-02
- **One-pager:** [switchyard coverage: see what the tests did not reach](../../one-pagers/2026-12-02-coverage-command/index.md)
- **Related:** [ADR-0001 Coverage Data Goes to the CLI Through an Explicit Write Call](../../adr/0001-coverage-data-transport/index.md)

> The context of WI-5: the item, the items that it waits for, the requirements that it covers and each part of the PRD that cites them, the endpoints, the data and the diagrams of the items that it waits for, and the rollout. The last section tells what is not in this text.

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

### WI-5 switchyard coverage --html writes the coverage page

Step 4. The template is in `packages/cli/assets/coverage/`. A test with jsdom builds the page of the Fetch run and proves the marks, the click and the text of FR-8. A test proves the dashed lines and the buttons of NFR-3. The page has no outside request.

- **Covers:** [`FR-8`](#FR-8) [`NFR-3`](#NFR-3)
- **Depends on:** [`WI-4`](#WI-4)
- **Estimate:** 5 days
- **Team:** Maintainer
- **Issue:** No issue yet

## Depends on

### WI-4 switchyard coverage reads, merges and prints

Step 3. The command, its usage line and `--clean` are in `@switchyard-ts/cli`. The tests in `packages/cli/tests` use fixture report files for the merge, the older graph, the unknown version and the empty folder. The same-counts test of FR-4 runs in `pnpm test`. The pull request changes the guide page, the two READMEs, the agent skill line and the "Deferred" note of `SWITCHYARD_PLAN.md`.

- **Covers:** [`FR-4`](#FR-4) [`FR-5`](#FR-5) [`FR-6`](#FR-6) [`FR-7`](#FR-7) [`FR-9`](#FR-9)
- **Depends on:** [`WI-1`](#WI-1)
- **Estimate:** 5 days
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

The coverage page of one machine

[Proposed]

[Embedded page: The coverage page: the chart of Fetch with three red dashed transitions, the list of missing parts and the line of the selected transition](../../one-pagers/2026-12-02-coverage-command/ui/coverage-page.html#pick=resolve)

1. One button for each machine shows its counts. A machine with a missing part has a red mark.
2. The chart is the SVG of `toSvg()`. A part that no test reached has a red dashed line, so the mark does not depend on colour only.
3. Each transition that no test took is also a button in a list, for keyboard users. A click shows the line of the text report.

## Requirements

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

### NFR-3 The coverage page does not depend on colour or on a mouse

The page obeys WCAG 2.2 criterion 1.4.1. Each part that no test reached has a dashed line in the chart and a text entry in a list. Each transition that no test took has a button that the keyboard can reach.

- **Given** the page of the Fetch run  
  **When** a user presses Tab to the entry `loading -> done: resolve` and presses Enter  
  **Then** the page shows the line of that transition
- **Given** the page with all colours removed  
  **When** a user looks at the chart  
  **Then** the 3 states and the 3 transitions that no test reached have a dashed line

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

### DEC-1 What does the developer see when the command runs?

The roadmap names the command but no screen. Text is sufficient for CI. A chart shows where in the machine the tests stop.

| Option | Cost | Verdict |
| --- | --- | --- |
| Text and a page [Chosen] | 10 points: WI-4 and WI-5 | The maintainer chose it. The text works in CI, and the page shows the chart. [The three screens](#ui) |
| Do nothing: the report stays in the test process | The roadmap item stays open | No report for all machines, and none in CI logs. |
| Terminal text only | 5 points: WI-4 | Less work, but the reader must find each transition in the code. |
| A Coverage tab on the design page | Approximately 8 points | It works only for a machine that has a design folder. |

**Revisit if:** developers use the text report and nobody opens the page.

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

## Not in this text

- **Requirements:** FR-1 A coverage object gives its report as data; FR-2 In a Node process, the writer writes one report file for each coverage object; FR-3 In a browser page, the writer gives the data to the runner; FR-4 The command prints the text report; FR-5 The command merges the files of one machine as a union; FR-6 The command refuses files that it cannot merge; FR-7 With no report file, the command says how to get one; FR-9 The command can delete the report files; NFR-1 The writer adds 5% or less to the test time; NFR-2 Parallel processes lose no data; NFR-4 The test package stays safe for a browser bundle
- **Decisions:** DEC-2 Which test runners does the first release support?; DEC-3 How does the coverage data go from a test run to the command?; DEC-4 How many files does a test run write?
- **Items:** WI-1, WI-2, WI-3, FW-1, FW-2, FW-3
- **Sections:** Problem and context; Goals and non-goals; Customers; Internal stakeholders; Current state; Security and permissions; Observability and success metrics; Future work and research; Interview record; Changelog

The full PRD: the file `index.md` of the folder of the PRD.
