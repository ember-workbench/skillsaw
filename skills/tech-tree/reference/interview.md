# Interview: tech-tree

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read each idea first. Ask one question for each idea,
oldest first, 4 or fewer in each call. A later question can use the earlier answers.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which ideas must come before <idea>? | Multi-select. **The ideas that its text names or that its Needs cell links now** (recommended), each with its status. The other ideas. **None**. Do not offer an idea that needs <idea> through its own needs. | **Required.** One row for each idea. Removed for an idea with the status rejected or superseded. | `dd[data-meta="needs"]` of the idea |
| These ideas need each other in a loop: <loop>. Which link is wrong? | Single choice. One option for each link of the loop, "<idea> needs <idea>". | `tree check` reports no loop of needs. | `dd[data-meta="needs"]` of the idea of the link |
| Is the order of the tiers correct? | **Yes**. **No**: the user names the idea and the need to add or remove. | Never. Ask it one time, after the build, with the ideas of each tier. | `dd[data-meta="needs"]` of the idea |

Record each answer in the conversation, and in the changelog row of each idea that changed.
