# Interview: idea

Read `../../../procedures/skillsaw-page-interviews.md` and `../../../procedures/skillsaw-interviews.md` before you ask a question. They give the method: one free-text question, then rounds of
choice questions, then one follow-up for each choice. Ask each round with the question tool, 4
questions or fewer in each call. Mark no option as recommended. "Other" is always there for an
answer that the options do not give.

## Round 0: the idea, in free text

| # | Question | Options | Skip when | Section |
|---|----------|---------|-----------|---------|
| 1 | What is the idea, in your own words? Write it in the free-text field. | The kinds of idea: **New feature**, **Change to a feature**, **Integration**, **Internal tool**. The words of the user go in "Other". | The user gave the idea after the command (`/skillsaw:idea <idea>`). | `#idea`, and the lead |

The idea is the only free-text answer. Keep its words with no change. A kind with no text is not
an answer: ask again for the words.

## Round 1: sort the idea (one call)

| # | Question | Options | Skip when | Section |
|---|----------|---------|-----------|---------|
| 2 | Who has the problem? | Multi-select. The groups of users of the repo, from the roles, the permissions and the README. For example: **Users**, **Admins**, **Outside parties**, **Our own team**. | Never. | `#problem` |
| 3 | What does the idea touch? | Multi-select: **Screens**, **Data**, **Background jobs**, **Other systems**. Each choice gets a follow-up in round 2. | Never. | `#blast-radius` |
| 4 | What is the worst thing that can happen if we get it wrong? | Single choice. Three risks of this idea, from round 0 and the code, for example data in the wrong tenant, lost data or open access. Then **Only an annoyance**. | Never. | `#worst-case` |
| 5 | How will we know that it worked? | Multi-select: **A usage number**, **Fewer support tickets**, **A user quote**, **Revenue**. | Never. | `#success` |

## Between the rounds: read the code

The answers of round 1 tell you where to read. Read the models, the jobs, the screens and the
services that the choices name. The options of round 2 come from what you find. Give the path of
each one in its description.

## Round 2: one follow-up for each choice

Ask only the rows of the choices that the user made. Start each question with "You chose
<choice>." Ask 4 or fewer in each call.

| # | Question | Options | Ask when | Section |
|---|----------|---------|----------|---------|
| 6 | You chose Data. Which records does it make or change? | Multi-select. The real models and tables, each with its path. | Data in 3. | `#blast-radius` |
| 7 | You chose Background jobs. Which jobs must it go through? | Multi-select. The real jobs and pipelines, each with its path. | Background jobs in 3. | `#blast-radius` |
| 8 | You chose Other systems. Which ones? | Multi-select. The services that the code calls, for example storage, email or a third party. | Other systems in 3. | `#blast-radius` |
| 9 | You chose Outside parties. How do they get in? | Single choice. The ways in that the idea allows, for example a link only, a link and a code, or a sign-in. Then **Not decided** (it goes into `#open-questions`). | Outside parties in 2. | `#blast-radius` |
| 10 | You chose A usage number. Which number? | Single choice. The events or counts that the code records now, or a new count that the idea needs. | A usage number in 5. | `#success` |
| 11 | You chose Screens. Which screens are part of the idea? | Multi-select. The screens that the idea names, and the screens of the code that it changes. Each choice gets a follow-up in round 4. | Screens in 3. | `#mockups` |

## Round 3: the workaround, the scope and the unknowns (one call)

| # | Question | Options | Skip when | Section |
|---|----------|---------|-----------|---------|
| 12 | How do people solve this problem now? | Multi-select. The workarounds that the answers and the code suggest, for example email, a different tool, or a later step on a computer. | Never. | `#problem` |
| 13 | What is not part of this idea? Select each one that is out. | Multi-select. The features next to the idea that the user did not name: the things that people will ask for next. | Never. | `#scope` |
| 14 | What do we not know yet? Select each one to keep as an open question. | Multi-select. The gaps that you found in the code and in the answers, each with the reason. | Never. | `#open-questions` |
| 17 | Which ideas must come before this idea? | Multi-select. The other idea pages of the repo, each with its status. Then **None**. | The repo has no other idea. | The Needs cell of the header |

## Round 4: one follow-up for each screen

Ask one question for each screen of 11, 4 or fewer in each call.

| # | Question | Options | Ask when | Section |
|---|----------|---------|----------|---------|
| 15 | You chose <screen>. What is on it, and what does the user do? | Multi-select. The parts that the screen can have, from the idea and the components of the repo. For example a list, a form, a status, a main action. | One row for each screen in 11. | `#mockups` |

The answers of 15 are the rough mock-up: draw only the parts that the user chose.

## Round 5: anything else (last)

| # | Question | Options | Skip when | Section |
|---|----------|---------|-----------|---------|
| 16 | Is there anything else to add? Write it in the free-text field. | **Nothing else**. **A link or a file**: write the link or the path in the free-text field. | Never. | The section that the answer is about, or `#open-questions` |

Put each part of the answer in the section that it is about. If it is a new question for the
interview, add it to this bank too.

## Sources to read

- The code that the answers name: models, screens, jobs and tests.
- The other pages in `docs/ideas/`, `docs/prd/` and `docs/adr/`: an idea that is there already,
  and the decisions that the idea touches.
- The design tokens of the repo, for the rough mock-ups.

## Record

Each question is a row of `#interview`, with the answer and the source "User". Each fact that you
added in the polish is a row too, with its source ("Code: path", "PRD: FR-n", "ADR-n").
