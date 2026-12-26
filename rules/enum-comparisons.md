---
paths:
  - '**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs,gts,gjs,vue,svelte}'
  - '**/*.{py,rb,go,java,kt,kts,cs,rs}'
---

## Enum comparisons: compare enum members

A comparison with a string literal (`status == "failed"`, `kind === 'audio'`) is an enum that
the code does not declare. A typo in the string is not an error, a rename does not find every
use, and nothing tells you which values exist. Declare the enum and compare its members.

**Is it an enum?**

It is, when one of these is true:

- The code compares a field, an argument or an API value with a string literal, and the set of
  values is fixed (a status, a kind, a role, a mode).
- Two or more places compare the same value with different literals.
- A dictionary or an object maps literal strings to behaviour (`{"audio": …, "video": …}`).

When some changes between the values are not permitted, the enum is the state of a machine.
Apply `state-machines.md` too.

**How to recognise the smell**

- The same string literal is in two or more files.
- An `if` ladder or a `switch` has string literals as its cases.
- A test asserts a literal string for a status, a kind or a role.
- A type is a union of string literals, and the code also has labels or icons for each value
  in other files.
- A comment lists the values that a field can have.

**What to do**

1. Declare one enum for the set of values, with the library or feature of the table below.
2. Keep the stored values the same as the API or the database sends.
3. Change the value to an enum member at the edge of the system (a parser, a serializer, a
   model field). Inner code gets only members.
4. Compare with a member or a predicate of the enum. Do not compare with a literal.
5. Branch with an exhaustive construct, so that a new member is a compile error or a test
   failure in each branch that does not handle it.
6. Put labels, icons and other data of a value on the enum.
7. Use the member in tests too. An assertion on a literal does not fail when the value changes.

**TypeScript**

Use a real-enums class from `@real-enums/core`. Test a value with an `@is()` or `@isNot()`
predicate. Branch with `match().exhaustive()`. Documentation: https://ember-workbench.dev/real-enums/.

```ts
// ❌ BAD: a typo ('faild') is a silent false
if (upload.status === 'failed') { … }

// ✅ GOOD
import { Enum, is } from '@real-enums/core'

export class UploadStatus extends Enum {
  static Pending = UploadStatus.of('pending')
  static Processing = UploadStatus.of('processing')
  static Failed = UploadStatus.of('failed')

  @is() accessor isFailed!: boolean // with legacy decorators: `@is() declare isFailed: boolean`

  get label(): string {
    return UploadStatus.match(this)
      .when([UploadStatus.Pending], () => 'Waiting')
      .when([UploadStatus.Processing], () => 'Processing')
      .when([UploadStatus.Failed], () => 'Failed')
      .exhaustive()
  }
}

if (upload.status?.isFailed) { … }
```

**Python**

Use `enum.StrEnum` (Python 3.11 and later). A framework enum that extends it is also correct,
for example `TextChoices` in Django.

```python
# ❌ BAD: a typo ("faild") is a silent False
if job.status == "failed":
    retry(job)

# ✅ GOOD
from enum import StrEnum


class JobStatus(StrEnum):
    QUEUED = "queued"
    RUNNING = "running"
    FAILED = "failed"


if job.status is JobStatus.FAILED:
    retry(job)
```

Change the raw value to a member where the value comes in: `JobStatus(raw)` raises
`ValueError` for a value that the enum does not have. Branch with `match` and
`typing.assert_never` in the last case, so that the type checker finds a missing member.

**The library for each language**

| Language | Library or language feature | Exhaustive branch |
|----------|-----------------------------|-------------------|
| TypeScript, JavaScript | real-enums: `@real-enums/core` | `Cls.match(value)…exhaustive()` |
| Python | `enum.StrEnum` (standard library) | `match` with `typing.assert_never` |
| Ruby | The `enum` macro of Active Record for a model field; the `ruby-enum` gem for other values | `case … in` with no `else`, which raises `NoMatchingPatternError` |
| Go | Typed constants with `iota`, and `stringer` (`golang.org/x/tools/cmd/stringer`) for the names | The `exhaustive` linter (`github.com/nishanths/exhaustive`) |
| Java | `enum` (language feature) | A `switch` expression with no `default` |
| Kotlin | `enum class` or `sealed interface` (language feature) | `when` as an expression with no `else` |
| C# | `enum` (language feature) | A `switch` expression; make warning CS8509 an error |
| Rust | `enum` (language feature); the `strum` crate to change a string to a member | `match` with no `_` arm |

**Override a row**

A host repo can set its own library for a language in `.skillsaw/config.json`, under
`rules.libraries`. A value in the config replaces the row of the table.

```json
{
  "rules": {
    "libraries": {
      "python": { "enum": "django.db.models.TextChoices" },
      "typescript": { "enum": "@real-enums/core" }
    }
  }
}
```

The language keys are `typescript`, `python`, `ruby`, `go`, `java`, `kotlin`, `csharp` and
`rust`. This rule reads the `enum` key. `state-machines.md` reads the `stateMachine` key of the
same object. Before you name a library, read the config.

**Exceptions**

- Free text, and a key that the user types.
- A value that a standard defines and that the language or the framework has a type for (an
  HTTP method, a MIME type).
- A value from a third-party API that you do not own. Put the literals in one module of
  constants next to the client.
- The one place that changes a raw value to a member (a parser, a serializer, a migration).
  A literal is correct there.
- Old code that the change does not touch stays as it is. See "In a code review".

**In a code review**

- **Important:** a change adds a comparison of a fixed-set value with a string literal, or
  adds a fixed-set field with no enum.
- **Nit:** a change touches code with old string comparisons and does not convert them. Name
  the values that you see, and point to this rule. Do not ask for the conversion in the same
  pull request.
- Before you report, name the fixed set of values. If you cannot, the string is not an enum.
