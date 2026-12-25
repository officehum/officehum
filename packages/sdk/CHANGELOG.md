# @officehum/sdk

## 0.1.0

### Minor Changes

- f9e578d: A business can change who may see each kind of record a role holds: an overlay's `settings.json` takes
  `audiences`, a list per record that replaces the role's own. An `own` record's list cannot be changed.
  `ResolvedRole.records` holds the lists in effect, which `defineRole` reads at each call, so a reload
  applies them. `guardChanges` and `loweredGuards` report a list that lets in more people than the role
  ships as a lowered guardrail, of the new kind `audience`, and take an optional `personName` so their
  sentences can name people.
- f9e578d: A role can keep some sections of the company record to the people on a list: `read_company` in
  `officehum.json` takes `sections`, which names the role's record each one shows, e.g.
  `"sections": { "budget": "results" }`. The other sections stay what `shows` says.
- e3a133b: Completion evidence can name when the board opened the ticket: `{ticket.createdAt}`, an ISO-8601
  time, beside `{ticket.id}` and `{ticket.data.<path>}`. A check can then ask for work done after the
  ticket, where an older record of the same kind would already match. The manifest validator admits it
  and still refuses any other placeholder with its path; `resolveEvidenceArgs` fills it from the
  ticket's `createdAt`. In a scripted eval, `scriptedProvider`'s new `ticketCreatedAt` option fills
  `{ticket.createdAt}` in a script's tool calls as `ticketId` fills `{ticket.id}`, and `officehum eval`
  passes the trial's ticket's creation time through.
- b57e545: First public release: every Office Hum package starts at 0.1.0.
- 8a73768: `insideApprovalFacts(sender, refusal, reader)` wraps an approval's facts reader so an outside sender's
  gated call is refused before the record is read or a person is asked. Compliance and Safety's training
  exception uses it.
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
- 8a73768: Two helpers for work the host verified as coming from outside the office. `outsideSenderGuard(sender,
  refusal)` is a hook that refuses the calls a role names, and `outsideContact(sender, call)` gives an
  outside sender's contact, so a role can show a client their own records and nobody else's.
- f9e578d: A tool declared with `own` can compare a record with who is asking: `mayShow(scope, record, whose)` for
  someone on that record's list, the person it is about or their crew's lead, and `isTheirs(scope, whose)`
  for a record no list opens. The scope says which of the tool's lists the person is on (`open`), and an
  approval's facts reader is handed it too (`call.scope`), with `AskerMayKnowError` for a refusal its asker
  may read.
- 50a703a: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.7.0. Peer ranges move from `1.6.x` to `1.7.x`, so
  a harness that installs these packages needs the 1.7 line; generated roles get the same range.
  Package READMEs name 1.7.0. No change to what the packages do.
- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- f9e578d: A role can say who may see each kind of record it holds. `officehum.json` gains `records`, and each
  tool gains `shows`, `own` and `anyoneMayAsk`; `defineRole` takes the host's `sender` and the role's
  `company` and enforces them, refusing a colleague who is not on the list or giving them the tool's
  short answer. All of it is optional: a role that declares no `records` behaves as before.
  
  `VerifiedSender` gains an optional `person`: who in the office the sender is, for a host that keeps
  people records. `loadRole` refuses a role that declares `records` but does not check who is asking.
- f9e578d: `recordsGiven` tells a host which kinds of record a tool call's result gave the agent, so the host can
  keep what the agent writes next from people who may not see them. A refusal, a short answer and an
  everyday record give none.
- c26a97d: New package `@officehum/runner`: runs one role package on a Pi Durable harness. It holds the harness
  adapter, `loadRole`, `openRoleRun`, the local calendar, the eval judge and cost helpers, key-error
  redaction and the scripted model (`@officehum/runner/testing`). The SDK now exports `COMPANY_FACTS`,
  the path of the company record in a role package.
- f9e578d: `readCompanyTool` takes `brief`, what a colleague reads in place of a private section whose list they are
  not on, for a role whose `read_company` states `anyoneMayAsk`. A short answer (`briefly`) keeps a true or
  false `found` from the tool's `details`, which the model never reads, so a host can still tell whether the
  work is there.
- 295770d: A tool pack may bring hooks its tools rely on: `ToolPack` gains an optional `hooks`, and
  `defineRole` registers a given pack's hooks, after the role's own, when the role offers at least one
  of that pack's tools. Existing packs and roles are unchanged.
  
  The web research pack uses it: `defineRole({ packs: [web] })` is the whole step, and passing
  `hooks: web.hooks` as well still works. `webPack` takes `personMessage(entry, call)`, which says
  which user-role transcript entries a person wrote; only URLs in those count for `web_fetch`. The
  default accepts `pi.user` entries only, so a hand-off, a ticket's answer or a summary a host tagged
  with its own kind never counts.
  
  `officehum eval --pack web` gives a role the web pack's tools, stubbed like every pack's, over a
  fake search engine and a transport that answers nothing.

### Patch Changes

- 2a9447b: Dependency updates: `typebox` 1.4.7; in `@officehum/tools-documents`, `@napi-rs/canvas` 1.2.1 and
  `postal-mime` 4.2.1. No change to what the packages do.
- 5aeb389: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.6.1; hook results use Pi Durable's tagged forms
  (`beforeCompact` in the SDK's id-preserving compaction, `onYield` in the Purchasing and Inventory
  reply checks). Package READMEs name 1.6.1. No change to what the packages do.
- 8a73768: A role running on an Ultramarine model now gets a short `writing` prompt section: answer first, keep
  to what was asked without dropping required facts, plain sentences, and stop once the work is done.
  Other models see no change, and a role's own instructions win over it.
  
  The default prompt budget rises by 500 tokens to make room for it: 4,500, or 3,500 for a role the
  generator builds to answer customers in real time.
