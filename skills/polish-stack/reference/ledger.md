# The ledger

The ledger is one JSON file: `.skillsaw/polish/<stack-slug>/ledger.json`. It is the memory of
the stack run. Each loop and each reviewer reads it. No agent keeps the stack in its context.

| Field       | Contents                                                              | Who writes it               |
| ----------- | --------------------------------------------------------------------- | --------------------------- |
| `trunk`     | The base of the bottom branch.                                        | `polish stack init`         |
| `branches`  | The stack, bottom up: `branch`, `base`, `pr` and `title` of each one. | `polish stack init`         |
| `round`     | The round that runs. 0 before round 1.                                | `polish stack save`         |
| `rounds`    | The round limit.                                                      | `polish stack init`         |
| `waves`     | The saved heads of each round. `restored` marks a restored round.     | `polish stack save`         |
| `contracts` | The contract map.                                                     | You, in step 3 and in a fix |
| `messages`  | What the loops tell each other.                                       | You, in each phase          |
| `decisions` | The answers of the user.                                              | You, in the Route phase     |
| `report`    | The link or the page key of the stack report (`stack-report.md`).     | `polish stack report`       |

Change only the three lists that you write. After each change, run
`npx @skillsaw/cli polish stack check`. It prints each problem, and it refuses text that is not
STE. With no `gh`, write the other fields by hand, as this example shows:

```json
{
  "version": 1,
  "trunk": "main",
  "round": 1,
  "rounds": 5,
  "branches": [
    { "branch": "orders-api", "base": "main", "pr": 12 },
    { "branch": "orders-page", "base": "orders-api", "pr": 13 }
  ],
  "waves": [{ "round": 1, "start": { "orders-api": "<full SHA>", "orders-page": "<full SHA>" } }],
  "contracts": [
    {
      "id": "C-1",
      "kind": "response shape",
      "name": "GET /api/orders",
      "owner": "orders-api",
      "users": ["orders-page"],
      "where": "server/orders/routes.ts",
      "changed": [1]
    }
  ],
  "messages": [
    {
      "id": "M-1",
      "round": 1,
      "type": "finding",
      "from": "orders-page",
      "to": ["orders-api"],
      "file": "server/orders/routes.ts",
      "line": 42,
      "text": "The route ignores the `status` filter when the page is 2 or more.",
      "decision": "D-1",
      "state": "closed",
      "fixedIn": "orders-api"
    }
  ],
  "decisions": [
    {
      "id": "D-1",
      "round": 1,
      "question": "Do you approve the fix of the `status` filter in the route?",
      "effect": "The test of the route changes in #12. No caller changes.",
      "branches": ["orders-api", "orders-page"],
      "state": "approved"
    }
  ]
}
```

## The contract map

A contract entry is one thing that an upper pull request uses from a lower one. The kinds are
open. Examples: a route, a response shape, an event, a header, an error code, a flag, an
exported function, a database column, a config key, a CSS class.

The stack of a PRD has a layer for each ticket. The contracts between the layers are the reason
for its polish. Start from the list "What the next layer uses" in the body of each back-end pull
request, and from the inputs and the events of each component.

Find the map before round 1:

1. For each pull request, read `git diff <base>...<branch>`: what it adds and what it changes.
2. For each added or changed name of a lower pull request, search the diffs of the pull
   requests above it for a use: `git grep -n <name> <branch>`.
3. Add one entry for each name that a pull request above uses.

| Field     | Contents                                                           |
| --------- | ------------------------------------------------------------------ |
| `id`      | `C-1`, `C-2` and so on.                                            |
| `kind`    | The kind, in your words.                                           |
| `name`    | The route, the event, the function or the other name of the entry. |
| `owner`   | The branch that defines it.                                        |
| `users`   | Each branch that uses it. Each one is above the owner.             |
| `where`   | Optional. The path of the definition in the owner branch.          |
| `note`    | Optional. One sentence, for example the fields that the users read. |
| `changed` | The rounds that changed the entry. You add the round in a fix.     |

The seam reviewer can find an entry that is missing. Add it, and tell the user in the result.

## The owner of a line

The owner of a line is the pull request whose commit range last changed it. Run
`npx @skillsaw/cli polish stack owner <path>:<line> --at <branch>`. The line is a line of the
file at the saved head of `<branch>`: the branch of the loop that found the defect. The command
reads `git blame` and the commit range of each branch, and prints the owner.

- A fix goes in the owner branch. Its test goes in the owner branch only.
- A loop does not fix code that a different pull request owns. It sends a message.
- When the owner is the default branch, the code is not in the stack. Record the finding as
  `not-fixed` in the round record of the loop, with that reason.

## Messages

| `type`            | When                                                                                         | `to`                            |
| ----------------- | -------------------------------------------------------------------------------------------- | ------------------------------- |
| `finding`         | A loop finds a defect whose cause is in code that a different pull request owns.              | The owner branch: one branch.   |
| `contract-change` | A loop changes a contract entry. `contract` is the ID of the entry.                          | Each user of the entry.         |
| `restack`         | A change below has an effect on a rebased branch. The text names what changed below it.      | Each rebased branch with `review: yes`. |

Each message has `id` (`M-1`), `round`, `type`, `from`, `to`, `text` and `state`. `from` is the
branch of the loop that sent it, or `seam` for the seam reviewer. A finding has `file`, and
`line` when it is on one line.

| `state`   | Meaning                                                                                      |
| --------- | -------------------------------------------------------------------------------------------- |
| `open`    | The loops of `to` did not do the work. An open message keeps the stack unstable.             |
| `closed`  | A finding: the owner fixed it, and `fixedIn` is its branch. A contract change: each user checked its callers. A restack notice: each loop of `to` reviewed again. |
| `refused` | The user refused its decision.                                                               |

Close the open contract changes and restack notices for a branch after its loop reviewed in
the next round. Write the text of a message in STE, in your own words.

## Decisions

Ask the user before each change that has an effect on a different pull request:

- a contract change;
- a fix that a different loop, or the seam reviewer, asked for.

1. Add the decision with the state `pending`, and put its ID in `decision` of the message.
2. Ask one question for each decision. Show the change, and its effect on each other pull
   request: the files, the callers and the tests that change, or "no change". If the agent has
   a question tool, use it. If not, ask in text.
3. Write the answer: `approved` or `refused`.
4. After `refused`, set the message to `refused`. Record the finding as `not-fixed` in the
   round record of the loop that found it, with the reason "The user refused the change."

A decision has `id` (`D-1`), `round`, `question`, `effect`, `branches` (each branch that the
change has an effect on) and `state`. `polish stack check` refuses a closed finding or contract
change that has no approved decision.
