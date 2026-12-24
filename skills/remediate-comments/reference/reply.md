# The reply record and the reply

The reply record is the result of one round: a JSON file that you write.
`npx @skillsaw/cli remediate reply` makes one reply from each entry.

## Rules for the text

The text rules of `polish-once/reference/round-comment.md` apply:

- Write in ASD-STE100 Simplified Technical English. The command refuses a record whose text
  fails `prose check`.
- Write each reply in your own words. Do not paste the text of the reviewer, the output of a
  tool or a log.
- A reply always says what changed, or gives the reason. The command refuses "None.".
- Keep a reply short: one to three sentences. Name the function or the file that changed, and
  the test that shows the fix.

## The record

Write it to `.skillsaw/remediate/<branch-slug>/round-<n>.replies.json`. `<n>` is the round
number of this skill, from 1. Before its first file, add `.skillsaw/remediate/` to the ignore
file of the formatter (for example `.prettierignore`), if one exists, and tell the user.

| Field      | Contents                                                                                         |
| ---------- | ------------------------------------------------------------------------------------------------ |
| `round`    | The round number.                                                                                |
| `agent`    | The agent that made the fixes, for example `Claude Code` or `Codex`. Do not write the name of a different agent. |
| `authors`  | The author labs (`../../../procedures/cross-lab-review.md`), for example `["anthropic"]`.                            |
| `reviewer` | Optional. The `<lab>/<model>` of the cross-lab check, when `reviewer` is not `self`.            |
| `replies`  | A list. One entry for each thread that gets a reply.                                             |

| Reply field    | Contents                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------- |
| `thread`       | The `id` of the thread in the queue. One thread has one reply in a round.                    |
| `state`        | `fixed`, `declined`, `ticket` or `answered` (`triage.md`).                                  |
| `text`         | What changed, the reason, or the answer.                                                    |
| `sha`          | Necessary for `fixed`: the short SHA of the fix commit.                                     |
| `ticket`       | Necessary for `ticket`: the link of the ticket.                                             |
| `to`           | Optional. The author of the comment.                                                        |
| `path`, `line` | Optional. The place of the thread. The reply files of case (b) show them.                   |

```json
{
  "round": 1,
  "agent": "Claude Code",
  "authors": ["anthropic"],
  "replies": [
    {
      "thread": "2201",
      "state": "fixed",
      "text": "`finish()` now sets the count to zero. A new test shows the defect.",
      "sha": "3f9c2ab",
      "to": "sam",
      "path": "src/jobs/retry.ts",
      "line": 42
    },
    {
      "thread": "comment-2188",
      "state": "answered",
      "text": "The job API does not change. Only `Retry` reads the count.",
      "to": "kim"
    }
  ]
}
```

## The reply

The CLI writes it: the state, your text, the author line and a hidden marker.

```markdown
✅ **Fixed** in [`3f9c2ab`](https://github.com/acme/widget/commit/3f9c2ab)

`finish()` now sets the count to zero. A new test shows the defect.

— Authored by Claude Code (anthropic) 🤖
<!-- skillsaw:review {"skill":"remediate-comments","round":1,"thread":"2201","state":"fixed","authors":["anthropic"]} -->
```

| State      | First line                              |
| ---------- | --------------------------------------- |
| `fixed`    | ✅ **Fixed** in the commit, with a link |
| `declined` | ⏸️ **Declined**                         |
| `ticket`   | 🛠️ **Ticket**, with the link            |
| `answered` | 💬 **Answered**                         |

- The author line names the agent and its labs. With a reviewer, it also says
  ", reviewed by `<lab>/<model>`". The account of the user posts the reply when no review
  account is configured, so the line tells a reader who wrote the text.
- The marker is the marker of `../../../procedures/cross-lab-review.md`, with the round, the thread and the
  state. `remediate threads` reads it: a thread whose last comment has it is not in the queue,
  and gets no second reply. When the reviewer writes after the reply, the thread comes back.
  The marker counts only from a bot, from the author of the pull request or from a person
  with write access.
- A thread reply goes in its thread. A reply to a review body or to a top-level comment is a
  new comment of the pull request, and starts with a link to the comment that it answers.
- If GitHub refuses a thread reply, the CLI posts it as a comment of the pull request, with
  the place of the thread, and prints a line.

## Post it

- **Case (a):** run `npx @skillsaw/cli remediate reply --pr <number> --record <file>`. Add
  `--thread <id>` to post one reply only, and `--resolve` only with `resolve=yes`. It prints
  the link of each reply. With `--resolve`, exit code 1 means that a thread did not resolve:
  the reply is there, and the line says why.
- **Case (b):** run
  `npx @skillsaw/cli remediate reply --record <file> --out .skillsaw/remediate/<branch-slug>`.
  It writes `round-<n>.json` and `round-<n>.md`. Print the Markdown file.
