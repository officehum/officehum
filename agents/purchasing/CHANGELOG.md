# @officehum/purchasing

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
- 58d892d: Host contract change: `PurchasingDesk.raisePurchaseOrder`'s input takes a required `draftOnly: boolean`.
  The role now works out the spending limit itself, pricing the order from `compareSuppliers` and adding
  today's orders to the supplier from `listPurchaseOrders`, and sets `draftOnly: true` when the order
  would pass `purchase_order_limit_cents`, when a split would, or when no limit is set. A host desk must
  then save the order as a draft and place nothing, refusing with `over_limit` or `split_order` and the
  draft's id, whatever its own limit says. A host that implements `PurchasingDesk` must honour the flag.

### Patch Changes

- 5aeb389: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.6.1; hook results use Pi Durable's tagged forms
  (`beforeCompact` in the SDK's id-preserving compaction, `onYield` in the Purchasing and Inventory
  reply checks). Package READMEs name 1.6.1. No change to what the packages do.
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
