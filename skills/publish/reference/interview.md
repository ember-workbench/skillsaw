# Interview: publish

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the page, `.skillsaw/targets.json` and the
request first. Ask only the gaps, in one call.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which page do you want to publish? | Single choice. **The page of the last build** (recommended). The pages of the same project, from `npx @skillsaw/cli tree show`. | The request names the page. | The page of the publish |
| Which target? | Multi-select. **Notion**. **Linear**. Mark as recommended each target that has a record of the page in `.skillsaw/targets.json`. | The request names the target, or `docs show` gives the target `notion` or `linear`. | The target of the publish |
| Where does the copy go? | Single choice. **The place of the last publish of this kind** (recommended), from the links of `.skillsaw/targets.json`. For Notion: a parent page that the user names. For Linear: a project or a team that the user names. | `docs show` gives a `place`, or `.skillsaw/targets.json` has a record of the page for the target: the publish is an update. | The parent of the new page or document |
| Send "<title>" to <target>, at <place>? It is <a new copy \| an update that replaces the copy>. | **Yes**. **No, write a file only**. | **Required** for a target that is not the doc target of the config. Skip it for the doc target of the config. | Step 4 sends, or writes the file |

Record each answer in the conversation. This skill does not change the source page, so it adds
no changelog row.
