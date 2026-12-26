---
'@skillsaw/cli': patch
---

`skillsaw review build` refuses a stage file that is in `stages/`, which the build removes, and a step id or a variant key that puts a copy outside the review folder. `review check` accepts a step with no list of variants and the last line of a file with no newline at its end. `review new` leaves no folder when it stops.
