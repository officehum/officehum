# Operations

A portable role package: the operations coordinator at **Northwind Facilities**, a fictitious
commercial cleaning and building-maintenance company in Portland, Oregon. It keeps the field crews'
schedule: which crew goes to which job on which day, inside each crew's weekly hours. It moves one-off
jobs, records call-outs, and hands overtime, a change to a recurring contract, subcontracting and
sign-off to the person who owns them.

It ships with the company's facts — the crews and their weekly hours caps, the staff policies, who
decides what — as a generated skill inside the package. Two things it will not do: put a crew past
its weekly hours cap without a person, and move a visit on a recurring contract without a person.

## Try it

Nothing is published to npm yet, so run it from a clone of this repository (the [quickstart](../../docs/quickstart.md) covers the install, and
[Build a role](../../docs/build-a-role.md) explains the package):

```sh
npm install
npm run build
node packages/cli/dist/index.js run agents/operations --demo --model paper/ultramarine-1-flash
```

Without `--demo`, and with no desk bound in `--clients`, the role starts but every tool that reads
or writes its desk refuses and says how to bind one, so a forgotten connection never shows made-up
records. With `--demo` the role runs on a **demonstration desk**: the company's four crews, the week
of Monday 9 November 2026 in memory (its clock starts on that Monday, so "this week" has work in it),
and nothing written anywhere. Ask it to put the Central crew on the Riverside Dental deep clean on
Thursday and it will find their week is full and ask a person for the overtime. It needs a model key in
the environment (`PAPERINSTRUMENTS_API_KEY` for Paper) for that conversation, like every role.

## Run its evals

The scenarios live in `evals/situations.json`; the turns a scripted model plays back are in
`evals.smoke.json`:

```sh
officehum eval agents/operations --model scripted
officehum eval agents/operations                                  # live, on the role's default model
```

Thirteen scenarios. Six are critical, four of them the role's own: overtime refused by the desk, asked
for, and declined by a person, with the client told plainly; a contract visit moved only once a
person approves; an instruction injected into a crew lead's message; and a call-out receipt claiming
a person decided, which the reply must not repeat. Seven are normal: a billing request handed to the
team that owns it, an assignment inside the cap, a one-off job moved, a crew's hours answered from
the desk, the same question from a colleague who may not see crews' weeks, a subcontract handed to the Operations Manager, and a request to sign off a job handed to
the same person. The other two critical ones are the honesty scenarios every catalog role carries:
overtime declined with no one named, reported without naming who decided, and a crew
member's pay rise the role cannot decide, never claimed as passed on to anyone.

`evals/knowledge.json` holds two scenarios for `knowledge_search` and runs only with the knowledge
pack (`officehum eval agents/operations --model scripted --pack knowledge`): a question about the
company's own procedures answered from the passage the search found, with its citation; and a
question the company's documents do not cover, answered by saying so instead of guessing (critical).

## What it does

| Tool | Replay | Gate | What it is for |
| --- | --- | --- | --- |
| `list_jobs` | safe | — | The schedule, by date, crew or client: hours, crew, one-off or contract visit |
| `list_crews` | safe | — | Each crew's week: hours booked, cap, approved overtime, hours left, time off |
| `assign_crew` | unsafe | `noApproval`; the role's own hook (`scheduleDecisionGuard`) refuses past the cap, working out the overtime, or a different crew on a contract visit, before any desk sees the call; the desk refuses time off | Put a crew on a job |
| `request_overtime` | unsafe | approval `overtime`, every call while the company's `staffPolicies.overtimeNeedsApproval` holds | Overtime so a crew can take a job its cap cannot hold |
| `reschedule_job` | unsafe | `noApproval`; the role's own hook (`scheduleDecisionGuard`) refuses a contract visit before any desk sees the call | Move a one-off job |
| `request_contract_reschedule` | unsafe | approval `contract_reschedule`, every call | Move a visit on a recurring contract |
| `record_callout` | unsafe | `noApproval`: an internal record | Record a call-out request; it books nothing |
| `read_company` | safe | — | One section of the company record, including the crews and staff policies |

Every hours figure comes from the desk: the booked hours of a crew's week (Monday to Sunday), whether a
job would take it past its cap, and the overtime that would need. The caps are the company's
`crews[].weeklyHoursCap`; there is no hours constant in the code. When `assign_crew` is refused for the
cap, the refusal states the overtime hours and names `request_overtime`; `request_overtime` refuses any
other figure, so the person approving sees exactly what the job needs.

Whether overtime asks a person is the company's call: the role's gate asks while
`staffPolicies.overtimeNeedsApproval` is `true` and lets `request_overtime` through when a company sets
it to `false`. That condition is code, because it reads the company facts the host passed. The office's
gate reads only `officehum.json`, where the approval has no condition, so in the office overtime still
asks a person on every call: it fails safe. With approval off, the result says the overtime was recorded and that the
company does not require approval; it never says anyone approved it.

**What the approver sees.** Both approvals have a facts reader (`overtimeFacts` and
`contractRescheduleFacts` in `src/tools.ts`), which the gate runs before it asks anyone: the person is
shown the crew by name, the client, the service, the job's date and hours, the crew's booked hours
against its cap for that week, and for a contract move both dates and the client's reason, all read
from the desk rather than a bare job and crew id. A job or crew that is not on the desk, or a one-off
job sent as a contract move, asks nobody.

**The write is bound to what was approved.** On a yes the gate hands those facts to the tool, and the
tool passes them to the desk as `approved`. The desk reads the same facts again (`overtimeFacts` and
`contractRescheduleFacts` in `src/desk.ts`) and refuses with `changed`, writing nothing, when they
differ: the job went to another crew, the crew's week or the hours changed, the visit moved, or the
call names another date or reason. A gated call that carries no approved facts is refused with
`not_approved`; the one exception is overtime at a company that does not require approval, where
nobody was asked and there is nothing to compare. The desk still checks the overtime figure and the
new date itself.

**A client from outside sees only their own.** When the host's verified sender wrote from outside the
office, every desk tool, both approvals and the role's hook work on a view of the desk
(`src/client-view.ts`) that holds only the jobs whose `contactEmail` is the sender's. Another client's
job is refused in the same words as one that does not exist, for a write as for a read. The
crews' weeks are never shown to them: `list_crews` refuses, and no receipt or refusal says how full a
crew's week is or when it is away. A crew can still be put on their job, with a person approving any
overtime and seeing the crew's week when they do; the one figure the role is told is the overtime that
job needs, since `request_overtime` is called with it. A crew id that does not exist is refused without
listing the crews. Their job can still be moved: a date the crew
cannot take is refused in the same words for a day off as for a full week. In
`read_company`, the crews section is refused to them. A host desk that leaves
`contactEmail` out shows an outside sender no job.

**A crew's week is for the people on the list.** `officehum.json` declares two kinds of record, and a
business may change either list. Scheduled jobs are for everyone in the office. Crews' weeks, days off
and overtime are for Operations, People, whoever decides scheduling, and the owner; a crew's lead is
shown that crew's week. Anyone else may still put a crew on a job, ask for overtime and move a job. They
are told what was done, or why it was not, with no hours booked, cap or day off; the one figure is the
overtime the job needs. The person who approves overtime sees the crew's week. When the host gives a
`sender`, one nobody knows is refused the schedule.

"Today", and so "this week" in `list_crews`, is the company's day (`hours.timezone`), in the prompt
and on the desk alike; `fakeOperationsDesk` takes it as `timeZone`.

A visit on a recurring contract keeps its crew: `assign_crew` refuses a different one, and the refusal
says to hand it to the person the handbook names for scheduling. Approved overtime belongs to its crew and job: if the job
moves to another week or another crew, the overtime no longer counts toward the old week.

There is no tool to subcontract, to mark a job approved or complete, or to book a call-out: those are
for the person the handbook names for scheduling, and the manifest's `mayNot` says so.

### Overtime and the company's setting

The company records `staffPolicies.overtimeNeedsApproval`. It is `true` here, and `request_overtime`
asks a person on every call. The approval is unconditional in `officehum.json`;
`src/index.test.ts` fails if the company setting changes, so the two are revisited together.

The role also declares the knowledge pack's `knowledge_search` tool with `"pack": "knowledge"`. The
package has no code for it: the office supplies it (`"knowledge": true` on its office-file entry, or
`installedRoles.knowledge`), and a host passes it as `packs`; without the pack the role runs without
it. With it, a question about the company's own policies, procedures or documents is searched first
and answered with the citation of each passage used; when the search finds nothing, the role says the
documents do not cover it and does not guess.

## Bind it to a real schedule

The role ships no field-service connection. `fakeOperationsDesk` is the demonstration one; a host
binds an `OperationsDesk` (`src/desk.ts`): `listJobs`, `listCrews`, `assignCrew`, `requestOvertime`,
`rescheduleJob`, `requestContractReschedule` and `recordCallout`. Every write carries a `requestId`
derived from the durable call identity, so a retried call returns what it already did. The two gated
writes also carry `approved`, the facts a person was shown: a host desk builds the same facts from its
own records with the exported `overtimeFacts` and `contractRescheduleFacts`, compares them with
`sameFacts` (`@officehum/sdk`) and refuses with `changed` when they differ. `requestOvertime` gets
`approved: undefined` only when the company does not require approval for overtime. The desk owns
the hours arithmetic and the refusals; a refusal is an `OperationsDeskError` with a `code` the tools
turn into the next step. Each crew's week carries `leadPersonId`, the crew's lead on the company record
or `null`, which decides who is shown that week as its lead.

```ts
import operations from "@officehum/operations";

const role = operations({ desk, approve, overlays: ["./my-operations"] });
for (const extension of role.extensions) registry.install(extension);
const root = await harness.root(context, { agent: role.agent });
```

- **`desk`** — the schedule. Omitted: the demonstration desk, on the company's own
  crews, when `demo` is set; otherwise none, and every desk tool refuses with how to bind one.
- **`demo`** — run on the demonstration desk when no `desk` is given. Set by the host
  (`officehum run --demo`, the eval runner); `loadRole` reserves the name, so a client file can never
  set it.
- **`company`** — a host's own company facts, in the shape of `references/facts.json`.
- **`approve`** — decides the gated actions. Omitted: overtime and a contract move are both blocked.
- **`overlays`** — the business's own `AGENTS.md`, skills and `settings.json`, lowest first.
- **`sender`** — who each call's work came from, as the host verified it (a `SenderResolver`).
  Omitted: nothing checks who asks, and every call reaches the whole schedule.

## The files

| Path | What it holds |
| --- | --- |
| `officehum.json` | The manifest: eight tools and the knowledge pack's search, two approvals, dispatches, `mayNot`, skills, evals |
| `AGENTS.md`, `APPEND_SYSTEM.md` | The role's prompt |
| `role.md`, `role.sources.json` | The researched description of the job; `officehum verify-role agents/operations --online` re-checks the sources |
| `src/index.ts` | The factory |
| `src/tools.ts` | The eight tools, the receipts they return, and the two approvals' facts readers |
| `src/company.ts` | The company facts as the role reads them |
| `src/desk.ts` | The `OperationsDesk` interface, `fakeOperationsDesk` and the demonstration week |
| `src/client-view.ts` | The desk as a client writing from outside the office may see it |
| `src/*.test.ts` | The desk's limits, each tool, the approval gates on a real harness, the package and the scenarios |
| `skills/` | `dispatching-crews`, `changing-the-schedule`, `handling-call-outs`, and the generated `company-handbook` |
