<agent>
Read: the approved PRD of the feature, its ADRs, and the code that they name
Write: Keep the words of the user. Propose a polish, and add each technical fact with its source.
</agent>

# [One emoji, then the title in lower case]

## The Overall Change + Purpose

<agent>
Ask: What is the overall change, and its purpose?
Write: 1 to 3 sentences.
</agent>

[The overall change and its purpose, in 1 to 3 sentences.]

## Which Parts of the Codebase Are Involved

<agent>
Read: the work items of the PRD
Ask: Which parts of the codebase are involved?
Write: A list by app or package.
</agent>

- [One app or package, and what changes in it.]

## Release Logistics

<agent>
Ask: What are the release logistics? Does it have to release in stages?
</agent>

[The stages of the release, or "One release".]

## Interface Components Being Changed

<agent>
Ask: Which interface components change?
Follow-up: Ask what will feel unfamiliar to longtime users, and what is totally new.
Skip when: The PRD has no user interface.
</agent>

[What changes on the screens, and what is totally new.]

## Key Risks

<agent>
Read: the risks of the PRD
Ask: What are the key risks, from security risks to angry users?
</agent>

- [One risk, and what decreases it.]

## Migrations

<agent>
Read: the data model section of the PRD
Ask: Which migrations are there?
Follow-up: Ask which apps have migrations, and if there is an impact on search indices.
</agent>

[The schema changes and the data migrations, or "None".]

## Infrastructure Changes

<agent>
Ask: Which infrastructure changes are there?
Follow-up: Ask if that change goes first, and if it can ship apart.
</agent>

[The infrastructure changes, or "None".]
