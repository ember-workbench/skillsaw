# The words of each tracker

The skills `ticket`, `tickets`, `adr`, `idea` and `one-pager` use generic words. This table
gives the name of each one in each tracker. `tracker show` gives the tracker of the repo.

| Generic word | Linear | GitHub | Jira |
|--------------|--------|--------|------|
| Ticket | Issue | Issue | Issue (story, task or bug) |
| Epic: a parent ticket with child tickets | A parent issue with sub-issues | A parent issue with sub-issues | Epic |
| Project: a container of tickets, with a goal and a date | Project | Project (a GitHub Project board) | A parent above the epics (for example an initiative), or a fix version |
| A dependency between tickets | *Blocked by* and *blocks* relations | *Blocked by* and *blocking* relations | *Is blocked by* and *blocks* links |
| A dependency between epics or projects | Project dependencies, or relations on the parent issues | Relations on the parent issues | Links on the epics |
| Space (`tracker.space`) | The team key | The repo, `owner/name` | The project key |
| Estimate | Estimate | A number field of the project | Story points |
| Priority | Priority | A single-select field of the project, or a label | Priority |

## Rules

- Use the tool for the tracker that the agent has: an MCP server, or a CLI such as `gh`. If the
  agent has none, give the text to paste.
- When the tracker has no field for a value (for example no estimate field), put the value in
  the title as a prefix, for example `[3]`, and tell the user.
- A GitHub Project board has no dependency field. Put the relations on the issues.
