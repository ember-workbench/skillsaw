# Interview: tree

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read `tree show` and `tree.json` first. Ask 0 to 4
questions. A repo where each page has a parent and a group needs no question.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which groups must the top of the knowledge base have? | **One group for each root one-pager or PRD** (recommended), with its title. **Product areas**: the user names them. **One group**. | `tree.json` has groups. | `groups` |
| Which group does this root page go in? | **The group whose pages it cites or shares a tracker project with** (recommended). The other groups. A new group. | **Required.** Removed when the page has a parent: it goes in the group of its parent. | `place[key].group` |
| Which page is the parent of this page? | **The page that it names in its text or its branch** (recommended). **No parent**: it is a root in its group. | **Required.** For each new page. | `place[key].parent` |
| In which order must the groups and pages be? | **By date, oldest first** (recommended). **By the order that the user gives**. | The user said nothing about the order. | `groups` order, `place[key].order` |

Record each answer in the conversation. The tree has no interview section.
