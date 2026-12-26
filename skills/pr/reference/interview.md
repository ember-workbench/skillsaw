# Interview: pr

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
The required questions come in three rounds, in this order. Round 1: the pull request that
exists, the branch, the base, and the title. Round 2: the draft, the polish, the level and the
round limit. Round 3: the reviews and the order. Then ask the gaps: 0 to 2 questions.

## Sources to read first

- The request of the user, and the arguments.
- `.skillsaw/config.json`: the `pr` and `polish` sections.
- `git status`, the commits and the diff against the base.
- The pull request template of the repo, and `gh pr view` (if `gh` is present).
- The case of "Two cases: GitHub or not" in `SKILL.md`: (a) or (b).

## Question bank

The option that you recommend is first.

The confirmation in step 3 of the skill is not a question of this bank. It shows the title
and the answers together, and the user says yes or gives a correction.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| A pull request is open for this branch already. What do you want? | **Polish it and update it** (recommended): push to the open pull request and run the polish of step 6. **Stop**: change nothing. | **Required.** Removed when no pull request is open for the branch. | Step 1 goes to step 6, or the skill stops. The branch, base, title and draft questions are removed. |
| Which branch do you want for the pull request? | **This branch** (recommended): name it and its count of commits. On the default branch: **two names that you make** in the pattern of the branch names of the remote, for example `fix/sam/abc-123-short-slug`. | **Required.** Removed when the pull request exists. | The branch that step 4 commits to and pushes. |
| Which title do you want? | **Two titles** that obey "Title": one from `pr.titlePattern` and the ticket key, one from the summary of the commits. Recommend the first. | **Required.** Removed when the pull request exists. | The title. |
| How much polish do you want? | Put first: `none` for docs only, `once` for under 50 changed lines, else `loop`. Give the numbers of the diff. `loop`: repeat the four passes until the diff is stable. It gives the best result. `once`: one round; it is faster. `none`: open the pull request with no polish. | **Required.** | Step 6: which skill runs. |
| Do you want to open the pull request first, or polish first? | `pr-first`: open the pull request, then polish. Each round is one commit that the reviewers can see. `polish-first`: polish, then open the pull request with the final code only. Give the text of the case that applies. In case (b), no pull request opens, and the two orders work: `pr-first` writes `pull-request.md` first, then makes one commit and one `round-<n>.md` for each round. The `polish-first` order makes one commit with all rounds. | **Required.** Removed when the polish is `none`. Do not remove it because the case is (b). | The order of steps 4, 5 and 6. |
| Which review level do you want? | Put first the level that the diff gives in the table of `../../../procedures/skillsaw-interviews.md` (section 2), with the numbers of the diff. `medium`: read each changed file in full and fix Critical and Important findings. `low`: read only the changed lines and fix Critical findings. It is the fastest. `high`: also read the callers and the tests, and fix Nit findings too. It costs the most. | **Required.** Removed when the polish is `none`. | How deep each pass reads and which severities each round fixes. |
| Do you want a review for each round? | `yes`: one review for each round, with each finding inline and a reply with its remediation; the change gets a review record. `no`: the polish posts nothing. Give the text of the case that applies. Case (a): the reviews go on the pull request. Case (b): each review goes to `.skillsaw/polish/<branch-slug>/round-<n>.json` and `round-<n>.md`, and to the reply. | **Required.** Removed when the polish is `none`. | If each round commits and makes a review. |
| What is the round limit of the loop? | Put first the round limit that the diff gives in the table of `../../../procedures/skillsaw-interviews.md` (section 2), with the numbers of the diff. `5`: sufficient for most changes. `2`: for a small diff or a low budget. `8`: for a large diff. | **Required.** Removed when the polish is not `loop`. | The largest number of rounds. |
| Do you want a draft pull request? | `draft`: reviewers get no request until you mark it ready. `ready`: reviewers get the request now. | **Required.** Removed when the case is (b): no pull request can open, or the pull request exists. | The `--draft` flag in step 5. |
| The remote is not a GitHub host. Do you want to push the branch to it? | `no`: the commits stay local, and the pull request text is in `.skillsaw/polish/<branch-slug>/pull-request.md`. `yes`: push the branch to `origin`. You then open the request on that host with the text of the file. | The case is (a), the remote is a GitHub host, there is no remote, or the request of the user asks for the push. | The push in step 4, and the push of each polish round. |
| Which base branch do you want? | The base that you found, with the reason. One or two other branches that are possible. | **Required.** Removed when the pull request exists. | The base of the pull request and of the diff. |
| The title pattern needs a value that the branch and the commits do not give (for example `{ticket}`). What is it? | `none`: leave the placeholder out. The values that you found as candidates. | `pr.titlePattern` is absent, or each placeholder has a value. | The title. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
Record each question by its text.
