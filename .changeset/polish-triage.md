---
'@skillsaw/cli': patch
---

`triage check` gives a problem line for an item with no signals, where it stopped with a crash. `triage add` refuses signals that are a list before it writes. `triage add`, `build` and `next` accept two items with no update date, and `check` reports them.
