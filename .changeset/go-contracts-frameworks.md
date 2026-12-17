---
'@skillsaw/cli': minor
---

`quality measure` gives the coupling of Go, Rust and Solidity with no toolchain: skillsaw reads the imports itself. A Go repo can have its `go.mod` in any folder, or more than one. Solidity is a new language, with the complexity and size limits and the remappings of Foundry. Go has a second linter, gocognit, for CQ-BRANCH. staticcheck runs in the folder of the nearest `go.mod`, and Clippy at the root of the Cargo workspace. A linter that fails with no finding now shows as "not measured", and not as 0 findings. A git submodule is not in an import graph.

The route handlers of the usual web frameworks are exempt from CQ-PARAM: NestJS, tsoa, TypeGraphQL, FastAPI, Flask, Litestar, Django REST, Spring, Micronaut, JAX-RS, ASP.NET Core, Actix Web, Rocket and axum. The interceptors of gRPC in Go and the functions of the ERC standards are also exempt. `quality.exempt.decorators` of the config adds the decorators of the team.
