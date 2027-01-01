---
'@skillsaw/cli': minor
---

The static analysis is now its own package, `@skillsaw/analysis`. The CLI has a copy of it, so the commands and their output stay the same.

The guides that ship with skillsaw come from the CLI, also in the hook of the plugin. Before, the hook read the folder of the plugin, so one session could have two versions of a guide.

`hints` reads only its own keys of `.skillsaw/config.json`. A mistake in another key, for example `livery`, does not stop the hints now.
