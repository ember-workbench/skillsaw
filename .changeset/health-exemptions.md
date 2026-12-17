---
'@skillsaw/cli': minor
---

The health no longer counts a parameter list that the author cannot change. In Python, `self`, `cls`, `*args` and `**kwargs` do not count. The signatures that Express, Django, a context manager and ASGI set are exempt from CQ-PARAM. A `skillsaw-exempt CQ-PARAM: <reason>` comment above a function exempts the metric for that function. `quality measure` and the report list each exempt metric, and `quality.exempt` of the config sets the permitted metrics and the framework switch.
