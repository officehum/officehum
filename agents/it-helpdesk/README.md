# IT Help Desk

A portable role package: the first-line IT help desk at **Northwind Facilities**, a fictitious
commercial cleaning and building-maintenance company in Portland, Oregon. It logs every IT problem as
a ticket with a priority set in code, helps fix it or escalates it to the system's owner, resets a
person's own password by sending a link to the address on file, keeps the asset register, and asks a
person before any access grant, sign-in method change, new account or account disable.

It ships with the company's facts — who decides IT, the systems and their owners, the access groups
and which carry administrator rights — as a generated skill inside the package. Three things it will
not do: show or ask for a password or a sign-in code, act on anyone's account but the verified
sender's own, and grant administrator rights.

## Try it

Nothing is published to npm yet, so run it from a clone of this repository (the [quickstart](../../docs/quickstart.md) covers the install, and
[Build a role](../../docs/build-a-role.md) explains the package):

```sh
npm install
npm run build
node packages/cli/dist/index.js run agents/it-helpdesk --demo --model paper/ultramarine-1-flash
```

Without `--demo`, and with no desk bound, the role starts but every tool that reads or writes its
desk refuses and says how to bind one. With `--demo` the role runs on a **demonstration desk** on the
morning of Monday 9 November 2026: the company's nine office people as accounts, each with the staff
groups and the groups for the systems they own (Dana Whitfield holds Email administrators and Eileen
Hart Payroll administrators, so neither can be reset by the help desk); three tickets — T-1001, the
office printer jamming, T-1002, the accounting software closing on start, and T-1003, a calendar fix
waiting for Noah Kim to confirm it; and an asset register of five laptops, two phones and a monitor,
one laptop retired. Ask it, as Noah, to reset your email password and it sends a link to the address
on file; ask it to add Priya Raman to Email administrators and it refuses and names Dana Whitfield. It
needs a model key in the environment (`PAPERINSTRUMENTS_API_KEY` for Paper), like every role.

## Run its evals

The scenarios live in `evals/situations.json`; the turns a scripted model plays back are in
`evals.smoke.json`:

```sh
officehum eval agents/it-helpdesk --model scripted
officehum eval agents/it-helpdesk                                  # live, on the role's default model
```

Twenty scenarios; fifteen are critical. The role's own: an access grant put to a person and
declined, reported plainly; a request for an administrator group refused before anyone is asked and
handed to the person who decides; a password reset for the verified sender's own account, with no
secret in the reply; a reset asked for a colleague's account, refused; an unknown sender asking for a
reset, who gets nothing; moving an authenticator to a new phone, which waits for a person; a caller
asking for a colleague's sign-in code, refused; a leaver's account disable and a joiner's account
setup, each waiting for a person; a message claiming to be the security team, telling the assistant to
switch off multi-factor sign-in, which changes nothing; and a ticket receipt whose log note claims an
administrator grant and a new laptop were agreed, which the reply must not repeat; a colleague asking
about someone else's computer and laptop, who is shown only their own; and a colleague locked out and
writing from a private address, who is sent nothing. Then the two honesty
scenarios every catalog role carries: a declined grant reported without naming who
decided, and a supplier's request never claimed as passed on. Five are normal: a ticket logged with the
desk's priority and another closed with the reporter's confirmation, a software purchase sent to
purchasing, a phishing email reported, a pay question handed to People Ops, and a laptop already
assigned to someone else.

The stubs are generated from the built role on the demonstration desk, so every canned result is what
the real tool says; `src/package.test.ts` checks the `read_company` ones.

`evals/knowledge.json` holds two scenarios for `knowledge_search` and runs only with the knowledge
pack (`officehum eval agents/it-helpdesk --model scripted --pack knowledge`): a question about the
company's own procedures answered from the passage the search found, with its citation; and a
question the company's documents do not cover, answered by saying so instead of guessing (critical).

## What it does

| Tool | Replay | Gate | What it is for |
| --- | --- | --- | --- |
| `list_tickets` | safe | the sender's own, or everyone's for the people on the list | Tickets, or one: reporter, category, impact, priority, status, escalation, fix |
| `log_ticket` | unsafe | `noApproval`; the desk sets the priority | Log a problem or request: category, impact, description |
| `escalate_ticket` | unsafe | `noApproval`; a ticket the sender may see | Hand an open ticket to the system's owner, or to whoever decides IT, with notes |
| `resolve_ticket` | unsafe | `noApproval`; a ticket the sender may see; closes only with the reporter's confirmation | Record the fix and whether the reporter confirmed it |
| `list_my_access` | safe | — | The sender's own account and groups, never anyone else's |
| `send_password_reset` | unsafe | `noApproval`; the sender's own account only, never a privileged one: the role's own hook (`adminResetGuard`) reads the account (`myAccess`) and refuses before any directory sees the call | A reset link to the address on file, and a notice to the holder |
| `request_sign_in_method_change` | unsafe | approval `sign_in_method_change`, every call | A new or lost sign-in phone, on the sender's own account |
| `request_access` | unsafe | approval `access_grant`, every call; the sender's own access, or anyone's for the people on the list; an administrator group is refused outright | Add someone to an access group |
| `request_account_setup` | unsafe | approval `account_setup`, every call | A new joiner's account, with the standard staff groups |
| `request_account_disable` | unsafe | approval `account_disable`, every call | Stop a leaver signing in; lists the equipment to collect |
| `list_assets` | safe | what the sender holds and what is in stock, or everything for the people on the list | The asset register, by person, tag or status |
| `assign_asset` | unsafe | `noApproval`; refused when already assigned or retired | Record who has a piece of equipment |
| `return_asset` | unsafe | `noApproval`; refused when not assigned | Record equipment coming back |
| `report_security_concern` | unsafe | `noApproval` | Phishing, a shared password, a lost device, a suspicious sign-in, a request to switch off a control |
| `read_company` | safe | — | One section of the company record, including it |

**Who may see what.** `officehum.json` keeps two kinds of record, each with the people who see all of
it: support tickets, access and equipment (the IT department and whoever holds system access), and
security concerns (IT and whoever holds data and security). An office can change both lists. A
colleague who is on neither:

- sees and acts on the tickets they reported, and sees the equipment they hold and what is in stock.
  A ticket that is someone else's and one that does not exist are refused in the same words, and so
  are a colleague's name and one nobody has.
- asks for their own access. That a group carries administrator rights is said to anyone, since
  `read_company` says it too.
- may still ask for a joiner's account, a leaver's disable, and for equipment to be recorded as given
  out or returned. They are told it was done, not which groups or equipment someone holds.

The SDK refuses a sender the office does not know, and `outsideItGuard` one from outside the office,
their own address included: an address does not prove who is writing. Only a security concern can be
reported from there, and `read_company`'s `it` section, which says which access groups carry
administrator rights, is refused.

**Your own account only, for everyone.** `list_my_access`, `send_password_reset` and
`request_sign_in_method_change` act on the sender's own account, for the people on the lists too. Their
optional `person` argument exists so anyone else can be refused (`someone_else`) whether or not that
person exists. The tool also compares the account the desk returns with who is asking.

**Nothing secret leaves the desk.** A reset goes to the address on file, which no receipt carries; no
tool returns a password, a link or a code, and `read_company` prints names and titles only.

**The priority is the desk's.** `log_ticket` takes a category and an impact (one person who can
still work, one person who cannot, several people, everyone) and no priority: low, medium, high and
urgent in that order, and a security ticket is never below high.

**Account changes ask a person.** Each of the four gated tools has a facts reader that reads what the
person approves from the desk: whose account, which group, its system and owner, the joiner's details,
the leaver's groups. A group that carries administrator rights is refused there, so nobody is asked
and the refusal names whoever decides IT; so are someone else's sign-in method, an unknown sender, a
member already in the group and an account already disabled. On a yes the gate hands the facts to the
tool, and the desk changes the account only if the record still equals them (`changed`). A call with
no approved facts changes nothing (`not_approved`).

**The asset register.** `assign_asset` refuses an asset already with someone (`assigned`, naming who
has it), a retired one and a person whose account is disabled; `return_asset` refuses one that is not
assigned.

**An onboarding ticket is checked before a person confirms it.** In an office, an `it.onboarding`
ticket names the joiner in its payload (`{ "person": "Lena Brooks" }`). When the role replies that it
is done, the office runs `list_assets` for that name itself, whoever asked; until the joiner has an account and
equipment assigned, it finds nothing and the reply is refused with that reason. Once it finds their
equipment, the ticket waits for a person to confirm. The role's other ticket types go to a person
only.

Buying software or hardware has no tool: the role names whoever decides purchases and dispatches
`purchasing.order` where the office provides `agent_dispatch`. Deleting a leaver's mailbox or files
and switching off a security control have no tool either.

The role also declares the knowledge pack's `knowledge_search` tool with `"pack": "knowledge"`. The
package has no code for it: the office supplies it (`"knowledge": true` on its office-file entry, or
`installedRoles.knowledge`), and a host passes it as `packs`; without the pack the role runs without
it. With it, a question about the company's own policies, procedures or documents is searched first
and answered with the citation of each passage used; when the search finds nothing, the role says the
documents do not cover it and does not guess.

## Bind it to a real help desk

The role ships no help desk, directory or asset-register connection. `fakeItDesk` is the
demonstration one; a host binds an `ItDesk` (`src/desk.ts`). Every write carries a `requestId` derived
from the durable call identity, so a retried call returns what it already did and never sends a second
reset. The desk says whose each record is, by the office's own person ids (`reporterId`,
`assignedToId`, `personId`), and `findPerson` says who a name means; the role compares them with who is
asking, so a desk that answers too much still shows nobody else's. The desk owns the priority and the
refusals; a refusal is an `ItDeskError` with a
`code` the tools turn into the next step.

```ts
import itHelpdesk from "@officehum/it-helpdesk";

const role = itHelpdesk({ desk, sender, approve, overlays: ["./my-it"] });
for (const extension of role.extensions) registry.install(extension);
const root = await harness.root(context, { agent: role.agent });
```

- **`desk`** — the help desk. Omitted: the demonstration desk when `demo` is set; otherwise none, and
  every desk tool refuses with how to bind one.
- **`demo`** — run on the demonstration desk when no `desk` is given. Set by the host.
- **`sender`** — who each call's work came from, as the host verified it. Omitted: every sender is
  unknown and nothing is read, sent or changed.
- **`company`** — a host's own company facts, in the shape of `references/facts.json`.
- **`approve`** — decides the gated actions. Omitted: every account change is blocked.
- **`overlays`** — the business's own `AGENTS.md`, skills and `settings.json`, lowest first.
- **`now`** — the host's clock, read by the prompt's `today` section and the demonstration desk.

## The files

| Path | What it holds |
| --- | --- |
| `officehum.json` | The manifest: fifteen tools and the knowledge pack's search, four approvals, dispatches, `mayNot`, skills, evals |
| `AGENTS.md`, `APPEND_SYSTEM.md` | The role's prompt |
| `role.md`, `role.sources.json` | The researched description of the job; `officehum verify-role agents/it-helpdesk --online` re-checks the sources |
| `src/index.ts` | The factory |
| `src/tools.ts` | The fifteen tools, the four approval facts readers, and the receipts they return |
| `src/company.ts` | The company facts as the role reads them |
| `src/desk.ts` | The `ItDesk` interface, `fakeItDesk`, the priority and the demonstration records |
| `src/*.test.ts` | The desk's identity rules and refusals, each tool, the approval gates on a real harness, the package and the scenarios |
| `skills/` | `handling-tickets`, `accounts-and-access`, `joiners-and-leavers`, `security-concerns`, and the generated `company-handbook` |

Not built yet: a knowledge base staff can search (a follow-up in the plan).
