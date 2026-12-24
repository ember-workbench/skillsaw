---
'@skillsaw/cli': minor
---

A parameter list within its limit now scores 100 in the health. Before, a function with 3 of 4 permitted parameters scored 75, so only a change of a public signature could raise its health. Above the limit the score is the same as before. The health of old code can go up with no change of the code: compare two reports only when the same version made them.
