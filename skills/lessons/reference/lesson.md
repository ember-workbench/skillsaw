# A lesson: the level, the proof and the record

## The levels

Start at the top. Each level is stronger than the one below it.

| Level | What it does | Use it when | Example |
|-------|--------------|-------------|---------|
| `design` | The mistake cannot be written. There is one way, and the old one is gone. | One owner of the data, one helper or one import path removes the mistake. | Two functions gave a date. One is there now, and it needs a clock. |
| `type` | The wrong code does not compile. | The mistake is a wrong value, a missing case or an argument in the wrong place. | `UserId` and `OrderId` are two types, so a call cannot change them over. |
| `lint` | A linter fails, and its message names the correct way. | The mistake has a form in the source: an import, a call, a name, a comment. Use a rule that the linter has before you write one. | `no-restricted-imports` for the old client, with the name of the new one. |
| `test` | A test fails. | The mistake shows only when the code runs: a contract, a route with no access check, a migration that cannot go back. | One test reads each route, and fails for one with no guard. |
| `guide` | A reviewer of the area reads it. | The mistake needs judgment, and no tool can see it. | "A new job says what occurs when it runs two times." |
| `rule` | An agent reads it in each task. | As `guide`, for all the code. This is the last choice: each session pays for it. | The language of the texts. |

A check that is wrong one time in ten gets turned off. When a lint gives false findings, select a
smaller form of the mistake, or use the next level.

When the repo has many places with the mistake, make the check fail only for a new one: give it a list
of the old places. The list gets smaller, and never larger.

## The proof

| Level | The proof |
|-------|-----------|
| `type`, `lint`, `test` | Put a past mistake back: `git show <commit before the fix>:<file>` in a temporary worktree. Run the check. `proof` has the command and the line of the output that names the mistake. |
| `design` | Show that the old way is gone: a search for it finds nothing. Put the search in the report. |
| `guide` | Give the guide and the diff of a past mistake to a new read-only subagent, with the prompt of `polish-once/reference/area-review.md`. It must find the mistake. With no subagent, say "Not proven" in the report. |

## The record

```json
{
  "rule": "Read the time from the `clock` helper.",
  "seen": [
    { "change": "feat-retry", "place": "src/jobs/retry.ts:42" },
    { "change": "#118", "place": "src/holds/expire.ts:17" }
  ],
  "level": "lint",
  "file": "eslint.config.js",
  "name": "no-restricted-globals",
  "why": "A type cannot forbid a global of the language.",
  "proof": { "command": "pnpm eslint src/jobs/retry.ts", "output": "42:15 error Use clock.now()" }
}
```

| Field | Contents |
|-------|----------|
| `rule` | What to do, in one or two sentences. |
| `seen` | Each change with the mistake, and the place. |
| `file`, `name` | The file that enforces the rule, and a text of that file. The text is the lint rule, the type, the title of the test or the heading of the section. `lessons check` looks for it. |
| `why` | Why no stronger level works. Not necessary for `design`. |
| `proof` | Necessary for `type`, `lint` and `test`. Put no secret in it. |
| `id` | Only for a lesson that came back, for example `L-3`. The level must then be stronger than before. |

`.skillsaw/lessons.json` has all the lessons. Commit it. Change it only with `lessons add`.
