# Interview: quick

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
One small change is a small task: 0 to 3 questions.

## Sources to read first

- The request of the user, and the bug page, the issue or the ticket that it links.
- `npx @skillsaw/cli ladder show`: the limits, the rungs and the rules of the ladder.
- The code that the change touches, its tests, and the newest commits of those files.
- The ADRs and the decision cards of the PRD that name those files.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| On which rung does the change start? | **The rung that you found** (recommended): from the request and the files that it names. **Patch**: copy or style only, no behavior changes. **Fix**: a defect, with a test that fails first. **Win**: a small new behavior, with a changeset and the release checklist. | **Required.** | `--claim` of `ladder check`, the test, the polish and the release. |
| The ladder asks: (the `ask` of a rule). What is the answer? | **No** (recommended when the diff does not show it): the rung stays. **Yes**: the change goes to the rung of the rule. | `ladder check` has no open question. | `--answer <id>=yes\|no`. |
| The change went up to (rung): (name each reason). What do you do? | **Take the new rung** (recommended): the steps of that rung. Feature stops this skill and starts the chain. **Split the change**: a smaller pull request now, and a ticket for the rest. **Keep the rung**: only the owner of the ladder, with a reason in the pull request. | `ladder check` gives the rung that you claimed. | The steps of the rung, or `--keep <rung> --reason`. |
| Which bug page does the fix close? | **The page that you found** (recommended): it has the same symptom. **None**: the fix has no bug page. | The rung is not Fix, or `docs/bugs/` has no open page. | `#repro` and `#fix` of the bug page, and its status. |
| Do you approve this plan: the rung, the branch, the test, the polish and the release? | **Yes** (recommended): show the rung with each reason, the branch and its label, the test, the polish level and the release steps. **Change**: the user gives the change. | **Required.** Ask it before the first edit. | The work of steps 3 to 7. |

## Record

This skill makes no page. The pull request body has the rung and its reasons. Give each answer
and each assumption, with its source, to the user.
