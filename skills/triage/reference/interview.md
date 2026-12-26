# Interview: triage

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps.

- The run questions come one time, before a new run: 0 to 3 questions.
- The item questions come for each item: 2 to 5 questions. Do not use the full budget on a
  clear case.

## Sources to read first

- `npx @skillsaw/cli tracker show`: the tracker and the space.
- An open run in `docs/triage/`, and its `triage.json`.
- For each item: the description, the comments, the child tickets and their states, the owner,
  the dates, the linked pull requests, and the code that it names.
- The pages of the repo: `docs/one-pagers/`, `docs/prd/`, `docs/adr/`. A page can answer
  "is this planned?" or "is this done?".
- The git log: a merged pull request can show that the work of an item is done.

## Run questions

The option that you recommend is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which items must this run review? | **All open projects and epics of the space** (recommended). **One team or project**: the user names it. **Only items with no update for 30 days**. | **Required.** | `--scope` of `triage new`, and the items of step 2. |
| Do you want to continue the open run, or start a new run? | **Continue** (recommended): the run keeps its verdicts. **New run**: the open run stays as it is. | **Required.** Removed when there is no open run. | Which folder the run uses. |
| For the PRD verdict, which mode do you want by default? | **Later** (recommended): note it and continue. **Inline**: stop the run and write the one-pager and the PRD. **Ask each time**. | The user said the mode. | The first option of the PRD mode question. |

## Item questions

Ask the questions of the verdict that you propose, and the questions that the sources do not
answer. The option that you recommend is first, and it is your proposed verdict.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Is this work still wanted? | **Yes, now**. **Yes, but not this quarter**: defer. **No**: close as won't do. | A planned page or a recent update shows that it is wanted. | Keep, defer or close. |
| What verdict do you want for this item? | **Your proposed verdict**, with its reason (recommended). Two other verdicts that the facts permit. | **Required.** This question is the decision. | The verdict. |
| Who owns this item? | **The person with the most child tickets or commits** (recommended). **The current owner**. **Nobody yet**: the comment asks for an owner. | The item has an owner who is active. | The owner field, or a line in the comment. |
| What does "done" mean for this item? | **The outcome that you read from the child tickets** (recommended). **Other**: the user gives it. | The description has a clear goal and a clear end. | The *Done when* part of the interim description. |
| Which project does this merge into? | **The item with the most overlap** (recommended). **Other**: the user names it. | The verdict is not merge. | `into` of the verdict. |
| How do we split it? | **The split that you read from the child tickets** (recommended), with the titles. **Other**: the user gives the parts. | The verdict is not split. | `parts` of the verdict. |
| Until when do we defer it? | **The start of the next quarter** (recommended). **A date**. **No date**: backlog. | The verdict is not defer. | `until` of the verdict. |
| Do we write the PRD now or later? | **The default mode of the run** (recommended). The other mode. | The verdict is not PRD. | `prd` of the verdict. |
| Why do we close it? | **The reason that you found** (recommended): done in another item, replaced, or not wanted. **Other**: the user gives it. | The user gave the reason. | The reason, and the close comment. |

## Record

Write each question and its answer into `interview` of the item in `triage.json`. The source of
an answer is User, Code, Tracker, Assumption, or the name of a page. Record each assumption that
you made with no question.
