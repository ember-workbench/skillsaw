# Exempt metrics

A function can have a parameter list that its author cannot change, because a framework or an
SDK calls the function. The count of its parameters is then not a fault.

- **The count of Python.** `self` or `cls` at the start, `*args` and `**kwargs` do not count.
- **A framework signature.** These are exempt from CQ-PARAM with no comment: the middleware
  and the error handler of Express, a signal receiver and an admin hook of Django, `__exit__`
  and `__aexit__`, an ASGI application, an interceptor of gRPC in Go, and a function of an ERC
  standard in Solidity. `"frameworks": false` in `quality.exempt` stops this.
- **A route handler.** The framework fills its parameters from the request, so the list is the
  interface of the route. skillsaw finds a route handler from its decorator, annotation or
  attribute:

  | Language   | Frameworks                              | Example                      |
  | ---------- | --------------------------------------- | ---------------------------- |
  | TypeScript | NestJS, tsoa, TypeGraphQL               | `@Get()`, `@Query()`         |
  | Python     | FastAPI, Flask, Litestar, Django REST   | `@router.get()`, `@api_view` |
  | Java       | Spring, Micronaut, JAX-RS               | `@GetMapping`, `@GET`        |
  | Kotlin     | Spring, Micronaut, JAX-RS               | `@GetMapping`, `@GET`        |
  | C#         | ASP.NET Core                            | `[HttpGet]`                  |
  | Rust       | Actix Web, Rocket, axum                 | `#[get("/")]`                |

  An axum handler has no attribute of its own: skillsaw finds it only with `#[debug_handler]`.
- **A decorator of the team.** Put its name in `quality.exempt.decorators`, for example
  `["command", "app.task"]`. A function with that decorator is exempt from CQ-PARAM.
  `command` also matches `@cli.command()`.
- **A comment.** For other cases, put `skillsaw-exempt <ID>: <reason>` in the comment directly
  above the function, or at the end of its first line:

  ```ts
  // skillsaw-exempt CQ-PARAM: The queue library calls the handler with these arguments
  export function onJob(job, attempt, context, done, extra) {}
  ```

  The reason is necessary. With no reason, the comment has no effect and the measurement gives
  a warning. The comment can exempt only CQ-PARAM. To permit more, set `quality.exempt.metrics`,
  for example `["CQ-PARAM", "CQ-NEST"]`. A comment never exempts CQ-LOC, CQ-COUP or a linter
  rule.
- An exempt metric is not in CQ-HEALTH and breaks no limit. The other metrics of the function
  count as usual. `quality measure` and the report list each exempt metric with its reason.
- Use the comment only for a signature that the function cannot change. Do not use it to
  raise the health. In a review, each `skillsaw-exempt` comment that the change adds is a
  finding: `Nit` when the reason is correct, `Important` when the function can change its
  parameters.
