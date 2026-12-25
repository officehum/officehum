# @officehum/people-ops

## 0.1.0

### Minor Changes

- b57e545: First public release: every Office Hum package starts at 0.1.0.
- 50b9e71: The Office Manager, People Ops, IT Help Desk, Operations, Safety and Quality roles declare the
  knowledge pack's `knowledge_search` tool (`"pack": "knowledge"`) and take `packs` on their factory
  options. Given the pack, a question about the company's own policies, procedures or documents is
  searched first and answered with each passage's citation; when the search finds nothing the role says
  the documents do not cover it and does not guess. Without the pack each role offers no such tool and
  runs as before. Each ships `evals/knowledge.json`, which runs only with `--pack knowledge`.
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
- f9e578d: Payroll, People Ops and the IT Help Desk show each colleague their own records, and everyone's only to
  the people on a list, which `officehum.json` declares and a business may change. Pay and benefits are a
  person's own, and no list opens them. A crew's lead sees that crew's timesheets and days off.
  
  A sender from outside the office is shown nothing, an employee writing from their own address included.
  A crew member can still ask for time off from the address on their staff record.
  
  The roles make these checks, not the connected system, so a desk you bind now says whose each record is
  and no longer decides who may ask. Payroll's and People Ops' desks look an employee up by name
  (`findEmployee`), People Ops' by address too (`findSender`), and the IT desk a person (`findPerson`).
  Records carry the office's own person ids, and a crew's `leadPersonId`.
  
  With no `sender` given to the role, nothing is shown to anyone, as before.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.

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
