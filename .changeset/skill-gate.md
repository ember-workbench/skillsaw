---
'@skillsaw/cli': minor
---

A repo can now require a skill for its new files. Put the rules in `skills.require` of `.skillsaw/config.json`: each rule has a skill, the globs of its files and the globs to ignore. The Claude Code plugin stops the write of a new file that matches, until the agent opens the skill. Each subagent must open the skill too. `skillsaw skills show` prints each rule with the number of files that it matches. The `configure` skill asks which files need a skill. With no rule, a write does not wait and nothing stops it. When the gate cannot run, it permits the write and tells the user.
