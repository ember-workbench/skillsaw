---
'@skillsaw/cli': patch
---

The `remediate-comments` skill is faster. After each fix, it runs only the tests of the files that it touched. Before, it ran all the gates for each comment, and again in the later steps. Now all the gates run on the last commit with `gates run`. They run again only when the branch review changed the code. The code that the skill pushes always passed each gate.
