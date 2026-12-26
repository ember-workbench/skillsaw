---
'@skillsaw/cli': minor
---

Add the `remediate-comments` skill. It reads the review comments of a pull request that have no
answer: people, bots and the open findings of the polish rounds. Each thread gets a verdict, a fix
in a commit of its own and a reply with the state, the change and the author line. The skill asks
before the push and before the replies, and resolves a thread only with `resolve=yes`. The new
command `remediate threads` prints the queue, also from a comments file with `--from-file`, and
`remediate reply` posts the replies or writes them to files with `--out`. `polish review` now
refuses `--out` with `--post`, and `polish` and `remediate` refuse a `--repo` value that is not
`OWNER/NAME`. The site has a guide page for the skill, and the Review phase of the skills map and
the Feature workflow have it after `pr`.
