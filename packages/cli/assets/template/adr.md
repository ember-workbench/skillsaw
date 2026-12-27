<agent>
Read: the ADR index, each ADR near the decision, and the code that the decision touches
Ask: Is this an architecture decision or a product decision?
Options: Architecture | Product | The two
Follow-up: For Product, stop and recommend the prd skill.
Ask: Is this ADR for a PRD?
Skip when: The repo has no PRD.
Ask: Who decides?
Write: Each section starts with one sentence. Give facts: numbers, names, limits and paths.
</agent>

# [The decision as a title, for example "Export Jobs Run on the Job Queue"]

## Context

<agent>
Ask: What makes the decision necessary now?
Options: The fact that you found | A date or a contract | Nothing now
Skip when: The request gives the cause.
Write: One sentence with the problem, then the forces as facts with a path and a line.
</agent>

[One sentence: the architecture problem.]

## Decision drivers

<agent>
Read: the limits, the incidents and the tests that the code gives
Ask: When two drivers disagree, which one wins?
Skip when: There is one driver, or one option is best on each driver.
Write: A numbered list. Give a number where you can measure.
</agent>

1. [One driver, with a number.]

## Options considered

<agent>
Ask: Which options do we compare?
Options: The options that you found | Add an option | Remove an option
Write: Two or more options. Each one has a sentence, its advantages and its disadvantages.
</agent>

- [One option: what it is, one advantage, one disadvantage.]

## Decision

<agent>
Ask: Which option does the team choose?
Write: The choice in one sentence, the drivers that it is best on, and what it gives away.
</agent>

[The option that the team chose, and what the decision gives away.]

## Consequences

<agent>
Ask: What becomes harder, slower or more expensive?
Skip when: The user gave the options with their disadvantages.
Ask: How hard is it to go back, and what makes the team look at the decision again?
Options: A signal that you can measure | A date | Not possible to go back
Write: One line for each consequence. Say if it is good, bad or neutral.
</agent>

- [One consequence, and if it is good or bad.]

## Confirmation

<agent>
Ask: How does the team confirm that the code obeys the decision?
Options: A test | A lint or dependency rule | A review check | A metric
</agent>

[The test, the rule, the review check or the metric.]
