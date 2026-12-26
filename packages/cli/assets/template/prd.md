<agent>
Read: the accepted idea of the feature, the code that it names, and each PRD near it
Ask: Which idea is the source of this PRD?
Ask: Who owns the PRD and approves it?
Write: Give facts: numbers, names, limits and paths. Each requirement gets Given, When and Then.
</agent>

# [The feature in 3 to 6 words]

## Summary

<agent>
Write: Three sentences from the answers: the problem, the change and the result. Ask nothing.
</agent>

[The problem, the change and the result, in three sentences.]

## Glossary (optional)

<agent>
Read: the names of the models and the screens that the feature touches
Write: One line for each term that a new reader does not know. Ask nothing.
</agent>

- [One term, and its meaning.]

## Problem and Context

<agent>
Read: the idea page and the support tickets that it names
Write: The problem as facts, with numbers. Ask only for a fact that the idea does not give.
</agent>

[Who has the problem, how often, and what it costs.]

## Goals and Non-goals

<agent>
Ask: Which result shows that the feature works, with a number?
Options: The metric that you found, with a target | A different metric | Not known
Skip when: The request or the issue gives the metric and the target.
</agent>

- [One goal with a number, or one non-goal.]

## Customers (optional)

<agent>
Ask: Which customers is this for?
Options: The groups of the idea | All | Some groups
</agent>

[The groups of customers.]

## Internal Stakeholders (optional)

<agent>
Ask: Who in the company must review this, or gets a change from it?
Options: None | The teams that you found | Other names
</agent>

- [One team, and what changes for it.]

## Users and Scenarios

<agent>
Read: the roles and the permissions of the repo
Write: One scenario for each type of user: who, what they do, and the result.
</agent>

- [One user, one scenario.]

## Current State (optional)

<agent>
Read: the code of the feature today
Write: What the code does today, with paths. Ask nothing.
</agent>

[What the product does today.]

## Proposed State

<agent>
Ask: Where does the new logic go in the code?
Options: The module that the code points to | A new module or service | An architecture decision
Follow-up: For An architecture decision, recommend the adr skill.
</agent>

[What the product does after the change.]

## User Interface and Prior Art

<agent>
Ask: Which screens change, and what shows them in the PRD?
Options: The mock-ups of the idea | Screenshots | None
Ask: Which product or UX standard is the best example for this job?
Skip when: The change has no user interface.
</agent>

[Each screen that changes, and the example that it follows.]

## Requirements

<agent>
Ask: Which limit must the feature keep: time, volume, accessibility or cost?
Options: The limit that the problem gives | A different limit | Not known
Write: One card for each requirement, each with Given, When and Then criteria.
</agent>

- [One requirement, with one Given, When, Then criterion.]

## Tests (optional)

<agent>
Read: the tests of the code that the feature touches
Write: The type of test for each requirement, and the test files that change. Ask nothing.
</agent>

- [One requirement, and the test that proves it.]

## Data Model and API Changes

<agent>
Read: the models and the endpoints that the feature touches
Ask: Which data does the feature add or change, and does old data need a backfill?
Options: The fields that you found | A new table | No change
Ask: Which parts of the API change, and who can call them?
Options: The ones that you found, with permissions | Add or remove one | No change
</agent>

[The fields, the tables and the endpoints that change, or "No change".]

## Security and Permissions

<agent>
Read: the permission checks of the code that the feature touches
Ask: The feature touches personal or sensitive data. Which compliance rule applies?
Skip when: The feature touches no personal or sensitive data.
</agent>

[Who can do what, and which data is sensitive.]

## Privacy and Compliance (optional)

<agent>
Ask: For each compliance regime of the config: does it apply to this change?
Options: No, with the reason | Yes, with the requirement that handles it | TBD
Skip when: The config has no compliance regime.
</agent>

[Each regime, and if it applies.]

## Observability and Success Metrics (optional)

<agent>
Read: the monitors and the dashboards of the code that the feature touches
Write: The metric of each goal, and the log or the monitor that gives it. Ask nothing.
</agent>

- [One metric, and where the team reads it.]

## Rollout and Migration

<agent>
Ask: How does the feature go to users, and how do we go back?
Options: The release steps of the idea | A flag with stages | One release, no flag
</agent>

[The steps of the release, and the way back.]

## Work Items

<agent>
Ask: Which teams do the work?
Skip when: The repo has one team.
Write: One work item for each slice, in the order of the dependencies, with an estimate.
</agent>

- [One work item, its team and its estimate.]

## Future Work and Research (optional)

<agent>
Ask: What needs research, and what do we want but not commit to?
Options: The spikes and stretch goals that you found | None | Add one
</agent>

- [One spike or one stretch goal, with a time limit.]

## Alternatives Considered (optional)

<agent>
Ask: Two or more real options are open. Do you want a design review with the votes of the team?
Skip when: The decision cards have one real option each.
Write: One line for each option that the team did not choose, with the reason.
</agent>

- [One option, and why the team did not choose it.]

## Risks

<agent>
Ask: Which risk is the largest, and what decreases it?
Options: The risk that you found, with its mitigation | Another risk
</agent>

- [One risk, and what decreases it.]

## Open Questions

<agent>
Write: One line for each answer that was "Not known", with the person who can answer it.
</agent>

- [One question, and who can answer it.]
