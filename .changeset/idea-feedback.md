---
'@skillsaw/cli': minor
---

The idea page records feedback. A reviewer comments on an element of the page or on the
document, where the page is published. `idea feedback add` records a comment in
`feedback.json`, and `idea feedback set` writes the state that the owner gives it: `open`,
`in-page`, `for-prd` or `declined`. `idea build` shows the record in the page: a count in the
header, a marker on each element with comments, the quoted words, the open questions from
comments and a section "Feedback". Each paragraph of the words of the user and each mock-up
gets a stable id. `idea check` reports an invalid record, and warns about a comment whose
element is gone.
