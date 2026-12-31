## A test that proves nothing: break the product before and after the correction

A finding of any pass can say that a test proves nothing, for example a finding of the `test-proof`
guide. But a good test can look bad, and a corrected test can also prove nothing. So break the
product before you change the test, and again after. `polish-once` and `polish-stack` do this for
each such finding that the review level includes.

1. Collect these findings of the pass. They are the suspects of `../skills/test-audit/SKILL.md`.
   Give each one the nearest flag of its table in "Prove each suspect".
2. Do that skill one time for all of them, from "Prepare the worktree" to "Remove the worktree",
   with `fix=yes`. Ask nothing. If the tests need a file with secrets, the verdict is Not proven.
   Its `git add -A` is permitted, because it is only in the temporary worktree.
3. Use the verdict that the proof table gives:

| Verdict | What to do | The round record |
|---------|------------|------------------|
| Proves nothing, From reading | Correct the test. Do the proof again: the corrected test must be Sound. | `fixed`. The remediation names the break, and says that the test failed. |
| Sound | Do not change the test. | Remove the finding: it is not real. |
| Not proven | Do not change the test. | `not-fixed`, with the reason "Not proven: " and the cause. |

- If the corrected test fails with no break, the product has a defect. Add it as a finding of the
  code-review pass, and fix the product.
- If the `test-audit` skill is not installed, each verdict is Not proven.
- In a later round, do not try a Not proven finding again, unless its cause is gone.
