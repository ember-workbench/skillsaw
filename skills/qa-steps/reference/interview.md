# Interview: qa-steps

Read `../../../procedures/skillsaw-interviews.md` before you ask a question. It gives the method. One feature is a medium task: 4 to 10 questions.

## Sources to read first

- The request of the user, and the issue, the PR or the thread that it links.
- The PRD (`docs/prd/`): each `FR-n` and `NFR-n`, its acceptance criteria and its phase.
- The one-pager (`docs/one-pagers/`): the release steps, the flag and the rollback.
- The walkthrough of the feature, if there is one (`docs/walkthroughs/`): the accounts and the
  data of the flow.
- `docs/qa-steps/`: a page that covers the feature.
- The README and the deploy files: the address of the test app and the seed data.
- `.skillsaw/config.json`: the `docs` folders and the livery.

## Question bank

Make each question specific to what you found. The recommended option is first.

| Question | Options | Skip when | Changes |
|----------|---------|-----------|---------|
| Which requirements do the checks test? | **The FR and NFR that ship now** (recommended). Name the number of each. **All the requirements**: the later ones are not ready. **A list that the user gives**. | **Required.** | The check cards, `data-covers`, and `#coverage`. |
| Where does the tester run the checks? | **The test app that you found** (recommended): name its address and the flag. **A local app**: give the start command. **An address that the user gives**. | **Required.** | The lead and `#before`. |
| Which accounts and data do the checks need? | **The demo accounts and the seed data that you found** (recommended). **Accounts that the user gives**. **Unknown**: the check tells the tester to mark it Blocked. | **Required.** | The fold of `#before`, and the `Before` term of a check. |
| Which release steps are in the test app now? | **The steps that you found as done** (recommended). The checks of the other steps are not ready. **All steps**. **A list that the user gives**. | The one-pager has one release step. | `data-ready="no"`, the pills and `p.not-ready`. |
| Does a check need access that a tester can lack, such as a flag, a job date or a script? | **Mark the check Blocked without the access** (recommended), and say so in `#before`. **Give the access to the tester**: the user names how. **Remove the check**: give the reason in `#coverage`. | No check needs special access. | The `Before` term of the check, and `#before`. |
| Which requirements get no check, and why? | **The requirements that a tester cannot do by hand** (recommended), with the test or monitor that covers them. **Add a check for each**. | Each requirement has a check. | The table of `#coverage`. |
| Is there a video of the test? | **No video yet** (recommended): the tester pastes the Loom link in the page. **A Loom link that the user gives**. | The user gave a Loom link. | The `--loom` argument of `qa-steps new`, or the `a.loom` link in `#run`. |
| Who owns the checks? | **The owner of the PRD** (recommended). **A tester that the user names**. | **Required.** | The `--owner` argument of `qa-steps new`. |

## Record

Put each question into the table of `#interview` as `../../../procedures/skillsaw-interviews.md` (section 5) says.
A fact that you found in the PRD or the one-pager has that document as its source. A question
that does not apply is also a row, with the reason.
