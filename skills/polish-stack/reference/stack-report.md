# The stack report

The stack report is one page for the whole stack. `polish stack report` reads the ledger, the
round records of each pull request and git. It changes no branch.

| Section      | Contents                                                                                     |
| ------------ | -------------------------------------------------------------------------------------------- |
| End state    | Stable, round limit or stopped, and the push command.                                        |
| The stack    | Each pull request, bottom first: number, title, branch, size, health before and after, findings fixed and accepted, and the link of its quality report. |
| Contract map | Each entry, with a mark on each entry that changed in the run.                               |
| Messages     | The type, the sender, the owner and the state of each message, and the decision of the user. |
| Rounds       | The loops that reviewed, the heads that moved, the fix commits, and a restored round.        |
| Reviews      | One row for each round record, with the reviewer lab and the author labs.                    |

The page opens small. The end state is open. Each pull request is one row, and each table has
one line and a `Show …` control. The messages are open while a message is open or a decision
waits for the user. A health value shows the meaning of the metric on hover.

A loop reviewed in a round when it has a round record for that round. A section with no data
shows an empty state: the command does not fail.

## Build it

Build it one time, in the report pass, on the top branch. Build it after the quality report of
the top branch, and before the commit of that branch.

- **With `report=repo`:** run `npx @skillsaw/cli polish stack report`. The page goes into the
  quality folder, as `<date>-stack-<top>`. The command writes the page key into `report` of the
  ledger. Stage the folder of the page and the quality index in the commit of the top branch.
- **With `report=artifact`:** run `npx @skillsaw/cli polish stack report --out <dir>`. `<dir>`
  is a new temporary folder outside the repo (`mktemp -d`). Read the page, and publish it as a
  new claude.ai artifact, as "Round record, then the report" of `polish-once` says. Then run
  `npx @skillsaw/cli polish stack report --link <url>`. It writes the link into `report` of
  the ledger.
- **With no tool to publish:** give the user the path of the page, and say so in the result.

`polish stack summary` links the stack report after the stack table. Its marker has `report`:
the link or the page key. So a review app can open the page.
