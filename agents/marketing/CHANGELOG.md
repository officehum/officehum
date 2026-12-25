# @officehum/marketing

## 0.1.0

### Minor Changes

- b57e545: First public release: every Office Hum package starts at 0.1.0.
- 8a73768: Marketing takes a `sender`, and shows a sender from outside the office no draft and no audience list,
  and puts no approval to a person for them. Services, prices and a post of their own words stay open.
  Staff, a sender the host does not know, and a role given no `sender` are answered as before.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- f9e578d: Support, Front Desk and Marketing declare who may see their records in `officehum.json`, and a business may
  change each list. Support's cases and credits start with a list; the owner is always shown them. Clients'
  contact details, bookings and contacts, and drafts and audiences are for everyone in the office.
  
  Any colleague may still log a complaint with Support, find its number and hand it on; any other case is
  answered like one that does not exist. When the host gives a `sender`, one nobody knows is no longer shown
  bookings, contacts, drafts or audiences; a role given no `sender` checks nobody. Front Desk takes a
  `company`, the colleagues a sender is checked against; omitted, the handbook's.

### Patch Changes

- c26a97d: Role packages carry only the evals a bare harness runs; a host keeps any others. `officehum-role
  generate` no longer writes `evals/office.json` or `evals.office.json`, and `officehum-role` drops its
  `office-evals` command. The Role Factory exports its render helpers (`clamp`, `json`, `stubText`,
  `uniqueId`). `@officehum/cli`'s `EvalOffice` can add a host's suites for a role (`roleSuites`).
- f9e578d: The sample company in the handbook gives each person's departments, which decide who a role shows its
  records to when it runs on its own harness.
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
