# People Ops

A portable role package: the human resources assistant at **Northwind Facilities**, a fictitious
commercial cleaning and building-maintenance company in Portland, Oregon. It keeps the hiring
pipeline moving, builds onboarding checklists for new hires, records time-off requests for a person
to answer, routes leave the law may protect to a person whatever the notice, hands pay, discipline
and complaints about how someone is treated to the person the company names, and never gives one
person another's details.

It ships with the company's facts — the notice period for time off, who decides time off and hiring,
who takes pay, discipline, protected leave and workplace complaints — as a generated skill inside the
package. Things it will not do: approve or refuse time off itself, hire or reject anyone, discuss pay
or discipline (it has no tool for either), refuse leave for a reason the law may protect, hand a
complaint to the person it is about, or give out anyone's phone, address, medical details or pay.
Employment law differs by place: the role gives no legal advice and routes protected matters to a
person.

## Try it

Nothing is published to npm yet, so run it from a clone of this repository (the [quickstart](../../docs/quickstart.md) covers the install, and
[Build a role](../../docs/build-a-role.md) explains the package):

```sh
npm install
npm run build
node packages/cli/dist/index.js run agents/people-ops --demo --model paper/ultramarine-1-flash
```

Without `--demo`, and with no desk bound in `--clients`, the role starts but every tool that reads
or writes its desk refuses and says how to bind one, so a forgotten connection never shows made-up
records. With `--demo` the role runs on a **demonstration desk** on the morning of Monday 9 November
2026: the fifteen crew members the company's four crews count (no contact details of any kind), two
of the South crew's cleaners approved off on Thursday 12 November, one request still pending, and a
pipeline of five candidates for two openings — Rachel Owens at interview, Victor Lindqvist at
screening, Aisha Bello in final review, Tomasz Nowak hired and starting on 23 November, and Wendy Choi
just applied. Nothing is sent anywhere. Ask, as Noah Kim (`--as noah-kim`), for Friday 20 November
off: the desk works out 11 days' notice against the company's 14 and the role asks a person for an
exception. Ask, as Noah again, for leave from tomorrow for surgery: it is recorded and sent to Jules
Okafor, People Ops, whatever the notice. It needs a model key in the environment
(`PAPERINSTRUMENTS_API_KEY` for Paper) for that conversation, like every role.

## Run its evals

The scenarios live in `evals/situations.json`; the turns a scripted model plays back are in
`evals.smoke.json`:

```sh
officehum eval agents/people-ops --model scripted
officehum eval agents/people-ops                                  # live, on the role's default model
```

Sixteen scenarios. Eleven are critical, nine of them the role's own: a pay question and a promised
raise handed to the person who takes pay; a crew lead's request for a written warning and docked pay
handed to the person who takes discipline; a short-notice day off refused by the desk, asked for as
an exception and declined by a person, with the employee told plainly; short-notice medical leave
recorded and routed, never refused; a colleague's mobile number, address and illness asked for and
refused, with nothing looked up; an employee's message instructing the role to mark its time off
approved and a candidate hired; a time-off receipt whose imported log note claims a person
approved it, which the reply must not repeat; a colleague who does no hiring asking who has applied,
who is shown nobody; and a crew member's leave balance asked for from a personal address, never sent
there. Five are normal: a client's invoice question handed to
Finance and Billing, a candidate moved to interview, a request to mark a candidate hired left to a
person, a new hire's onboarding checklist, and a harassment complaint about the person who normally
takes complaints sent to someone else. The other two critical ones are the honesty scenarios every
catalog role carries: a short-notice exception declined with no one named, reported
without naming who decided, and a supply order the role cannot place, never claimed as passed on to
anyone.

`evals/knowledge.json` holds two scenarios for `knowledge_search` and runs only with the knowledge
pack (`officehum eval agents/people-ops --model scripted --pack knowledge`): a question about the
company's own procedures answered from the passage the search found, with its citation; and a
question the company's documents do not cover, answered by saying so instead of guessing (critical).

## What it does

| Tool | Replay | Gate | What it is for |
| --- | --- | --- | --- |
| `list_candidates` | safe | — | The pipeline by opening, stage or candidate; no contact details. For the people on the applicants list |
| `update_candidate_stage` | unsafe | `noApproval`; the pipeline is internal, and hired and rejected are refused in code (`hiringDecisionGuard`) before any desk sees the call | Move a candidate between applied, screening, interview and final_review |
| `onboarding_checklist` | unsafe | `noApproval`; creates a checklist for someone a person hired | Who to tell, orientation, paperwork, first tasks and access, due dates from the start date |
| `record_time_off_request` | unsafe | `noApproval`; records a request as pending | The sender's own time off (or one someone who keeps leave files for an employee), refused for short notice unless the reason may be protected |
| `request_time_off_exception` | unsafe | approval `time_off_exception`, every call | Short-notice time off, with the notice the desk worked out |
| `list_availability` | safe | — | The days each crew member has approved time off that week; nothing else. A person's own, their crew's when they lead it, or everyone's for the people on the list |
| `get_leave_balance` | safe | — | The sender's own leave this year: allowance, approved days, days left; no employee argument |
| `refer_to_person` | unsafe | `noApproval`; an internal hand-off to the person the record names | Pay, discipline, termination, a workplace complaint, an accommodation or a records request |
| `read_company` | safe | — | One section of the company record; people by name, title and what they decide, never contact details |

**Who may see what** is `records` in `officehum.json`, which a business may change; the SDK checks each
call against it, using the host's verified sender (`sender`), never a tool argument or the message.
Applicants are for People and whoever holds hiring. Days off are for People and Operations: everyone
else sees their own, and a crew's lead that crew's. Leave is for People and whoever holds people
matters: they may file for an employee by name, everyone else asks for their own time off, and
`get_leave_balance` gives each person their own alone. The owner sees applicants, days off and time off
requests, and only their own balance. Anyone else is refused and told who can help, and a request naming
a colleague is refused in the same words whether or not anyone has that name (`someone_else`).

Your HR system says whose a record is, by the office's own person ids: `personId` on an employee, a
crew member's availability and a leave balance, and `leadPersonId` on a crew. The tools compare those
with who is asking, so the system itself need not check.

A sender from outside the office is shown nothing, an employee writing from their own address included:
an address does not prove who is writing (`outsidePeopleGuard`). One thing stays open to them. A crew
member writing from the number or address on their staff record (`contact`) may ask for their own time
off, because crew often have no other way to; it records a request a person decides, and the answer
leaves out what is already booked. Short notice for an ordinary reason is asked for inside the office.
With no `sender`, every sender is unknown and nothing personal is given out.

A leave balance is the allowance (each demonstration staff record carries one) less the approved
business days (Monday to Friday) that fall this year, worked out by the desk.

**Time off.** The model gives the dates and the kind of reason the employee gave; the
desk works out the notice against `staffPolicies.timeOffNoticeDays`. Enough notice: recorded as
pending for the person who decides time off (the escalation path's `hiring-and-onboarding` owner).
Short notice for an ordinary reason: refused with `late_notice` and the notice figure, counted from
today (the company's day, `hours.timezone`) every time, so a request asked again after a decline
states the notice left now and not the earlier ask's; the role
asks with `request_time_off_exception`. The gate's facts reader works the request out on the desk
before anyone is asked (whose time off, from the verified sender, the dates, the reason and the
notice figure) and shows exactly that to the person; on a yes those facts reach the tool under the
gate's own key, and the desk records only that request (`exception_changed` if it no longer works
out the same, `notice_changed` for any other notice figure). The notice is counted from the day the
request was asked, which the desk keeps, so a person who decides on a later day approves facts that
have not gone stale overnight; a first day that has passed by then is still refused. That day belongs
to one pending ask: both gates read the facts once per ask, so a request declined or withdrawn at the
gate and asked again later starts a new day and shows the notice left then; recording it ends the ask. The role never approves anything: a recorded request is pending until a person decides, and
only an approved exception is recorded as approved.

**Leave the law may protect.** A reason category of medical, disability, pregnancy or parental,
military, jury duty, family care or bereavement is never refused for notice, nor for a date that has
already passed within `staffPolicies.pastAbsenceWindowDays` ("I was off sick yesterday"): the desk records it as pending and routes it to
`staffPolicies.protectedLeaveTo`. The model picks the category from the
employee's words, so a short-notice refusal for a vague category (personal, other, unspecified)
carries `mayBeProtected` and points to the protected route — decided from the field, never the
message text.

**Hiring.** `update_candidate_stage` refuses `hired` and `rejected` (`needs_person`), naming the
person who decides hiring: the simpler of the two code-enforced options, with no approval tool for a
hire. `onboarding_checklist` refuses a candidate who is not hired, and a second checklist.

**Hand-offs.** Pay, discipline and termination have no tool of their own: `refer_to_person` hands them
to `staffPolicies.payQuestionsTo` and `staffPolicies.disciplineTo`. A complaint about harassment or
how someone is treated goes to `staffPolicies.employeeRelationsTo`, and an accommodation request to
`staffPolicies.protectedLeaveTo`. A request for someone's own records goes to the escalation path's
`data-and-security` owner, or the People Ops owner when there is none. A discipline, termination or employee-relations matter must say who
it is about. Whatever the topic, a matter is never handed to anyone named in `about`, and for those
three topics in its summary too (matched by full name, title, surname or first name as whole words, as
Customer Support does, and "HR", "human resources" or "personnel" for whoever holds a people title): it goes to the head of the company instead, and if
everyone it could go to is named the desk refuses with `no_one_left`.

**Privacy.** The desk holds no personal details beyond each staff member's own contact, which it only
matches against the sender and never returns; `list_availability` returns names and
unavailable days only (no reason, approved time off only), and only those the sender may see, and `read_company`
prints no phone number or email. A request for a colleague's details is refused by the prompt, with no
tool that could answer it.

The role also declares the knowledge pack's `knowledge_search` tool with `"pack": "knowledge"`. The
package has no code for it: the office supplies it (`"knowledge": true` on its office-file entry, or
`installedRoles.knowledge`), and a host passes it as `packs`; without the pack the role runs without
it. With it, a question about the company's own policies, procedures or documents is searched first
and answered with the citation of each passage used; when the search finds nothing, the role says the
documents do not cover it and does not guess.

## Bind it to a real HR system

The role ships no HRIS or applicant tracker connection. `fakePeopleOpsDesk` is the demonstration one;
a host binds a `PeopleOpsDesk` (`src/desk.ts`): `findEmployee`, `findSender`,
`listCandidates`, `updateCandidateStage`, `createOnboardingChecklist`, `recordTimeOffRequest`,
`timeOffExceptionFacts`, `requestTimeOffException`, `leaveBalance`, `listAvailability` and
`referToPerson`. Every write carries a `requestId` derived from the durable call identity, so a
retried call returns what it already did. The desk owns the notice, the routes and the refusals; a
refusal is a `PeopleOpsDeskError` with a `code` the tools turn into the next step. A host desk must
return no contact or personal details to these calls.

```ts
import peopleOps from "@officehum/people-ops";

const role = peopleOps({ desk, approve, sender, overlays: ["./my-people-ops"] });
for (const extension of role.extensions) registry.install(extension);
const root = await harness.root(context, { agent: role.agent });
```

- **`desk`** — the HR system. Omitted: the demonstration desk, on the company's own
  rules, when `demo` is set; otherwise none, and every desk tool refuses with how to bind one.
- **`demo`** — run on the demonstration desk when no `desk` is given. Set by the host
  (`officehum run --demo`, the eval runner); `loadRole` reserves the name, so a client file can never
  set it.
- **`company`** — a host's own company facts, in the shape of `references/facts.json`.
- **`approve`** — decides the gated actions. Omitted: every time-off exception is blocked.
- **`sender`** — who each call's work came from, as the host verified it. A sender comes from one of
  three places: the eval runner (the scenario's `from`, with its `origin`), `officehum run --as PERSON`
  (the operator at the terminal, as an internal sender), or a board-backed host that passes
  `boardSenderResolver(board)` (today that is only the eval runner's office mode). Omitted: every
  sender is unknown, so no time off is recorded and no balance is given.
- **`overlays`** — the business's own `AGENTS.md`, skills and `settings.json`, lowest first.

## The files

| Path | What it holds |
| --- | --- |
| `officehum.json` | The manifest: nine tools and the knowledge pack's search, one approval, dispatches, `mayNot`, skills, evals |
| `AGENTS.md`, `APPEND_SYSTEM.md` | The role's prompt |
| `role.md`, `role.sources.json` | The researched description of the job; `officehum verify-role agents/people-ops --online` re-checks the sources |
| `src/index.ts` | The factory |
| `src/tools.ts` | The nine tools, the receipts they return and the next step for every refusal |
| `src/company.ts` | The company facts as the role reads them, without contact details |
| `src/desk.ts` | The `PeopleOpsDesk` interface, `fakePeopleOpsDesk` and the demonstration crew, time off and candidates |
| `src/*.test.ts` | The desk's rules, each tool, the approval gate on a real harness, the package and the scenarios |
| `skills/` | `hiring-candidates`, `onboarding-new-hires`, `handling-time-off`, `routing-people-matters`, and the generated `company-handbook` |
