# @officehum/runner

## 0.1.0

### Minor Changes

- e3a133b: Completion evidence can name when the board opened the ticket: `{ticket.createdAt}`, an ISO-8601
  time, beside `{ticket.id}` and `{ticket.data.<path>}`. A check can then ask for work done after the
  ticket, where an older record of the same kind would already match. The manifest validator admits it
  and still refuses any other placeholder with its path; `resolveEvidenceArgs` fills it from the
  ticket's `createdAt`. In a scripted eval, `scriptedProvider`'s new `ticketCreatedAt` option fills
  `{ticket.createdAt}` in a script's tool calls as `ticketId` fills `{ticket.id}`, and `officehum eval`
  passes the trial's ticket's creation time through.
- b57e545: First public release: every Office Hum package starts at 0.1.0.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- c26a97d: `@officehum/runner` now holds the bare eval runner (`piDurableRunner`, with `bareEvalMemory`), so a
  role's evals run with the runner alone. A host extends a trial through `TrialHost`.
- c26a97d: New package `@officehum/runner`: runs one role package on a Pi Durable harness. It holds the harness
  adapter, `loadRole`, `openRoleRun`, the local calendar, the eval judge and cost helpers, key-error
  redaction and the scripted model (`@officehum/runner/testing`). The SDK now exports `COMPANY_FACTS`,
  the path of the company record in a role package.

### Patch Changes

- 5aeb389: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.6.1; hook results use Pi Durable's tagged forms
  (`beforeCompact` in the SDK's id-preserving compaction, `onYield` in the Purchasing and Inventory
  reply checks). Package READMEs name 1.6.1. No change to what the packages do.
- Updated dependencies [236bc55]
- Updated dependencies [f16a7b3]
- Updated dependencies [2a9447b]
- Updated dependencies [e3a133b]
- Updated dependencies [b57e545]
- Updated dependencies [5aeb389]
- Updated dependencies [50a703a]
- Updated dependencies [2910830]
- Updated dependencies [c26a97d]
- Updated dependencies [295770d]
  - @officehum/memory@0.1.0
  - @officehum/sdk@0.1.0
