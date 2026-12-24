# Interview: next

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Run `npx @skillsaw/cli next --json` first. This is a
small task: 0 to 2 questions. The skill of the next step has its own interview.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which work do you want to continue? | Single choice. One option for each open feature and bug: its title, its owner and its next step. **The oldest work of the user** (recommended) is first. Show 4 or fewer, and say how many more there are. | The user gave a page, a pull request or a branch, or only one work is open. | The page of step 1 |
| Which ticket do you want to build next? | Single choice. Each ticket of the feature with no pull request, in the order of the stack. **The first ticket that nothing blocks** (recommended). | The next step is not Build, or only one ticket has no pull request. | The argument of `implement` |

Record each answer in the conversation. This skill changes no page, so it adds no changelog row.
