---
'@skillsaw/cli': minor
---

Release checklists. The new `release-checklist` skill writes the release checklist of one application: one Markdown file, `.skillsaw/release-checklists/<app>.md`, with the globs of the application, the items before, during and after the release, the items that block the release, and how the agent checks each item. Then it checks each release against the checklist of each application that the release changes. Each item gets a state with its proof, and each application gets a verdict: Ready or Not ready before the release, Done or Open after it. The skill reads the one-pager of the release. It never deploys and never changes a flag.
