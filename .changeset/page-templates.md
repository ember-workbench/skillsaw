---
'@skillsaw/cli': minor
---

A team can give a template for each kind of page: idea, PRD, ADR, release one-pager and bug report. `docs set --template KIND=URL` records the link of a template in the doc target. The new `template` command prints the default template of a kind, saves a copy in `.skillsaw/templates/`, and shows its sections. In a template, an `<agent>` block holds the instructions for the interview as labelled lines, and a `[…]` spot holds example text.
