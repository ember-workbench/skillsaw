---
'@skillsaw/cli': patch
---

`bug attach` removes more secret values from a log or a JSON file before the copy: an `Authorization` or `Cookie` header after a prefix or in quotes, a full quoted value with spaces or separators, a token after `Bearer`, the password of a URL, each text of a list such as `"set-cookie": […]`, and a secret in the value of a HAR header.
