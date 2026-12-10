# @officehum/sales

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
- e3a133b: `get_quote` also lists one client's quotes, by lead id or company name, newest first, and with
  `createdSince` only those saved at or after a time, reporting `found`. Every quote now carries
  `createdAt`, the instant the desk saved it, and `SalesDesk` gains `listQuotes`, which a host's own
  desk implements. A `quote.request` ticket names the client in its payload (`{ "client": "Acme
  Dental" }`) and declares `get_quote` for that client since the ticket was opened as completion
  evidence, ahead of the person's confirmation: an older quote for the same client does not count. The
  demonstration desk dates a quote's days by the demonstration date but stamps `createdAt` with the
  real time unless a clock is passed.

### Patch Changes

- c26a97d: Role packages carry only the evals a bare harness runs; a host keeps any others. `officehum-role
  generate` no longer writes `evals/office.json` or `evals.office.json`, and `officehum-role` drops its
  `office-evals` command. The Role Factory exports its render helpers (`clamp`, `json`, `stubText`,
  `uniqueId`). `@officehum/cli`'s `EvalOffice` can add a host's suites for a role (`roleSuites`).
- Updated dependencies [2a9447b]
- Updated dependencies [e3a133b]
- Updated dependencies [b57e545]
- Updated dependencies [5aeb389]
- Updated dependencies [50a703a]
- Updated dependencies [2910830]
- Updated dependencies [c26a97d]
- Updated dependencies [295770d]
  - @officehum/sdk@0.1.0
