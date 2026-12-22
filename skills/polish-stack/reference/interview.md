# Interview: polish-stack

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
A stack run is a medium task: 3 to 5 questions, before round 1. `polish-once` asks nothing in a
round of this skill.

## Sources to read first

- The request of the user, and the arguments.
- `.skillsaw/config.json`: the `polish` and `pr` sections.
- The stack that `npx @skillsaw/cli polish stack` prints, and the diff of each pull request
  against the branch below it.
- A ledger of an earlier run in `.skillsaw/polish/<stack-slug>/`, if one exists.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| The stack has a fork. Which arm do you want to polish? | One option for each arm: its top branch, and the pull requests that only that arm has. Put first the arm with the given pull request or branch. | **Required.** Removed when the stack has no fork. | `--top` of `polish stack` and `polish stack init`: the branches of the ledger. |
| Which review level do you want for each round? | Put first the level that the largest pull request of the stack gives in the table of `../../../procedures/skillsaw-interviews.md` (section 2), with the numbers of its diff. `medium`: read each changed file in full and fix Critical and Important findings. `low`: read only the changed lines and fix Critical findings. It is the fastest. `high`: also read the callers and the tests, and fix Nit findings too. It costs the most. | **Required.** Removed when a caller gives it. | How deep each loop reads and which severities each round fixes. |
| What is the round limit? | Put first the round limit that the sum of the diffs gives in the table of `../../../procedures/skillsaw-interviews.md` (section 2). `5`: sufficient for most stacks. `2`: for a small stack or a low budget. `8`: for a large stack. Say that each round reviews each pull request that changed. | **Required.** Removed when a caller gives it. | `--rounds` of `polish stack init`: the largest number of rounds. |
| Do you want a review for each pull request and a stack summary? | `yes`: each round writes one review for each pull request, with each finding on its line. The top pull request also gets the stack summary. The skill posts them only after you push. `no`: the skill writes no review. Say for the two options that each round makes local commits, and that the skill does not push. | **Required.** Removed when a caller gives it. | Step 6: the review files, the summary and the posts. |
| Is this contract map correct? | Show the map as a table: the ID, the kind, the name, the owner and the users of each entry. `correct`: the rounds use it. `change it`: the user gives the entries to add, to remove or to correct. | **Required.** Ask it in step 3, after you find the map. | `contracts` of the ledger: what the seam reviewer reads, and which loops get a contract change. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
Record each question by its text.
