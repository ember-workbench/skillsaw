# Interview: lessons

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.
This is a small task: 1 to 3 questions, one time, after the plan of step 4.

## Sources to read first

- The output of `npx @skillsaw/cli lessons find --json`.
- The config of each linter, the type config, the CI workflows and the review guides.
- The code of two places of each class.

## Question bank

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which mistakes do I stop now? | Multi-select. One option for each class, the most frequent first: the mistake, the number of changes, the level and what you will write. Recommend each class that a type, a lint or a test can stop. Show 4 or fewer, and say how many more there are. | **Required.** | The classes of step 5. |
| `<count>` places break the new check now. What do I do with them? | **Correct them in this change** (recommended for 10 places or fewer). **Put them in a list of the check**: only a new one fails, and a ticket has the list. **Correct them in a different change**. | The check finds no place, or each class has 10 places or fewer. | Step 5, item 3. |
| The mistake is a matter of judgment. Is it a rule of the team? | **Yes, for this area**: a section in the review guide of the area. **Yes, for all the code**. **No**: leave it out. | Each class has a check. | The level `guide` or `rule`, or no lesson. |

## Record

This skill makes no page. Give each question, its answer and each assumption in the result.
