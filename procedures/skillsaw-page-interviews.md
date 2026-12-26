# Page interviews: the idea, the PRD, the bug report and the release one-pager

These two interviews get the words of the user. Also read `skillsaw-interviews.md`: it has the rules for all interviews. Before the first question, do `skillsaw-templates.md`: a template of the team can give the sections and the questions.

## Free-text interview

The `one-pager` skill starts with a free-text interview. The user writes each section in their
own words, so that the page sounds like the team and not like the agent. The `idea` and `prd`
skills ask with the choice interview below, then do the polish of this section.

**Ask.** Ask each question of the skill with the question tool, one question in each call. The
user writes the answer as free text. Each answer is necessary:

- Give no draft answer and no recommended answer. The options of the call are not answers.
- The answer goes in the free-text field of the tool ("Other" in Claude Code). Write that in the
  question text, for example: "Write your answer in the free-text field."
- A question tool can need 2 to 4 options. Give these two, and no others:
  - **Does not apply**: "Write the reason in the free-text field."
  - **Ask me later**: "Ask this question after the other questions."
- If the user chooses **Does not apply** with no reason, ask for the reason with the tool.
  "none" with no reason is not an answer.
- If the user chooses **Ask me later**, ask the question again after the last question. Each
  answer is still necessary.
- If a call comes back with no answer text, ask the same question again with the tool. Do not
  move the interview into a chat message.
- Do not use a form or a widget in place of the question tool. Only an agent with no question
  tool writes the numbered questions in one message, then stops and waits.
- Ask the questions before you read the code in detail. The answers tell you where to read.
- **Anything else, last.** After the last question of the bank, ask "Is there anything else to
  add?" with the options **Nothing else** and **A link or a file**. Put each part of the answer
  in the section that it is about.
- An answer can be an image, alone or with text: a pasted screenshot or a file path. See
  "Images" below.

**Propose a polish.** After the interview, propose a polished text for each section:

1. Keep the words, the order and the voice of the user. Correct the spelling and the grammar.
   Do not add adjectives, sales words or a summary line.
2. Add only facts that you can show: a path, a model, a migration, an ADR, a requirement of the
   PRD, or a fact of the idea. Mark each fact that you add:
   `<span class="added" data-source="Code: path/to/file.py">…</span>`. The source is
   "Code: path", "Idea", "PRD: FR-n" or "ADR-n".
3. Show each section in this order, above its choice:
   - The number and the name of the section, for example "2. Change".
   - **A, your words** and **B, polish**, side by side, each in full. Do not cut the text.
   - "Added:", with each fact that you added and its source.
   - A warning line for each conflict that the user must know before the choice. For example,
     an answer that stops in the middle, or a PRD that gives two values.
4. Below that, the user chooses one: **Accept** (your polish), **Edit** (the user changes B in
   a text field), or **Keep my text** (the words of the user with no change).
   - **Use the form tool first.** If the agent has a form tool (`show_widget` in Claude Code),
     show the polish as one form, "Polish details". Do not use the question tool for the
     polish when the agent has a form tool.
   - **The layout of the form.** One group for each section, in the order of step 3. The
     question of the group is "n. <Section>: which text goes on the page?", with the warning
     line after it. Under the question, show A and B in full, and "Added:" with each fact and
     its source. Then the three buttons: **Accept**, **Edit** and **Keep my text**. **Edit**
     opens a text field with B in it. The last group of the form is "Anything else to add?",
     with a text field. The footer has **Skip** and **Continue**.
   - **Show no button without A and B above it.** A section that the user already chose in
     this interview is not in the form.
   - **Anything else.** Put each part of the answer in the section that it is about, and show
     the changed sections in a new form.
   - **With only a question tool:** ask one call for each section. Start the question with
     "Section n of N: <name>" and the interview question. Then write A, B and "Added:" in the
     question text, above the options. Also put the text of each option in its `preview`.
5. Put the result in the `div.authored` of the section with `data-author="human"` and
   `data-ste="off"`. The prose check does not read it, because a person wrote it. If the user
   asks you to write a section, use `data-author="agent"`, and remove `data-ste="off"`.

**Images.** An image can be in an answer, in a question and on the page:

- **In an answer:** copy the image to `images/<section>-<n>.<ext>` in the folder of the page.
- **In a question:** show the image before you ask, for example the current screen. In Claude
  Code, use `SendUserFile` with `render`. Name the image in the question.
- **In the polish:** show the image in A and in B, in its place in the text. In a form, embed
  the image as a data URI, because a form cannot read a file of the repo. Write a caption and
  alt text for B. The user can change them with Edit.
- **On the page:** put the image in the `div.authored` of its section, as
  `<figure><img src="images/…" alt="…"><figcaption>…</figcaption></figure>`. `check` fails for
  an image with no alt text, or with no file. `publish` sends the file with the page.

**Record.** Each question is a row of the interview record, with the source "User". A fact that
you added is also a row, with its source. An image of the user is a row with the source "User
(image)" and its path.

## Choice interview

The `idea` skill asks one free-text question, then rounds of real choices. The `prd` skill asks
no free-text question: the idea has the words of the user. A choice gets a
follow-up, and the options of a follow-up come from the code. The user selects, and writes in
"Other" only what the options do not give. The question bank of the skill gives each round.

- **Free text one time.** The idea is the only free-text answer. Take it from the argument of
  the command. With no argument, ask it as the first question.
- **Real options.** Each option is a possible answer, with a description of one line. In the
  rounds, mark no option as recommended: the user chooses the words of the page. Use multi-select when more than one answer can be true.
- **No placeholder options.** Do not give options such as "Ask me later", "Does not apply" or
  "I will type it". A user can choose one by accident, and the first option is selected at the
  start. An answer that can be "none" has a real option for it, for example "No screen" or
  "Only an annoyance".
- **Read between the rounds.** The answers of one round tell you where to read. The next round
  has options from what you found, each with its path in the description.
- **A follow-up for each choice.** Start the question with "You chose <choice>." Ask only the
  follow-ups of the choices that the user made.
- **New questions go into the bank.** Ask only the questions of the bank. If a new question is
  necessary, add it to `reference/interview.md` of the skill first, then ask it.
- **Anything else, last.** The last question of the bank is "Is there anything else to add?",
  with the options **Nothing else** and **A link or a file**.
- **The polish.** The A side of each section shows the choices and the text of the user with no
  change. Then do the polish of the free-text interview.
