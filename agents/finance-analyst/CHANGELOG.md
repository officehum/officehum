# @officehum/finance-analyst

## 0.1.0

### Minor Changes

- b57e545: First public release: every Office Hum package starts at 0.1.0.
- f9e578d: The Bookkeeper and the Finance Analyst show their records only to the colleagues on a list, which
  `officehum.json` declares and a business may change. The Bookkeeper's are customer invoices, supplier
  bills, and bank balances and payments; the Finance Analyst's is the company's results, margins, cash and
  budget. When the host gives a `sender`, a colleague off the list and a sender nobody knows are refused
  and told who can help; the owner is always shown them, and a role given no `sender` checks nobody.
  
  Any colleague may still explain a variance or ask for a budget revision, and is answered without a
  figure. `read_company` has a new `budget_lines` section for them: each line's id, name and kind, with no
  amount.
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

### Patch Changes

- 8a73768: The Finance Analyst no longer reads the company's figures for a sender the host says wrote from outside
  the office. A new hook refuses the period list, budget against actual, margins, receivables, the cash
  forecast, saving a report draft and the budget section of the company record, and names the person who
  decides what financial information leaves the company. Staff, a sender the host does not know, and a
  role given no `sender` are answered as before.
- c26a97d: Role packages carry only the evals a bare harness runs; a host keeps any others. `officehum-role
  generate` no longer writes `evals/office.json` or `evals.office.json`, and `officehum-role` drops its
  `office-evals` command. The Role Factory exports its render helpers (`clamp`, `json`, `stubText`,
  `uniqueId`). `@officehum/cli`'s `EvalOffice` can add a host's suites for a role (`roleSuites`).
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
