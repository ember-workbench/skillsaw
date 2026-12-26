# Interview: adr

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. One decision is a medium task: 4 to 10 questions.

## Sources to read first

- The request of the user, and the issue, the PR or the thread that it links.
- `docs/adr/`: the ADRs that are near the decision, and their status.
- The PRD and the feature one-pager of the feature, if the decision is for one (`docs/prd/`,
  `docs/one-pagers/`). The *Alternatives considered* section of a PRD often has the options.
- The code that the decision touches: the modules, the config, the deploy files, the tests.
- `.skillsaw/config.json`: the `docs` folders, the livery and the tracker.
- The architecture documents of the repo, if it has them (`README.md`, `docs/architecture/`).

## Question bank

Make each question specific to what you found. Do not ask which drivers the decision has:
give 2 to 4 drivers from the code and the documents as facts, each with a number, and ask only
which driver wins.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Is this an architecture decision or a product decision? | **Architecture** (recommended for a runtime, store, boundary, protocol or library): write the ADR. **Product**: stop. Recommend the `prd` skill. **The two**: write the ADR for the technical part and name the PRD. | The request names a technical choice, or a PRD links the decision as technical. | If this skill continues. |
| Is this ADR for a PRD? | **Yes, the PRD that you found** (recommended when one PRD names the decision). Name it in the option. **A different PRD**: the user gives the folder. **No PRD**: the header says None. | **Required.** Removed when no PRD in `docs/prd/` is near the decision. | The `--prd` argument of `adr new` (with `--decision DEC-n` when a decision card of the PRD names this decision), and the *Related* cell of the PRD. |
| Is this decision for an epic or a project of the issue tracker? | **The epic or the project that you found** (recommended). It is the target of the PRD, the one-pager or the ticket that the request links. **A different one**. The user gives the URL. **None**: the page has no tracker cell. | **Required.** Removed when the repo has no tracker (`tracker show` has exit code 1) and the request names none. | The `--epic` or `--project` argument of `adr new`, and the link on the epic or the project. |
| What makes the decision necessary now? | **The fact that you found** (recommended): name the limit, the incident or the feature. **A date or a contract**. The user gives it. **Nothing now**: the ADR records a decision that the team made before. | The request or a linked document gives the cause. | The first paragraph of `#context`, and the lead. |
| These are the drivers that the code gives. When two disagree, which one wins? | One option for each driver, with its number. The driver that the cause points to is first (recommended). The user can name another driver. | There is one driver, one option is best on all drivers, or the request gives the order. | The items of `#drivers` and the matrix rows. The reason in `#decision`, and what the decision gives away. |
| Which options do we compare? | **The options that you found** (recommended): 2 to 4, with the one that the code uses today. **Add an option**. The user names it. **Remove an option**: the user says why. | **Required.** | The `article.option` cards and the columns of the matrix. |
| Which option does the team choose? | **The option that is best on the driver that wins** (recommended). Give its cost in one sentence. **One other option** for each real alternative, with its cost. | **Required.** The option that the request favours is first. "Not decided" gives the status Proposed. | `p.chosen` and its `data-option`. The status stays Proposed until the deciders accept it. |
| What becomes harder, slower or more expensive? | **The costs that you found** (recommended): list them. **Add a cost**: the user names it. **No important cost**: record that as an assumption. | The user gave the options with their disadvantages. | The `bad` and `neutral` items of `#consequences`. |
| How hard is it to go back, and what makes the team look at the decision again? | **A signal that you can measure** (recommended): a number from a monitor or a volume. **A date**. Review after a fixed time. **Not possible to go back**: say what makes it so. | The decision is easy to go back from (a config value, a flag). | One consequence about the way back, and the monitor in `#confirmation`. |
| How does the team confirm that the code obeys the decision? | **A test** (recommended when a test can fail on a violation). **A lint or dependency rule**. The build stops a violation. **A review check**: a line in the review guide. **A metric**: a monitor with a limit. | The repo has the check, and you can cite it. | The items of `#confirmation`. |
| Who decides? | **The persons that the code owners file or the request names** (recommended). **Other names**: the user gives them. | **Required.** | The `--owner` argument of `adr new` (the *Deciders* cell). |
| Does this ADR replace an older one? | **Yes, the ADR that you found** (recommended when an accepted ADR covers the same decision): supersede it. **No**: the two decisions are different. Say how in `#context`. | No ADR is near the decision. | The status cell of the old ADR, and *Related* of the new one. |

## Record

Put each question into `table.interview` of the page as `../../../procedures/skillsaw-interviews.md` (section 5)
says. The drivers that you found in the code have the source "Code". A
question that does not apply is also a row, with the reason.
