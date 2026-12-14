# The rules of a bug report

The `bug-report` skill reads this file for the severity, the text and the last check.

## Severity

The severity says how bad the bug is. The priority says when the team fixes it. Propose the two
from `#impact` and `#workaround`. The user approves them.

| Severity | Meaning | Priority that you propose |
|----------|---------|---------------------------|
| S1 | Data loss, a security hole, or the product is down for all users. | Urgent |
| S2 | A primary flow is broken and there is no workaround. | High |
| S3 | A flow is broken and there is a workaround, or a secondary flow is broken. | Medium |
| S4 | Cosmetic: text, layout or a small visual defect. | Low |

`trackers.md` gives the field of each tracker for the bug type and the severity.

## Write for a reader who was not there

- **The title says what is broken and where**, in the present tense: "The export stops at 500
  rows on the orders page". No "Bug:" prefix: the type or the label says that.
- **Write the general problem.** Start with the one incident, then say who else has it.
- **Keep the exact error text**, in a code block. Do not write it again in your own words.
- **One bug on one page.** Two symptoms with one cause are one page. Two causes are two.
- **Steps start from a state that a reader can make**: a clean account, a named fixture, a URL.
  One action in each step.

## Checklist

- [ ] A security bug went to the private channel, with no page and no public ticket.
- [ ] The search for a duplicate ran, on open and closed tickets.
- [ ] The title says what is broken and where, with no prefix.
- [ ] The steps start from a state that a reader can make.
- [ ] `#happened` has the exact error text.
- [ ] No step that nobody ran is written as a fact.
- [ ] The page and the ticket have no secret and no personal data.
- [ ] A cause, if it is there, is a question in `#notes`, and there is no fix plan.
- [ ] `#impact` starts with the severity and the priority that the user approved.
- [ ] The user said yes before the ticket was filed.
- [ ] `bug check` exits 0.
