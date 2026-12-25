# @officehum/sales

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
- 8a73768: An outside sender's action no longer says what the records hold, and nobody is asked to approve one
  that would. Sending an invoice or a reminder, recording or paying a supplier bill, releasing a report,
  revising a budget, a decision about a logged incident, moving a candidate and nudging for open
  timesheets are refused for them. A client's own lead comes without the office's notes, and a quote no
  person has approved without its price. Another customer's contact, booking or invoice is refused like
  one that does not exist. Nothing changes for staff, or for a role given no `sender`, with one
  exception: Payroll and People Ops now also refuse these calls when nobody verified who is asking, as
  their other tools already did.
  
  `defineRole` takes `guards`: hooks that run before the approval gate. `PayrollDesk.flagTimesheet` and
  `requestTimesheetApproval` take `from`, the verified sender.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- 8a73768: Sales takes a `sender`, and a client writing from outside the office reaches only the leads under their
  own address and those leads' quotes, to read or to change. Another client's record is refused like one
  that does not exist, and the pipeline report is for people inside the office. Staff, a sender the host
  does not know, and a role given no `sender` reach the whole pipeline as before.
- e3a133b: `get_quote` also lists one client's quotes, by lead id or company name, newest first, and with
  `createdSince` only those saved at or after a time, reporting `found`. Every quote now carries
  `createdAt`, the instant the desk saved it, and `SalesDesk` gains `listQuotes`, which a host's own
  desk implements. A `quote.request` ticket names the client in its payload (`{ "client": "Acme
  Dental" }`) and declares `get_quote` for that client since the ticket was opened as completion
  evidence, ahead of the person's confirmation: an older quote for the same client does not count. The
  demonstration desk dates a quote's days by the demonstration date but stamps `createdAt` with the
  real time unless a clock is passed.
- f9e578d: Purchasing, Inventory and Sales show their records only to the colleagues on a list, which
  `officehum.json` declares and a business may change. Stock levels, locations and the supplier list are for
  everyone in the office. Supplier prices and orders, stock losses and their value, and leads, quotes and
  the discount ladder each start with a list; the owner is always shown them.
  
  Any colleague may still order supplies, report a count or damaged stock, ask for a write-off and ask for
  a quote. Someone off the list is answered with no price, value or discount. When the host gives a
  `sender`, one nobody knows is refused; a role given no `sender` checks nobody.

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
