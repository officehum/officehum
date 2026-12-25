# @officehum/role-factory

## 0.1.0

### Minor Changes

- b57e545: First public release: every Office Hum package starts at 0.1.0.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- c26a97d: Role packages carry only the evals a bare harness runs; a host keeps any others. `officehum-role
  generate` no longer writes `evals/office.json` or `evals.office.json`, and `officehum-role` drops its
  `office-evals` command. The Role Factory exports its render helpers (`clamp`, `json`, `stubText`,
  `uniqueId`). `@officehum/cli`'s `EvalOffice` can add a host's suites for a role (`roleSuites`).

### Patch Changes

- 2a9447b: Dependency updates: `typebox` 1.4.7; in `@officehum/tools-documents`, `@napi-rs/canvas` 1.2.1 and
  `postal-mime` 4.2.1. No change to what the packages do.
- 8a73768: A role running on an Ultramarine model now gets a short `writing` prompt section: answer first, keep
  to what was asked without dropping required facts, plain sentences, and stop once the work is done.
  Other models see no change, and a role's own instructions win over it.
  
  The default prompt budget rises by 500 tokens to make room for it: 4,500, or 3,500 for a role the
  generator builds to answer customers in real time.
- Updated dependencies [f9e578d]
- Updated dependencies [f9e578d]
- Updated dependencies [2a9447b]
- Updated dependencies [e3a133b]
- Updated dependencies [b57e545]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [f9e578d]
- Updated dependencies [5aeb389]
- Updated dependencies [50a703a]
- Updated dependencies [2910830]
- Updated dependencies [f9e578d]
- Updated dependencies [f9e578d]
- Updated dependencies [c26a97d]
- Updated dependencies [f9e578d]
- Updated dependencies [295770d]
- Updated dependencies [8a73768]
  - @officehum/sdk@0.1.0
