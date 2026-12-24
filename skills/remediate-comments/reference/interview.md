# Interview: remediate-comments

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
One pull request is a small task: 0 to 3 questions before the queue. The queue of step 3 can
cause more questions: one for each thread that you cannot sort.

## Sources to read first

- The request of the user, and the arguments.
- `.skillsaw/config.json`: the `remediate`, `polish` and `pr` sections.
- `git status`, `git branch --show-current`, and the pull request of the branch (`gh pr view`,
  if `gh` is present).
- The case of "Two cases: GitHub or not" in `SKILL.md`: (a) or (b).
- The queue of step 3, and the code at the place of each thread.

## Question bank

The option that you recommend is first.

The confirmation of the queue in step 3 of the skill is not a question of this bank. It
shows each thread with its verdict, and the user says yes or gives a correction.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which comments do you want in the queue? | `all` (recommended): people, bots and the open findings of the polish rounds. `people`: only the comments of people. `bots`: only the comments of bots and the open polish findings. | An argument or `remediate.from` gives it. | The `--from` flag of step 3. |
| Do you want the skill to resolve each thread that it fixed? | `no` (recommended): the reviewer resolves a thread after a look at the fix. `yes`: the skill resolves the thread of each Fixed reply. | An argument or `remediate.resolve` gives it, or the case is (b). | The `--resolve` flag of step 8. |
| Where is the comments file? | **The path that the user gives.** **Stop**: the user writes the file first, in the format of `reference/comments-file.md`. | The case is (a), or `file` gives it. | The `--from-file` flag of step 3, or the skill stops. |
| I do not agree with this comment. What do you want? | Give the comment in your words, and the reason. **Decline with this reason** (recommended only when the change is wrong): the reply says Declined and gives the reason. **Fix it as the reviewer asks.** **A ticket**: the change is correct, but not for this pull request. | You agree with each comment. Ask one time for each such thread. | The verdict of the thread. |
| This comment is not clear. What does the reviewer want? | Two changes that the comment can mean, each with the files that it touches. **Ask the reviewer**: the reply is a question, and the thread stays in the queue of the next round. | Each comment has one meaning. Ask one time for each such thread. | The verdict of the thread. |
| This change is real, but it is not a part of this pull request. Do you want a ticket for it? | `yes` (recommended): the `ticket` skill files it, and the reply gives its link. `no, fix it here`: the verdict is Fix. `no, decline it`: the reply says Declined and gives the reason. | No thread is out of scope. Ask one time for each such thread. | The verdict of the thread. |
| The commits are ready. Do you want to push them? | `yes`: push, then post the replies. `no`: the commits stay local, and no reply posts. | `push=yes` or `push=no`. In case (b), ask only if the user asked for a push. | Steps 7 and 8. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
Record each question by its text.
