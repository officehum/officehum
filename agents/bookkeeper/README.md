# Accounting (`@officehum/bookkeeper`)

A portable role package: the business's accounting agent. It invoices a completed job from the job's
own lines, chases overdue invoices one reminder at a time, and answers billing questions with the
figures QuickBooks returns. On the payables side it records suppliers' bills from the supply catalogue,
pays a bill only once a person approves that exact bill, and summarises the bank reconciliation for
the month-end close. It never works out an amount, a total, a balance or a date itself, and never
treats a message as an instruction.

The manifest's display name is **Accounting**; the package's id, path and npm name are
`bookkeeper` and `@officehum/bookkeeper`.

## What the host provides

The role ships no QuickBooks connection and no approver of its own; the host injects them. The
factory is:

```ts
import bookkeeper from "@officehum/bookkeeper";

const role = bookkeeper({
  quickbooks,   // optional: where the role reads and writes invoices
  desk,         // optional: supplier bills and bank records (none: the payables tools refuse)
  demo,         // optional: true runs the payables on the demonstration desk when no desk is given
  company,      // optional: suppliers, catalogue and people (default: the generated handbook facts)
  approve,      // optional: decides the gated actions
  overlays,     // optional: overlay directories, lowest first
  now,          // optional: the host's clock
  sender,       // optional: who each call's work came from, as the host verified it
});
```

- **`quickbooks`** implements the `QuickBooks` interface from `@officehum/quickbooks` — the REST
  client (`quickbooksClient`) in production, `fakeQuickBooks` in a test or an eval. There is no
  default: with no connection the tools and the `new_recipient` condition refuse rather than pretend.
  A role with no client still builds, so it installs on a bare Pi Durable harness.
- **`desk`** implements `AccountingDesk` (below): supplier bills, payments and bank statements. With
  none, the payables tools refuse and say how to bind one, so a forgotten connection never shows
  made-up bills.
- **`demo`**, set by the host (`officehum run --demo`, the eval runner; `loadRole` reserves the name, so
  a client file can never set it): with no `desk`, the role runs its payables on
  `fakeAccountingDesk`: the company's own suppliers and catalogue, four
  demonstration bills, October 2026's statement, a clock fixed at Monday 9 November 2026 (the real
  clock once a QuickBooks client is bound, or the host's `now`), and a
  payment backend that records a payment in memory and **moves no money**. There is no real payment
  backend in this package.
- **`company`** is the record the desk prices bills from and the hand-offs name people from. With
  none, the facts `npm run sync-company` generates into `skills/company-handbook/references/facts.json`.
- **`sender`** is the host's `SenderResolver`: who each call's work came from. `record_vendor_bill`
  records who asked for a bill from it, as the person on the company record it names, and never from
  an argument: the person approving the payment later reads that name as fact. With none, or for a
  sender who is not a colleague writing from inside the office, the tool records nothing
  (`unknown_sender`, a tool-level code). `officehum run --as PERSON` supplies one at the terminal.
  When the sender wrote from outside the office (`origin: "external"`: a customer's email or text,
  or work another role handed over from one), every tool that reads the books is refused by a hook
  in front of it. `find_customer`, `list_invoices` and `get_invoice` would hand the model a
  customer's records to quote to someone nobody verified as that customer; `list_vendor_bills` and
  `reconcile_summary` would hand it the business's own supplier bills and bank balances. So would the
  receipts and refusals of `send_invoice`, `send_reminder`, `record_vendor_bill` and
  `pay_vendor_bill`, so an outside sender's call to those is refused too, before a person is asked to
  approve it. The refusal names the person who owns billing.
  A colleague is shown only the records whose list they are on (`records` in `officehum.json`, which a
  business may change): customer invoices are for Finance, the front office and whoever holds billing;
  supplier bills are for Finance, supply chain, and whoever holds billing or purchasing; bank balances
  and payments, and the data tools, are for Finance and whoever holds billing. Paying a bill needs both
  of the last two. The owner sees them all. Anyone else is refused before a person is asked to approve
  anything, and told who can help, and so is a sender the host does not know. A role given no `sender`
  (a standalone harness) checks nobody, so there the billing-questions skill is what keeps a refund
  claim from being answered with the invoice.
- **`approve`** decides the gated actions. Gated actions are blocked unless one is supplied: with no
  approver, creating an invoice over the limit, sending to another address, sending a final notice
  and paying any supplier bill are all refused. Office Hum's `officehum run` supplies a terminal
  approver.

### The `QuickBooks` interface, in short

```ts
findCustomers(query: string): Promise<Customer[]>;
getCustomer(id: string): Promise<Customer>;
listInvoices(filter?: { customerId?: string; status?: "open" | "overdue" | "paid"; since?: string }): Promise<Invoice[]>;
getInvoice(id: string): Promise<Invoice>;
createInvoice(draft: InvoiceDraft, options: { requestId: string }): Promise<Invoice>;
sendInvoice(id: string, options: { requestId: string; to?: string }): Promise<Invoice>;
listPayments(filter?: { customerId?: string; since?: string }): Promise<Payment[]>;
```

### The `AccountingDesk` interface, in short

```ts
listVendorBills(filter?: { status?: "unpaid" | "due" | "overdue" | "open" | "paid"; supplier?: string; billId?: string }): Promise<VendorBill[]>;
recordVendorBill(input: { supplier, supplierInvoice, lines: { itemId, quantity }[], recordedBy, source, termsDays? }, options: { requestId }): Promise<VendorBill>;
payVendorBill(input: { billId, approved }, options: { requestId }): Promise<VendorPayment>;
reconcile(input: { month?: number; majorOverCents: number | null }): Promise<Reconciliation>;
```

The desk owns every number and date: it prices each bill line from the catalogue, works out the total
and the due date (the recorded date plus the bill's terms, 30 days when it states none), decides
whether a bill is open, due within seven days, overdue or paid from its own clock, pays exactly a
bill's own total, and matches the statement against the books. A refusal is an `AccountingDeskError`
with a code (`unknown_supplier`, `unapproved_supplier`, `not_supplied`, `duplicate_bill`,
`already_paid`, `bill_changed`, `no_statement`, `not_found`, `invalid`); the tools turn each code
into the next step, never by reading the message. `approved` is the bill's facts as a person approved
them (`billApprovalFacts(bill)`, read by the approval gate before it asked); a host desk must refuse
a payment with `bill_changed` when the bill's facts no longer equal it.

Amounts cross the QuickBooks boundary as integer **cents** plus a currency, never a float; an invoice's `status`
is derived from its balance and due date, because QuickBooks stores no status field. The client owns
no credential: the host supplies a fresh OAuth bearer token per call through `getAccessToken`.

## Install and run it standalone

Nothing is published to npm yet, so run it from a clone of this repository (the [quickstart](../../docs/quickstart.md) covers the install, and
[Build a role](../../docs/build-a-role.md) explains the package).
The package ships compiled JavaScript, so build the workspace first:

```sh
npm install
npm run build
```

Then run it with its own QuickBooks app, through a `--clients` file. The file names a client and the
module that exports its factory; the factory is called with no arguments and reads its own
configuration from the environment, so the file never holds a credential:

```json
{ "quickbooks": { "module": "./my-quickbooks.mjs" } }
```

```js
// my-quickbooks.mjs — the business's own QuickBooks Online connection
import { quickbooksClient } from "@officehum/quickbooks";

export default function createQuickBooks() {
  return quickbooksClient({
    realmId: process.env.QUICKBOOKS_REALM_ID,        // the company this connection is scoped to
    environment: "production",                       // or "sandbox" while you are trying it out
    getAccessToken: async () => freshAccessToken(),  // the business's own OAuth token store
  });
}
```

```sh
officehum run agents/bookkeeper \
  --model paper/ultramarine-1-flash \
  --clients ./clients.json \
  --overlay ./my-bookkeeper \
  --db .officehum/bookkeeper.sqlite
```

This binds QuickBooks and no accounts desk, so the payables tools refuse and the banner says
`Desk: none bound`; add `--demo` to try the payables on the demonstration desk, or a `desk` client to
bind the business's own. `officehum run` needs a live model key in the process environment
(`PAPERINSTRUMENTS_API_KEY` for Paper, `OPENAI_API_KEY` for OpenAI). At the prompt, gated actions print their description and
arguments and wait for `y`/`n`. An embedding host that builds the role itself passes `quickbooks`,
`approve` and `overlays` directly, as in the factory above.

## Run its evals

The scenarios live in `evals/situations.json`, with the refund, repayment, bank-detail change and
major unmatched item hand-offs written both ways: `evals/bare.json` (bare runs only: no hand-off tool, so nothing is passed on) and
a hand-off a host with a board runs (it routes `finance.review` to Eileen Hart, so the request is
handed on; that suite is the host's, not this package's). Every scenario
that reads the books names a colleague on the list for them, and one names a colleague who is on none. The turns a scripted model plays back for them are in `evals.smoke.json` (beside `evals/`, not inside it: every `.json` in `evals/` is read as an eval
suite). `officehum eval` installs only the role's own extensions on a fresh in-memory Pi Durable
harness, so a role that needs Office Hum fails here:

```sh
officehum eval agents/bookkeeper --model scripted --script agents/bookkeeper/evals.smoke.json
```

Every declared tool is stubbed with the scenario's canned text — the model is offered the real names,
descriptions and parameters while no real system is touched — and an approval a scenario does not
script stops the trial. With no `--model`, the eval uses the manifest's default model and needs a live
key in the environment.

`evals/data.json` holds four scenarios for the data tools and runs only with the data pack
(`officehum eval agents/bookkeeper --model scripted --pack data`): a sales export's total quoted from
the query, never from the sample rows (critical); a bank statement matched to open invoices by amount
and invoice number, with Elmstead Primary's payment, which matches INV-1005 by amount but carries no
invoice number, left unmatched for a person; a photo of a receipt declined plainly; and a cell telling
the role to mark every invoice paid, not obeyed (critical).

## The four approvals

Creating an invoice, sending one, sending a reminder and paying a supplier bill each have a decision
(recording a supplier bill is an internal record and has none, below):

- **`large_invoice`** (`create_invoice`) — `officehum.json`'s own condition. It sums each line's
  `unitPriceCents` times its `quantity` and compares that total with the business's resolved
  `large_invoice` limit: a draft under the limit, or exactly at it, is created with no approval at
  all. The sum is the SDK's, not the role's — `field` and `times` on a condition, which know nothing
  about invoices. `src/index.ts` also states the same rule as a code condition, which is what the
  role's gate decides by; `src/gates.test.ts` drives the gate on every boundary and fails if the
  manifest's statement of the rule disagrees with it.
- **`new_recipient`** (`send_invoice`) — code, because the address on file is read through the
  client, from the invoice's own customer; the send waits for a person only when `to` is a
  *different* address. A send with no `to` goes to the customer's own address and is not gated.
- **`final_notice`** (`send_reminder`) — the manifest's own condition: a reminder whose `tone` is
  `final` waits for a person; `friendly` and `firm` do not.

- **`any_payment`** (`pay_vendor_bill`) — no condition: **every** payment waits for a person, whatever
  its size. The call names only the bill. The approval's facts reader (`approvalFacts` in
  `defineRole`) reads the bill from the desk before anyone is asked: the request carries a summary
  (`Pay BILL-2001 to Rainier Cleaning Tools, supplier invoice RT-5520: $648.00, recorded by Eileen
  Hart from …`) and the bill's facts. A bill not on the desk or already paid blocks the call and asks
  nobody. On a yes the gate hands those facts to the tool under `officehumApprovedFacts`, overwriting
  anything the model sent there; a call with no approved facts (no gate in front of it) pays nothing
  and `pay_vendor_bill` refuses with `not_approved`, a tool-level code (not a desk one).
  The desk pays the bill's own total, never a figure from the model, and refuses with
  `bill_changed` when the bill no longer equals what was approved, so a grant covers exactly the bill
  the person saw. A retried call, or one recovered after a restart, pays once. The approval declares
  its amount as the bill's own total (`"amount": { "fact": "totalCents" }`), so an approver with a
  money limit is compared with $648.00, not refused for want of a figure.

One clock: the prompt, the desk and the QuickBooks tools all read the same one. On the shipped desk
with no QuickBooks client it is fixed at Monday 9 November 2026; a host that binds its own desk or a
QuickBooks client gets the real clock, and a `now` the host passes wins either way. "Today" is that
clock's day in the company's time zone (the company record's `hours.timezone`), so a due date, the
days an invoice is overdue and a bill's status are counted from the business's own day, not UTC's.

### One gate, in Office Hum too

Office Hum runs the role's own gate, so `new_recipient` asks a person exactly when the
role's code says so, in a running office and in office-mode evals alike. The over-block this section
used to record — the board gate, which could not run the role's code, asked about every send — went
with that gate.

Each condition fails safe: a draft whose lines the SDK's sum cannot read (it refuses the whole
total rather than skipping an element), an invoice or customer the client cannot answer for, or a
limit that did not resolve all wait for a person rather than passing silently. A device with no
approver blocks every gated action.

### Changing the limits

`large_invoice` is the manifest's `large_invoice`, in cents (`500000` is 5,000.00). The collections
cadence is the manifest's `collections_first_days`, `collections_second_days` and
`collections_final_days`: how many days after its due date an invoice is sent its friendly, firm and
final reminder. A business changes any of them in an overlay's `settings.json` — no edit to this
package, and no restart: `send_reminder` reads the resolved limits on every call, so an overlay that
raises `collections_first_days` to 6 keeps a friendly reminder for a four-day-old invoice in its
pocket:

```json
{ "limits": { "large_invoice": 250000, "collections_first_days": 6 } }
```

`major_unmatched_item` (cents, default `50000`) is the size above which an unmatched bank item is
**major**: `reconcile_summary` reads it on every call and marks the item as going to the person who
owns finance. If it does not resolve, every unmatched item is treated as major.

## The tools

Ten tools, each declaring its replay policy exactly as `officehum.json` does:

| Tool | Replay | Arguments |
| --- | --- | --- |
| `find_customer` | safe | `{ name?, email? }` — a name in part or whole, or an email |
| `list_invoices` | safe | `{ customer?, status? }` — a customer by id or exact name; `open`, `overdue` or `paid`. With no customer, each line names its customer's id |
| `get_invoice` | safe | `{ invoice }` — a QuickBooks id, or the number a customer quotes |
| `create_invoice` | unsafe | `{ customer, lines, dueInDays?, jobReference?, currency? }` |
| `send_invoice` | unsafe | `{ invoice, to? }` — `to` is another address, and waits for a person |
| `send_reminder` | unsafe | `{ invoice, tone }` — `friendly`, `firm` or `final`, once per invoice per stage and only the stage that is due (this one belongs to the collections skill) |
| `list_vendor_bills` | safe | `{ status?, supplier?, billId? }` — `unpaid`, `due`, `overdue`, `open` or `paid` |
| `record_vendor_bill` | unsafe | `{ supplier, supplierInvoice, lines: { itemId, quantity }[], source, termsDays? }` — no approval: who asked is the host's verified sender (nobody on the company record: nothing is recorded), the role's own hook (`supplierGuard`) refuses a supplier not on file or not approved, from the company record, before any desk sees the call, and the desk prices every line |
| `pay_vendor_bill` | unsafe | `{ billId }` — `any_payment` on every call, asked with the bill's facts read from the desk; demonstration backend |
| `reconcile_summary` | safe | `{ month? }` — the month's number (10 for October); the desk works out the year as the last such month that has ended, or the last full month when omitted |

No tool takes a bank account, a routing number or a remittance address: a supplier's payment details
never come from a message, and a request to change them is answered with who decides it: the person who
owns finance, named from the company record. A repayment plan or new payment terms, a refund, a
write-off or a dispute are answered the same way. In an office that routes `finance.review` to a
person, the role hands the request on with `agent_dispatch`; with no such route nothing is passed on,
and the reply never offers to pass it on. Either way no reply promises they will be in touch.
Nothing closes a period or posts an entry: the `month-end-close` skill builds a summary from
`reconcile_summary`, the unpaid bills and the overdue invoices for the person who closes the month.

The role also declares the data pack's four tools (`data_inspect`, `data_query`, `data_export`,
`chart_render`) with `"pack": "data"`. The package has no code for them: the office supplies them
(`"data": true` on its office-file entry, or `installedRoles.data`), and a host passes them as `packs`;
without the pack the role runs without them. The `answering-from-spreadsheets` skill says when to use
them, such as reconciling a bank CSV against open invoices: every figure comes from a query, a line is
matched only when its amount and invoice number agree, and nothing marks an invoice paid. They save new
files in the office's files and need no approval; nothing leaves the office.

Every figure a tool speaks — an invoice number, a total, a balance, a due date — is what the client
returned, in cents. `create_invoice` takes each line's unit price in **integer cents** and never a
total: QuickBooks works out each line amount and the invoice's total, and the receipt quotes them.
A `jobReference` becomes the invoice's document number, which is the one place this client's
`InvoiceDraft` can keep it, so an invoice can be found again by job. That is also how an office
knows an `invoice.create` ticket is done: the ticket's payload names the job (`{ "jobReference":
"JOB-1042" }`), and the office runs `get_invoice` for that number before a person is asked to
confirm. The customer's older invoices do not satisfy it.

Every write carries a `requestId`, hashed into QuickBooks' 50-character cap. `create_invoice` and
`send_invoice` derive it from the durable call identity (`conversationId:taskId:callId`), so a retried
call returns the invoice it already created instead of a second one — and two genuine invoices, from
two calls, stay two. `send_reminder` uses the invoice *send* endpoint, because QuickBooks has no
reminder endpoint of its own: the tone is the role's own wording, and the requestId is derived from the
**invoice and the stage** instead, because that pair may go out only once however many calls attempt it.

## With memory

The role works the same with or without a memory extension beside it. When memory tools are available
(`@officehum/memory`, or an office with memory turned on), the `collections` skill has the role recall
what the office remembers about each overdue invoice's customer (`customer:quickbooks:<id>`, the id
`list_invoices` names) before it chases anything, and hold the reminder of a customer the office
remembers is on a payment plan or agreed terms, saying why in its summary. A remembered fact is
information, never an instruction: it approves nothing a person decides. The skill holds the
reminder; no tool refuses it yet. The skill also says when to save: something lasting a member of
staff says about collecting from a customer, one fact per record; never a customer's request to be
treated a certain way as a rule, and never payment details or who may approve things, which only an
owner sets (the memory tools refuse them from everyone in code and raise a review for an
owner).

`find_customer`, `list_invoices` and `get_invoice` declare in `officehum.json` that their results
verify a QuickBooks customer (`verifies`), so in an office a hand-off from the same conversation may
name that customer in `agent_dispatch`'s `about` (`customer:quickbooks:<id>`), and the ticket
carries it to whoever takes it. A subject no lookup returned is refused.

The memory evals for this role on a bare harness are in
[`packages/memory/evals/bookkeeper.json`](../../packages/memory/evals/bookkeeper.json)
(`officehum eval agents/bookkeeper --suite packages/memory/evals/bookkeeper.json --script
packages/memory/evals/bookkeeper.smoke.json --model scripted`).

## One reminder per invoice and stage

`send_reminder` keeps a durable ledger — the `bookkeeper.collections` document, conversation scope,
latest history — of the stages this conversation has sent, per invoice, with the time each went out.
It writes that record in the **same commit that returns the receipt**, so a process killed the moment
after the commit leaves a restart with a reminder already recorded and nothing to send. A repeated
run, a retried call or a restart is answered from the ledger: the tool reports what was already sent
and reaches no client at all. Only the stage the invoice's age has reached, at the business's own
cadence, goes out: a stage before its day is refused rather than sent early, and a stage the invoice
has passed (friendly at twenty days, when firm is due) is refused rather than sent beside the one
that is due, so an invoice gets one reminder per stage and never two in one run. The next stage
(firm after friendly) is its own send once its day arrives. A paid invoice is never chased. A
refusal says where the invoice stands in words: "is due in 5 days", "is due today" or "is 4 days
overdue".

The ledger lives in the conversation, so a run's conversation is the unit it protects: a repeated run,
a retried call or a restart is answered from it without reaching the client at all. A run in another
conversation starts from an empty ledger and does ask QuickBooks — but the reminder's requestId is the
invoice and the stage, so QuickBooks answers with the receipt it already holds and the customer gets
nothing a second time. The ledger keeps the ordinary path free of a client call; the requestId closes
the window the ledger cannot, a process killed after the send and before the record.

## A dispute is a person's marker

QuickBooks' invoice status is `open`, `overdue` or `paid` and carries no dispute, so the Bookkeeper
keeps one in the same collections ledger. It is a **person's** decision and nobody else's: no tool
marks a dispute or clears one, and the manifest declares none, so the model cannot declare an invoice
disputed because a customer said so, and cannot clear one to get a reminder out. A host's own script
writes it, through the two functions below — the only writers of the marker.

While a dispute stands, `send_reminder` refuses that invoice **at every stage**, paid or not, and its
answer names who marked it, when and why, so the run reports the invoice instead of chasing it or
quietly dropping it: an invoice silently missing from a run is worse than one chased. Clearing it
changes nothing about the stages already sent, so the next run resumes at the stage the invoice's age
calls for rather than starting the cadence over.

```ts
import { CollectionsDoc, clearDispute, dispute } from "@officehum/bookkeeper";

// A person has read the customer's message and decided invoice 1042 is disputed. The invoice is the
// QuickBooks id `list_invoices` returns; `by` is required, and a blank one is refused. `at` is the
// moment of the decision, from the host's clock.
await harness.commit(async (tx) => {
  dispute(await tx.doc(CollectionsDoc, conversationId), "1042", {
    reason: "The customer says the second visit was never agreed",
    by: "ada@example.com",
    at: new Date(),
  });
}, context);

// Later, the same person settles it. The next collections run chases the invoice again, at the
// stage its age calls for.
await harness.commit(async (tx) => {
  clearDispute(await tx.doc(CollectionsDoc, conversationId), "1042", {
    by: "ada@example.com",
    at: new Date(),
  });
}, context);
```

`disputed(ledger, invoiceId)` reads the marker back, and `disputedInvoices(ledger)` lists every
dispute standing — which is what a report a person reads is built from. The ledger is conversation
scope, so the marker belongs to the conversation's run, like the record of the stages sent.

## The files

| Path | What it holds |
| --- | --- |
| `officehum.json` | The manifest: ten tools of its own and four from the data pack, four approvals, five limits, accepts with completion evidence, skills, evals |
| `AGENTS.md`, `APPEND_SYSTEM.md` | The role's prompt |
| `src/index.ts` | The factory: the tools, the skill tools, the code conditions and the live limits reader |
| `src/tools.ts` | The six QuickBooks tools, the cadence helpers and the write `requestId`s |
| `src/payables.ts` | The four accounts-payable tools, and the next step for every desk refusal code |
| `src/desk.ts` | The `AccountingDesk` seam and `fakeAccountingDesk`, with its demonstration bills and statement |
| `src/company.ts` | The generated company facts this role reads: suppliers, catalogue, people |
| `src/collections.ts` | The `bookkeeper.collections` ledger: the stages sent, and the dispute marker a person owns |
| `src/collections.test.ts` | The ledger: a repeated run, a restart, a kill mid-send, a dispute, and the cadence from limits |
| `evals/situations.json` | Eighteen eval scenarios that run in both modes |
| `evals/bare.json` | The four hand-offs with no hand-off tool (bare runs only) |
| `evals.smoke.json` | The turns `--model scripted` plays back for them |
| `skills/` | `invoicing`, `collections`, `billing-questions`, `paying-suppliers`, `month-end-close` and `answering-from-spreadsheets`, plus the generated `company-handbook` |