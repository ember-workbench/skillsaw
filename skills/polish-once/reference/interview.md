# Interview: polish-once

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
One round is a small task: 0 to 3 questions.

## Sources to read first

- The request of the user, and the arguments.
- `.skillsaw/config.json`: the `polish` and `pr` sections.
- `git status`, the diff against the base, and the pull request of the branch (`gh pr view`, if
  `gh` is present).
- The case of "Two cases: GitHub or not" in `SKILL.md`: (a) or (b).

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which review level do you want for this round? | Put first the level that the diff gives in the table of `../../../procedures/skillsaw-interviews.md` (section 2), with the numbers of the diff. `medium`: read each changed file in full and fix Critical and Important findings. `low`: read only the changed lines and fix Critical findings. It is the fastest. `high`: also read the callers and the tests, and fix Nit findings too. It costs the most. | **Required.** Removed when a caller gives it. | How deep each pass reads and which severities the round fixes (`passes.md`). |
| Do you want a commit and a review for this round? | `no`: the changes stay in the working tree. You commit them. `yes`: the round makes one commit and one review, with each finding inline and a reply with its remediation. Give the text of the case that applies. Case (a): the round pushes the commit and posts the review on the pull request. Case (b): the round writes the review to `.skillsaw/polish/<branch-slug>/round-<n>.json` and `round-<n>.md` and prints it, and it pushes only to a GitHub host. | **Required.** Removed when a caller gives it. | Step 9: commit and review, or no commit. |
| The diff has commits and also changes that are not committed. Which do you want in the round? | `all`: the round reads the full diff against the base. `committed only`: stop, so that you can stash the other changes first. | **Required.** Removed when the working tree is clean, `comments=no`, or a caller gives it. Files that are not tracked and that other skillsaw skills wrote do not count. | Which changes the commit of the round can contain. |
| Which base do you want for the diff? | The base that you found, with the reason. One or two other branches that are possible. | **Required.** Removed when a caller gives it, or only one base is possible. | The diff that the passes read. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
Record each question by its text.
