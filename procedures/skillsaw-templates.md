# Template: the sections and the questions of the team

A team can have a template for the idea, the PRD, the ADR, the release one-pager and the bug
report (the kinds `idea`, `prd`, `adr`, `one-pager` and `bug`). The team edits the template in
its doc target: a page in Notion, or a document template in Linear. The repo keeps a copy in
`.skillsaw/templates/<kind>.md`. With the target `claude` or `lumberyard`, the copy is the
template, and the team edits the file.

| In the template | Meaning |
|-----------------|---------|
| A heading 2 | One section of the page. "(optional)" in the heading lets you skip the section. |
| An `<agent>` block | Instructions for you, one on each line. It is not text for the page. |
| A `[…]` spot | Example text. It shows the form of the answer. |

| Line of an `<agent>` block | What you do |
|----------------------------|-------------|
| `Read:` | Read these sources before you ask. Do not ask a question that a source answers. |
| `Ask:` | Ask this question with the question tool. |
| `Options: a \| b` | The options of the `Ask:` line above it. "Other" is always there. |
| `Skip when:` | Skip the question above it, or the section when no `Ask:` line is above it. |
| `Follow-up:` | Ask this after the answer of the `Ask:` line above it. |
| `Write:` | The form and the limits of the text of the section. |

A block before the first heading 2 applies to all the interview.

Do this procedure before the interview of one of the five kinds:

1. Run `npx @skillsaw/cli docs show`. When `templates` has a link for the kind, read that page
   or document template as Markdown with the tool of the target. Then send the Markdown to
   `npx @skillsaw/cli template save <kind>` on the standard input. Tell the user each section
   that it prints as new or removed.
2. With exit code 1, the template has a problem. Tell the user each line, and use the copy that
   the repo has. With no tool for the target, use the copy and say so one time.
3. Run `npx @skillsaw/cli template show <kind> --json`. When it prints `null`, the team has no
   template: do the interview of the skill, and stop this procedure.
4. Do the `page` block first. Then do the sections in the order of the template:
   - **A section with an `<agent>` block:** obey its lines.
   - **A section with no block and a known id:** ask the question of the bank for that section.
   - **A section with no block and an id that starts with `t-`:** ask one free-text question.
     Use the heading as its words.
   - **A section with no block and no spot:** write it from the repo and the code. Ask nothing.
5. Ask each **Required** question of the bank that the template did not ask, and that no
   argument and no config value answers.
6. Ask the bank questions of each section in `kept`. The template does not have these sections,
   but the page needs them. Tell the user which sections they are.

Write the page with these rules:

- A section with a known id goes in the section of the page with that id.
- A section with a `t-` id is a new section: `<section id="t-…" data-template>` with the
  heading as its `h2`. Put the new sections before `#interview`, in the order of the template.
- The sections of the kind keep their order on the HTML page, because `check` needs it. The
  copy in Notion or Linear has all the sections in the order of the template.
- Never copy an `<agent>` block or a `[…]` spot into the page or into a copy.
- Record each question and answer in `#interview`, as `skillsaw-interviews.md`, section 5, says.

Commit `.skillsaw/templates/` with the page.
