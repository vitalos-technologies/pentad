# ADR-002: TypeScript everywhere: no Python in the product

Status: accepted, 29 Dec 2026.

**Context.** The Owner asked whether a systems language is needed for memory and performance, and whether Python is
out. The engine's maths is a 200-day average, a few comparisons and integer sizing over 150 names. The time goes on
waiting for web calls, not on computing.

**Decision.** One language, TypeScript in strict mode, for the app, the Worker and the rules. Pure rules live in
`packages/core` with no I/O. No Python, no Rust, no Go in the product.

**Consequences.** One toolchain, one test setup, types shared between the API and the app. Python would return only as
a separate batch job if trained models are ever wanted (`docs/99-open-questions.md`, "Later"), and would need its own ADR.
The rule is about the product: repository tooling that never ships, such as the care kit's scripts, may be Python.
