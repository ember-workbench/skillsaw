# The form of each part on each target

A target cannot show each part of a page. This table gives the form of each part. The left
column gives the markup of the part in `index.html`.

| Part of the page | Notion | Linear |
|------------------|--------|--------|
| Contents rail, breadcrumb, Share button, bar of related pages, theme button | Not sent | Not sent |
| Title (`h1`) | The title of the page | The title of the document |
| Overline and lead (`p.lead`) | A paragraph in italics under the title | A paragraph in italics under the title |
| Meta cells (`dl.meta`): status, owner, dates, related pages | A column list, one column for each cell | One table with a row for each cell |
| Status pill (`[data-status]`) | The emoji and the word, with a colour. Green is for accepted, approved, shipped and done. Orange is for draft, proposed, in review and planned. Red is for rejected and blocked. | The emoji and the word in bold. A Linear document has no text colour. |
| Section heading (`section[id] > h2`) | Heading 2, with the emoji first | Heading 2, with the emoji first |
| Fold (`details.more`) | A toggle block with the summary text | A collapsible section with the summary text |
| Summary table (`.tldr`), other tables | A table | A table |
| Grid (`.grid`, `dl.glossary`, `div.exchange`, `dl.work-meta`) | A column list, 2 columns | A table, one row for each cell |
| Callout (`div.callout`) | A callout block | A quote block |
| Requirement or decision card (`article.req`, `article.decision`) | A callout block: the id and the title in bold, then a toggle with the body | Heading 3 with the id and the title, then a collapsible section with the body |
| Work item (`article.work`) | A child page from its `items/WI-n.md`. The parent has one line with the id, the title, the status, the points and the link to the child. | One line with the id, the title, the status and the points. With `data-issue`, the line links the issue. Then a collapsible section with the body. |
| Diagram (`figure.uml`) | See "Diagrams" | See "Diagrams" |
| Picture, mock-up, `iframe` | The picture, if its link is public. Else one line with its name and the link back. | The same |
| Link to a part of this page (`href="#…"`) | The link back to that part | The link back to that part |
| Link to a different skillsaw page | Its record in `.skillsaw/targets.json` for this target. Else its link from `tracker url`. | The same |

## Folds

- **Notion:** use the toggle block of the tool. A toggle can hold each other block, also a toggle.
- **Linear:** a collapsible section is a line `+++ <summary>`, then the content, then a line
  `+++`. Look at the document after the first publish. If Linear shows `+++` as text, write
  the summary as a heading 4 in its place, and tell the user.

## Diagrams

A target draws Mermaid text with its own theme, and has no click, toggle or zoom. Write each
diagram as these blocks, in this order:

1. The title of the figure in bold.
2. One fenced `mermaid` block for each state, with the name of the state above it ("Current",
   "Proposed").
3. One line: "A static diagram. Open this diagram on claude.ai to click, toggle and zoom.",
   with the link back to the figure.
4. A fold "Show the elements of the diagram (N)" with the list of elements from `index.md`. Add
   the word "(Added)", "(Changed)" or "(Removed)" to each element that has that mark.

The page runtime adds the colours of the change marks, so the Mermaid text of the page does not
have them. For a flowchart or a state diagram that uses `:::added`, `:::changed` or
`:::removed`, add these lines at the end of the Mermaid text:

```
classDef added stroke:#157347,stroke-width:2px
classDef changed stroke:#B5651D,stroke-width:2px
classDef removed stroke:#B42318,stroke-width:2px,stroke-dasharray:4 3
```

- Do not add `classDef default`: a state diagram refuses it.
- Do not add the lines to a sequence, class or ER diagram. The words in the list of elements
  carry the marks there.
- If the target shows the Mermaid text as code or as an error, send a picture of the diagram
  when the agent has a tool that renders one. Else keep the code block and tell the user.

## Section emoji

The page styles add the emoji of a section from its id. A target has no styles, so write the
emoji into the heading text. `packages/cli/assets/runtime/base.css` is the source of this table,
and a test keeps the two the same. A section with a different id gets 📄.

| Section id | Emoji |
|------------|-------|
| `tldr` | 💡 |
| `change`, `summary` | 🧭 |
| `examples`, `screens`, `ui` | 🖼️ |
| `how` | ⚙️ |
| `release`, `rollout` | 🚀 |
| `risks` | ⚠️ |
| `codebase` | 🗂️ |
| `interface` | 🧩 |
| `migrations` | 🗄️ |
| `infrastructure` | 🏗️ |
| `interview` | 🎙️ |
| `changelog` | 📝 |
| `glossary` | 📖 |
| `problem`, `context` | 🎯 |
| `goals` | 🏁 |
| `customers` | 👥 |
| `stakeholders` | 🤝 |
| `users` | 👤 |
| `current-state` | 📍 |
| `proposed` | ✨ |
| `requirements` | ✅ |
| `data-api` | 🔌 |
| `security` | 🔒 |
| `compliance` | 📜 |
| `observability` | 📈 |
| `work-items` | 🧱 |
| `future-work` | 🔭 |
| `alternatives`, `options` | 🔀 |
| `open-questions` | ❓ |
| `drivers` | 🧲 |
| `decision` | ⚖️ |
| `consequences` | 🌊 |
| `confirmation` | ✔️ |
