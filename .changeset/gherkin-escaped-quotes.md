---
'@skillsaw/cli': patch
---

A step with an escaped quote in a `{string}` parameter, such as `the page says "Say \"hi\""`, now matches its step definition. Before, the page showed that the step had no definition.
