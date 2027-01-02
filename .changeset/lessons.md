---
'@skillsaw/cli': minor
---

The new skill `lessons` finds the mistakes that come back in the reviews of a repo. It gives each one the strongest thing that can stop it: a design, a type, a lint rule, a test, or a line of a review guide. A proof shows that the check fails on a past mistake.

The new command `lessons find` lists the findings of the polish rounds and, with `--comments N`, the review comments of people. It puts together the same metric or the same guide in two changes or more. `lessons add` keeps the lesson in `.skillsaw/lessons.json`, and `lessons check` fails in CI when nothing enforces it now. A mistake that comes back needs a stronger level.
