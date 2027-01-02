# Interview: land

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
A landing is a small task: 0 to 3 questions, one time, before the first verifier.

## Sources to read first

- The request of the user, and the arguments.
- `npx @skillsaw/cli polish stack`, and the state of each pull request (`gh pr view`).
- `.skillsaw/config.json`: `land`, `models.verify` and `tests`.
- `git log --oneline -20 origin/<trunk>`: commits that end with `(#123)` come from a squash merge, and
  `Merge pull request` comes from a merge commit.
- The workflows that run on a push to the trunk: a merge can start a deploy.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| What may I do with these pull requests? | Single choice, with the number of pull requests and the trunk in the text. When a push to the trunk starts a deploy, say so in each option. **Merge each one when it is ready**: you merge, move the next branch and push it, with no other question. Put it first when the user asked to merge or to land. **Ask before each merge**. **Get them ready, and stop**: no merge. Put it first when the user asked only for a green CI. | **Required.** Removed when the user gave `merge`. | The argument `merge`. |
| How do they merge? | **The method of the last commits of the trunk** (recommended), with two of them. The two other methods. | `land.method` or the argument is set, or the repo permits only one method. | `land start --method`. |
| Nothing but the author can verify this change. Do you accept a verdict from me? | **No** (recommended): you verify it, and I write your verdict. **Yes**: your name is in the verdict as the person who accepted it. | The agent can start a subagent, or the CLI of a different lab is installed. | `acceptedBy` of the verdict. |
| Which parts must the verifier run as a user? | The flows that you found, one for each pull request, from its criteria and its Q/A steps. | The pull request has acceptance criteria. | The prompt of `verify.md`. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
