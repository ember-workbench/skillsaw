# Interview: design-review

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. Read the sources first. Ask the required questions, then the gaps. A
review of one to five choices is a medium task: 4 to 10 questions. A reviewer (procedure B of
SKILL.md) gets no interview: the steps are the questions.

## Sources to read first

- The request of the owner.
- The PRD: each decision card (`article.decision#DEC-n`) with its options, chosen option and
  reason, and the screens.
- The one-pager: each `.tab-panel` with two mock-ups or more, and its `p.viewer-say`.
- `docs/design-reviews/`: a review of the same choices, and its rounds.
- `.skillsaw/config.json`: the `docs` folders and the livery.

## Question bank

Put the option that you recommend first.

| Question | Options | Skip when | Changes |
| --- | --- | --- | --- |
| What must this review decide, in one sentence? | **Your sentence from the open choices** (recommended). **Other words** from the owner. | **Required.** | `purpose`, the `p.lead` and the invite. |
| Which choices go into the review? | **Each open card with two or more real options, and each screen with two or more mock-ups** (recommended): list each. A decided card stays out. **Only some**: the owner names them. **Add a choice**: the owner names it. **Also test a decided card**. Do this only when the owner asks. | **Required.** If the owner says no review, stop. | `--decisions`, `--from-prd`, `--from-one-pager`, the steps. One `interview` row for each decided card that stays out. |
| Do you approve this list of steps? | **Yes** (recommended): open the review. **Change the list** (`review remove-step` takes a step out). **Split into two reviews**: above 10 minutes or 15 steps. | Never skip. Ask after the build (SKILL.md, step 4). | The steps. |
| Who reviews, and in which roles? | **Engineers, designers and product owners of the team** (recommended): the claude.ai sign-in gives the names. **Only some roles**: the owner names them. | **Required.** | The invite and the roles of the summary. |
| Is there a deadline? | **No deadline** (recommended for a small team): the owner closes the review. **A date** from the owner. | **Required.** | `deadline`, the intro and the invite. The CLI does not close at the deadline. |
| Who sees the answers while the review is open? | **Each reviewer sees only their own; the owner sees who answered and how far** (recommended). **The owner also sees the answers before the close**. The intro text then tells the reviewers this. | The owner has no wish: use the recommended option as an assumption. | The intro text. The db rules stay the same. |
| Do the verdicts need other words? | **The default words** (recommended): Use proposed, Keep current, Needs change; Accept, Needs change, Reject; A to D or None. **Other words** for one set. | The owner has no wish. | `verdicts`. |
| What happens when a step changes after the reviewers answered? | **A new round with the changed steps only** (recommended). **A new review**: when most steps change. | The review is new, with no round. | `review round`, or a new folder. |
| Which URL opens the repo files for a reviewer? | **From the git remote and branch** (recommended), for example `https://github.com/<owner>/<repo>/blob/<branch>/`. **No URL**: paths show as text. **Other URL** from the owner. | The remote is a GitHub URL: set `repoUrl` from it, and record it with the source Code. | `repoUrl`. |
| How do the reviewers get the review? | **A claude.ai link** (recommended when the agent can publish an artifact): sign-in, saved answers, the owner view. **The folder in the repo**. Reviewers open `index.html` and send a response file, or answer with Claude Code. | The agent cannot publish an artifact: use the folder. | Step 5 of SKILL.md, and `review invite --link`. |

## Record

Put each question, its answer and its source into the `interview` list of `review.json`. The
source is "User", "Code" with the path, the name of a document, or "Assumption"
(`../../../procedures/skillsaw-interviews.md`, section 5). Record each question by its text.
