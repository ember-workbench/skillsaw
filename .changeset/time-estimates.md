---
'@skillsaw/cli': minor
---

Estimates are in days, not points. `links.json` is version 3: the three estimates of a work item (`min`, `median` and `max`) are the optimistic, likely and pessimistic calendar days from the start to Live. `prd check`, the PRD page and its Markdown view say days. The `ticket` and `tickets` skills give each ticket three times in days, and the PRD skill writes the work items in days. Kiln reads version 2 with no estimates, because its numbers are points. A work item can have no estimate: `data-estimate` is optional, and the page says "No estimate". The PRDs of this repo lose their old estimates in points.
