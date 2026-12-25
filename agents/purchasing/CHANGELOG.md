# @officehum/purchasing

## 0.1.0

### Minor Changes

- b57e545: First public release: every Office Hum package starts at 0.1.0.
- 8a73768: `read_company` no longer tells an outside sender what is for the office only. Purchasing's suppliers
  and spending limit, Inventory's stock locations and crews, Operations' crews and their weekly hours,
  and the IT Help Desk's access groups are refused; and Sales gives the policies without the
  discount ladder or the usual credit. A person's email or phone on the record stays open: it is the
  contact the owner gave for customers to reach them. Nothing changes for staff, a sender the
  host does not know, or a role given no `sender`.
  
  `readCompanyTool` takes `sender` and `outside`, what an outside sender reads in a section's place, and
  `officeOnlySection` is the refusal for a section that is not for them.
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
- 8a73768: Purchasing gives a sender from outside the office no stock level, supplier, price or purchase order, and
  puts no over-limit order or new supplier to a person for them. They already could not start an order.
  Staff, a sender the host does not know, and a role given no `sender` are answered as before.
- f9e578d: Purchasing, Inventory and Sales show their records only to the colleagues on a list, which
  `officehum.json` declares and a business may change. Stock levels, locations and the supplier list are for
  everyone in the office. Supplier prices and orders, stock losses and their value, and leads, quotes and
  the discount ladder each start with a list; the owner is always shown them.
  
  Any colleague may still order supplies, report a count or damaged stock, ask for a write-off and ask for
  a quote. Someone off the list is answered with no price, value or discount. When the host gives a
  `sender`, one nobody knows is refused; a role given no `sender` checks nobody.

### Patch Changes

- 5aeb389: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.6.1; hook results use Pi Durable's tagged forms
  (`beforeCompact` in the SDK's id-preserving compaction, `onYield` in the Purchasing and Inventory
  reply checks). Package READMEs name 1.6.1. No change to what the packages do.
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
