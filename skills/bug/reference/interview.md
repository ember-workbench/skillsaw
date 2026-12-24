# Interview: bug

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. This is a small task: 0 to 2 questions. The
`bug-report` skill has its own interview.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| This asks for a new behavior. Which process do you want? | Single choice. **A quick win** (recommended for a small change): start the `quick-win` skill. **A feature**: start the `feature` skill. **A bug report**: the product does not do what it must do. | The request says that something is broken, or gives an error, a screenshot or a log of a problem. | The skill that starts: `quick-win`, `feature` or `bug-report` |
| An open bug report looks the same: (name it and its next step). What do you want? | Single choice. **Continue that bug** (recommended): start `next` with its report, and add the new facts to it. **Write a new report**: the two are different. | `npx @skillsaw/cli next --json` lists no bug with the same screen and symptom. | The skill that starts: `next` or `bug-report` |

Record each answer in the conversation. This skill changes no page, so it adds no changelog row.
