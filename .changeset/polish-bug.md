---
'@skillsaw/cli': patch
---

`bug attach` removes more secret values from a log or a JSON file before the copy: an `Authorization` or `Cookie` header after a prefix or in quotes, a full quoted value with spaces or separators, a token after `Bearer`, a value after the `=>` of a Ruby hash, the password of a URL and the user of a web URL, each text of a list such as `"set-cookie": […]`, a number in a JSON field with a secret name, and a secret in the value of a HAR header. A log with a very long line does not make the command slow.
