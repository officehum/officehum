# @officehum/safety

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
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- 8a73768: Compliance and Safety takes a `sender`, and gives a sender from outside the office no worker's training
  record and no incident. A client can still report an incident and ask for a safety data sheet. Staff, a
  sender the host does not know, and a role given no `sender` are answered as before.
- f9e578d: Safety, Operations and Quality show their records only to the colleagues on a list, which
  `officehum.json` declares and a business may change. Scheduled jobs are for everyone in the office.
  Training records, incidents, crews' weeks, and inspections and fault reports each start with a list; the
  owner is always shown them. A worker is shown their own training, and a crew's lead that crew's training
  and week.
  
  Any colleague may still log an incident, ask for the regulator report it needs, report bad work, put a
  crew on a job or move one. Someone off the list is answered without the private part. When the host gives
  a `sender`, one nobody knows is refused; a role given no `sender` checks nobody.
  
  A host with its own desk: a worker's training now carries `personId` and `leadPersonId`, and a crew's week
  carries `leadPersonId`.

### Patch Changes

- 8a73768: `insideApprovalFacts(sender, refusal, reader)` wraps an approval's facts reader so an outside sender's
  gated call is refused before the record is read or a person is asked. Compliance and Safety's training
  exception uses it.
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
