---
'@skillsaw/cli': minor
---

`links.json` is now version 2, for the story stick of Kiln. Each work item also has `min`, `median`, `max`, `team` and `state`. A work item card can have `data-estimate-min` and `data-estimate-max`: the 10th and the 90th percentile of its difficulty, in points, with `data-estimate` as the median. It can also have `data-state`, one of `triage`, `backlog`, `todo`, `started`, `review`, `done`, `in-release`, `live` and `canceled`. `prd check` refuses a range that is out of order, a range with one end only, and an unknown state. The facts of a work item card show the range and the state.
