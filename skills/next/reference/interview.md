# Interview: next

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Run `npx @skillsaw/cli next --json` first. This is a
small task: 0 to 2 questions. The skill of the next step has its own interview.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which work do you want to continue? | Single choice. One option for each open feature and bug: its title, its owner and its next step. **The oldest work of the user** (recommended) is first. Show 4 or fewer, and say how many more there are. | The user gave a page, a pull request or a branch, or only one work is open. | The page of step 1 |
| What do you want to build now? | Single choice. **The wave** (recommended): name each ticket of `build.waves[0]`. They build at the same time. **One ticket**: the first one of the wave. Then each other ticket that can start. | The next step is not Build, or only one ticket can start. | The argument of `implement` |

Record each answer in the conversation. This skill changes no page, so it adds no changelog row.
