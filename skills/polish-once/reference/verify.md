# Verify and the review account

## Verify: before the review is posted

A second reviewer checks each claim of the round before the post. The reviewer reads only the
diff of each fix and the record. It did not make the fixes, and it changes no file.

- **If the agent can start a read-only subagent** (for example the `reviewer` agent of Claude
  Code), use the model of `models.verify`, if set: give it the record and the fix commits.
- **If it cannot:** read each fix diff again yourself, as a new reader, before the post.

For each finding the reviewer gives one result:

| Claim | Results |
|-------|---------|
| `fixed` | CONFIRMED, PARTIAL or NOT FIXED |
| `proof` | The command, run again, does not show the failure. `unproven`: the reason is sound or not sound |
| The reason of `accepted` or `not-fixed` | Sound or not sound |
| Each sentence of the remediation | True or false |

A corrected test is CONFIRMED only when its remediation names the break that made it fail
(`../../../procedures/corrected-tests.md`). If not, it is PARTIAL.

1. Send a PARTIAL or NOT FIXED finding back to its pass. Fix it, then verify it again.
2. Correct a false sentence in the record.
3. Change a reason that is not sound: fix the finding, or give a reason that a reviewer can
   check.
4. Write the result in `verify` of the record: `by` (the reviewer), `result` (`confirmed` when
   each claim was true, `corrected` when the round corrected errors) and `notes` (one line for
   each correction).

## The review account

A GitHub App posts the review, as `skillsaw-review` with a bot badge.

1. Run `npx @skillsaw/cli polish app`. It tells which account posts.
2. If no app is configured, it prints the five setup steps. Give them to the user. The user makes
   the app one time, and installs it on each repo or organization.
3. The private key stays out of the repo: in `SKILLSAW_APP_KEY` (the PEM text or a path), or in
   `~/.config/skillsaw/skillsaw-review.pem`. `SKILLSAW_APP_ID` gives the app ID with no config.

With no app, the review posts as the user, with `🪚 skillsaw review` at the top of each
comment. Tell the user once.
