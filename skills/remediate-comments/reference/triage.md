# Triage: the verdict of each thread

Each thread of the queue gets one verdict. Read all the comments of the thread: a later
comment can change the request.

| Verdict | When | Action | Reply state |
|---------|------|--------|-------------|
| Fix | The comment asks for a change, and the change is correct. | Step 4 of the skill: a test first when the behaviour changes, the fix, the gates and one commit. | `fixed`, with what changed and the commit. |
| Decline | The change is wrong or not necessary, and the user agrees. | No commit. | `declined`, with the reason. |
| Ask | The comment is not clear, or you do not agree with it. | Ask the user (`interview.md`). Then use one of the other verdicts. | The state of that verdict. |
| Out of scope | The change is correct, but it is not a part of this pull request. | With a yes from the user, file a ticket with the `ticket` skill. | `ticket`, with the link. |
| Answer | The comment is a question about the code, and it asks for no change. | No commit. Read the code, and answer with facts that the reviewer can check. | `answered`, with the answer. |
| No request | The comment is an approval or praise, or a bot report with no finding (for example a coverage table). | No commit and no reply. | None. List it in the result. |

## Rules

- Do not use Decline with no yes from the user. A reviewer must not find that the agent
  refused a comment alone.
- The request gives the verdict. A comment of a bot gets the same verdicts as a comment of a
  person. Make sure that a bot finding is real before a fix: read
  the code, and run the tool again when you can.
- A polish finding in the queue has the state Not fixed, most times because it was below the
  level of its round. Its verdict is Fix when the user wants it fixed now, else Decline with
  the reason of the round.
- A thread with a suggestion block gets the verdict Fix only when the suggested code is
  correct as it is in the full file. If not, write the fix yourself and say so in the reply.
- Two threads that ask for the same change get one fix commit. The reply of the first is
  `fixed`. The reply of the second is `fixed` with the same commit, and names the first
  thread. This is the one exception to "one commit for each thread".
- When two threads disagree with each other, ask the user. Do not select one in silence.
- An outdated thread whose code is gone needs no change. Its verdict is Answer: say which
  commit removed the code.
- With the reply "Ask the reviewer", the state is `answered` and the text is the question.
  The thread comes back in the next round when the reviewer answers.

## The table for the user

Show the queue in this form before you change code:

```markdown
| # | From | Place | Request | Verdict |
|---|------|-------|---------|---------|
| 1 | sam | `src/jobs/retry.ts:42` | Set the retry count to zero after a success. | Fix |
| 2 | lint-bot (bot) | `src/jobs/queue.ts:12` | Remove an import that has no use. | Fix |
| 3 | kim | The pull request | Asks if the job API changes. | Answer |
| 4 | polish round 1 | `src/jobs/old.ts:3` | The docstring is not in the package style. | Decline: below the level of the round. |
```
