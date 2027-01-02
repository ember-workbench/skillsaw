# Status: the idea page shows the process

The idea page of a feature shows the status of the feature. A row at the top has one step for
each part of the process: Idea, PRD, Decisions, Tickets, Build, Polish, Prove and Rollout. A bug report
shows the steps of a bug: Report, Repro, Fix and Release. A quick win has no page: its pull
request and the label of its rung show its status.

No skill writes a step. The CLI finds each step from the facts of the repo, each time it builds
a page. A skill moves the status only when it changes a fact:

| Step | The fact that makes it done | Skill |
|------|-----------------------------|-------|
| Idea | The idea has the status Accepted, or it has a PRD. | `idea` |
| PRD | The PRD has the status Approved, Building or Shipped. | `prd` |
| Decisions | No ADR of the feature has the status Proposed. With no ADR, the step is not necessary. | `adr` |
| Tickets | Each work item of the PRD has `data-issue`. | `tickets` |
| Build | Each work item has a pull request in the polish ladders, open or merged, or the PRD is Shipped. | `implement`, then `pr` (`polish ladder open`) |
| Polish | The pull request of each work item is merged or has a polish round. | `polish-stack` |
| Prove | The feature has a Q/A steps page or a walkthrough. | `qa-steps`, `walkthrough` |
| Rollout | The PRD has the status Shipped. The release one-pager comes first. | `one-pager`, then `land`, then `deploy` |
| Report, Repro, Fix, Release | The status of the bug report: Reported, Reproduced, Fixed, Released. | `bug-report`, `repro`, `quick`, `deploy` |

When a skill ends, do this procedure:

1. Build each page that you changed. The build writes the step row again.
2. Run `npx @skillsaw/cli next <page>`, with a page of the feature or the bug report.
3. Put these lines last in the report to the user: the link of the idea page or the bug report,
   the next step and its skill, and "Run `/skillsaw:next <page>` to continue."

With exit code 2, the page is in no feature and no bug. Then tell the user that
`npx @skillsaw/cli next` lists the open work. Do not start the next step: the `next` skill does that.
