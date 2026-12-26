# Interview: quick win

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. This is a small task: 0 to 2 questions. The `quick`
skill has its own interview.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| This is a bug. Do you want a bug report first? | Single choice. **A bug report first** (recommended when a person other than the user reported it, or the cause is not known): start the `bug` skill. **Fix it now**: the `quick` skill writes the failing test and the fix. | The request is not a bug, or a bug report of the repo covers it. | The skill that starts: `bug` or `quick` |
| This change looks large: (give the reason). Which process do you want? | Single choice. **A feature** (recommended): the full process, with an idea and a PRD. **A quick win**: the ladder measures the diff, and it stops if the rung is Feature. | The request is one small behavior, a copy change or a style change. | The skill that starts: `feature` or `quick` |

Record each answer in the conversation. This skill changes no page, so it adds no changelog row.
