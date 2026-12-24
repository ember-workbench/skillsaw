# The words of each tracker

The skills `ticket`, `tickets`, `bug-report`, `adr`, `idea` and `one-pager` use generic words. This table
gives the name of each one in each tracker. `tracker show` gives the tracker of the repo.

| Generic word | Linear | GitHub | Jira |
|--------------|--------|--------|------|
| Ticket | Issue | Issue | Issue (story, task or bug) |
| Epic: a parent ticket with child tickets | A parent issue with sub-issues | A parent issue with sub-issues | Epic |
| Project: a container of tickets, with a goal and a date | Project | Project (a GitHub Project board) | A parent above the epics (for example an initiative), or a fix version |
| A dependency between tickets | *Blocked by* and *blocks* relations | *Blocked by* and *blocking* relations | *Is blocked by* and *blocks* links |
| A dependency between epics or projects | Project dependencies, or relations on the parent issues | Relations on the parent issues | Links on the epics |
| Space (`tracker.space`) | The team key | The repo, `owner/name` | The project key |
| Estimate in days | The body line `Estimate:` (the Linear estimate is points) | A number field of the project (the likely days) | Original estimate (the likely time), and the body line `Estimate:` |
| Priority | Priority | A single-select field of the project, or a label | Priority |
| Bug: the type of a bug report | The label `Bug` | The issue type `Bug`, or the label `bug` | The issue type Bug |
| Severity | A label: `S1` to `S4` | A label: `S1` to `S4` | The Severity field, if the project has one. If not, a label. |
| Duplicate | The *Duplicate of* relation | Close as duplicate, with a link | The *Duplicates* link |

## Rules

- Use the tool for the tracker that the agent has: an MCP server, or a CLI such as `gh`. If the
  agent has none, give the text to paste.
- When the tracker has no field for a value, put the value in the body and tell the user. Do not
  put an estimate in a field of points: the estimate is in days.
- A GitHub Project board has no dependency field. Put the relations on the issues.
