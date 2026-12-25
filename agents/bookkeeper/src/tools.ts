/**
 * The Bookkeeper's six tools over the host's `@officehum/quickbooks` client, and the two approval
 * conditions the role's own gate runs as code. `officehum.json` states `large_invoice` too; only
 * `new_recipient` is one it cannot express as a condition on a tool's arguments.
 *
 * The client is whoever the host binds — Office Hum the REST client, a test or an eval
 * `fakeQuickBooks` — and every figure these tools speak comes back from it as integer cents. No tool
 * works out an amount, a total or a balance; the receipt quotes what QuickBooks returned. Every write
 * carries a `requestId`, so a retried write reuses QuickBooks' own idempotency instead of making a
 * second one. A write a person starts — an invoice — is keyed by its call, because two genuine
 * invoices are two writes; a collections reminder is keyed by its invoice and stage, because that
 * pair may go out only once however many calls attempt it.
 *
 * The client is optional, as Front Desk's Messenger is: a host with no QuickBooks connection — the
 * bare eval harness, for one — still gets every tool and condition, and each refuses clearly rather
 * than reaching for a connection it does not have.
 *
 * The lookups read the books back to the model: a customer's records here, supplier bills and the
 * bank statement in `payables.ts`. `outsideSenderLookupGuard` refuses them all for a sender the host
 * says wrote from outside the office.
 */

import { createHash } from "node:crypto";
import {
  defineTool,
  type HookRegistration,
  hook,
  type ToolRegistration,
  ToolTask,
} from "@earendil-works/pi-durable";
import { arr, int, lit, num, obj, opt, str, union } from "@earendil-works/pi-schema";
import type { Customer, Invoice, InvoiceDraft, Money, QuickBooks } from "@officehum/quickbooks";
import {
  type ApprovalCondition,
  addDays,
  daysBetween,
  isoDate,
  localDate,
  type SenderResolver,
  textResult,
} from "@officehum/sdk";
import {
  CollectionsDoc,
  disputed,
  type OpenDispute,
  type ReminderSent,
  type ReminderTone,
  sentStage,
} from "./collections.js";
import { same } from "./desk.js";

/** The durable identity of one tool call, as Pi Durable hands it to a tool's `execute`. */
export interface CallIdentity {
  readonly conversationId: unknown;
  readonly taskId: unknown;
  readonly callId: string;
}

/**
 * The `requestId` for one write: the durable call identity, hashed into QuickBooks' 50-character cap.
 * QuickBooks replays the first response for a repeated `requestid` on the same endpoint, so a retried
 * call gets the invoice it already created rather than a duplicate. A call identity is often longer
 * than 50 characters and truncating it could make two calls in one conversation collide, so it is
 * hashed rather than cut.
 */
export function writeRequestId(api: CallIdentity): string {
  const identity = `${String(api.conversationId)}:${String(api.taskId)}:${api.callId}`;
  return `bk-${createHash("sha256").update(identity).digest("hex").slice(0, 40)}`;
}

/**
 * The `requestId` for one collections reminder: the invoice and the stage, hashed the same way and to
 * the same cap. A reminder is not this call's write but the stage's: an invoice plus a stage may go
 * out only once, so those two are what QuickBooks dedupes on. A process killed between the send and
 * the commit that records it therefore gets the first receipt back instead of sending again, and so
 * does an attempt from another conversation — which the conversation-scoped ledger cannot reach.
 */
export function stageRequestId(invoiceId: string, tone: ReminderTone): string {
  const stage = `reminder:${invoiceId}:${tone}`;
  return `bk-${createHash("sha256").update(stage).digest("hex").slice(0, 40)}`;
}

/** The six tools, named, so the factory places each one where `officehum.json` declares it. */
export interface BookkeeperToolset {
  readonly findCustomer: ToolRegistration;
  readonly listInvoices: ToolRegistration;
  readonly getInvoice: ToolRegistration;
  readonly createInvoice: ToolRegistration;
  readonly sendInvoice: ToolRegistration;
  readonly sendReminder: ToolRegistration;
}

/** The client, or a refusal: a host with no QuickBooks connection gets no read and no write. */
function requireQuickBooks(quickbooks: QuickBooks | undefined): QuickBooks {
  if (quickbooks === undefined) {
    throw new Error("No QuickBooks client is configured for the Bookkeeper.");
  }
  return quickbooks;
}

/** A client figure as text: its exact cents shown as a decimal, never a recomputed amount. */
function moneyText(amount: Money): string {
  return `${(amount.cents / 100).toFixed(2)} ${amount.currency}`;
}

/** How the model names an invoice: its document number when it has one, plus its id when they differ. */
function invoiceLabel(invoice: Invoice): string {
  if (invoice.number === undefined || invoice.number === invoice.id) return invoice.id;
  return `${invoice.number} (id ${invoice.id})`;
}

/** One customer as a UI reads it. */
type CustomerDetails = {
  id: string;
  displayName: string;
  email: string | null;
  active: boolean;
};

/** One line of an invoice as a UI reads it, all three figures in integer cents. */
type InvoiceLineDetails = {
  description: string;
  quantity: number;
  unitPriceCents: number;
  amountCents: number;
};

/** One invoice as a UI reads it. */
type InvoiceDetails = {
  id: string;
  customerId: string;
  number: string | null;
  issuedOn: string;
  dueOn: string;
  status: string;
  totalCents: number;
  balanceCents: number;
  currency: string;
  lines: InvoiceLineDetails[];
};

/** The details shapes the tools report. Each is one shape for every outcome of its tool. */
type FoundCustomersDetails = { found: boolean; customers: CustomerDetails[] };
type InvoiceListDetails = {
  found: boolean;
  customer: CustomerDetails | null;
  invoices: InvoiceDetails[];
};
type InvoiceReportDetails = { found: boolean; invoice: InvoiceDetails | null };
type CreatedInvoiceDetails = {
  created: boolean;
  invoice: InvoiceDetails | null;
  requestId: string;
};
type SentInvoiceDetails = { sent: boolean; invoice: InvoiceDetails | null; to: string | null };
type ReminderDetails = {
  sent: boolean;
  /** True when the stage was already in the ledger: the call sent nothing and read nothing. */
  alreadySent: boolean;
  invoice: InvoiceDetails | null;
  tone: ReminderTone;
  to: string | null;
  /** When the stage was recorded, on a send and on an "already sent"; null when it is not recorded. */
  sentAt: string | null;
  /**
   * The dispute standing against the invoice, when one did and the call therefore sent nothing. A
   * person marked it; the run reports it rather than chasing the invoice.
   */
  disputed: OpenDispute | null;
};

/** The business's cadence, resolved: how many days after its due date each stage starts. */
export interface CollectionsCadence {
  readonly firstDays: number;
  readonly secondDays: number;
  readonly finalDays: number;
}

/** The day after the due date a stage starts at, from one resolved cadence. */
export function stageStartDay(tone: ReminderTone, cadence: CollectionsCadence): number {
  if (tone === "friendly") return cadence.firstDays;
  if (tone === "firm") return cadence.secondDays;
  return cadence.finalDays;
}

/** A limit as a whole number of days; a missing, fractional or negative one is not a cadence. */
function wholeDays(value: number | undefined): value is number {
  return typeof value === "number" && Number.isSafeInteger(value) && value >= 0;
}

/**
 * The business's cadence, read from the role's *resolved* limits — the manifest's defaults or the
 * values an overlay set — at the moment a reminder is about to go out, the way
 * `largeInvoiceCondition` reads `large_invoice`. `undefined` when a limit did not resolve, is not a
 * whole number of days, or the three are out of order: a cadence the code cannot read is no cadence,
 * and a reminder then refuses instead of guessing which stage is due.
 */
export function collectionsCadence(
  limits: Readonly<Record<string, number>>,
): CollectionsCadence | undefined {
  const first = limits.collections_first_days;
  const second = limits.collections_second_days;
  const final = limits.collections_final_days;
  if (!wholeDays(first) || !wholeDays(second) || !wholeDays(final)) return undefined;
  if (first > second || second > final) return undefined;
  return { firstDays: first, secondDays: second, finalDays: final };
}

/**
 * Whole days from a `YYYY-MM-DD` due date to `today`, the business's own day; negative before the due
 * date, and undefined when either is not a date.
 */
export function daysOverdue(dueOn: string, today: string): number | undefined {
  const days = daysBetween(dueOn, today);
  return Number.isNaN(days) ? undefined : days;
}

/** Where an invoice stands against its due date, in words: never a negative number of days overdue. */
function ageText(days: number): string {
  const count = (value: number): string => `${value} ${value === 1 ? "day" : "days"}`;
  if (days < 0) return `is due in ${count(-days)}`;
  if (days === 0) return "is due today";
  return `is ${count(days)} overdue`;
}

/** The stage an invoice's age calls for: the latest stage whose day has arrived, else none yet. */
export function collectionsStage(
  days: number,
  cadence: CollectionsCadence,
): ReminderTone | undefined {
  if (days >= cadence.finalDays) return "final";
  if (days >= cadence.secondDays) return "firm";
  if (days >= cadence.firstDays) return "friendly";
  return undefined;
}

/** One customer as details: no optional field, so a UI always reads one shape. */
function customerJson(customer: Customer): CustomerDetails {
  return {
    id: customer.id,
    displayName: customer.displayName,
    email: customer.email ?? null,
    active: customer.active,
  };
}

/** One invoice as details: figures in the integer cents the client reported, never recomputed. */
function invoiceJson(invoice: Invoice): InvoiceDetails {
  return {
    id: invoice.id,
    customerId: invoice.customerId,
    number: invoice.number ?? null,
    issuedOn: invoice.issuedOn,
    dueOn: invoice.dueOn,
    status: invoice.status,
    totalCents: invoice.total.cents,
    balanceCents: invoice.balance.cents,
    currency: invoice.total.currency,
    lines: invoice.lines.map((line) => ({
      description: line.description,
      quantity: line.quantity,
      unitPriceCents: line.unitPrice.cents,
      amountCents: line.amount.cents,
    })),
  };
}

/**
 * The result for a stage the ledger already holds. It reports what the record says and reaches for
 * neither QuickBooks nor the clock: a repeat of a sent stage is answered from durable state alone,
 * which is why it can be answered after a restart and why it costs no client call.
 */
function alreadySentResult(
  record: ReminderSent,
  invoice: InvoiceDetails | null,
  tone: ReminderTone,
) {
  const details: ReminderDetails = {
    sent: false,
    alreadySent: true,
    invoice,
    tone,
    to: record.to,
    sentAt: record.sentAt,
    disputed: null,
  };
  return {
    ...textResult(
      `Invoice ${record.invoiceId} already had its ${tone} reminder recorded on ${record.sentAt}, to ${record.to}: nothing was sent again.`,
    ),
    details,
  };
}

/**
 * The customer a tool was handed a reference to: its QuickBooks id, or its exact display name. A name
 * is accepted only when it matches exactly one customer, so a tool never guesses between two
 * customers with similar names.
 */
export async function findCustomerByReference(
  quickbooks: QuickBooks,
  reference: string,
): Promise<Customer | undefined> {
  try {
    return await quickbooks.getCustomer(reference);
  } catch {
    // Not an id: fall through to the display name, which is what a person or the model holds.
  }
  const wanted = reference.trim().toLowerCase();
  const matches = (await quickbooks.findCustomers(reference.trim())).filter(
    (candidate) => candidate.displayName.trim().toLowerCase() === wanted,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/**
 * The invoice a tool was handed a reference to: its QuickBooks id, or the document number printed on
 * the invoice. A number is accepted only when it identifies exactly one invoice.
 */
export async function findInvoiceByReference(
  quickbooks: QuickBooks,
  reference: string,
): Promise<Invoice | undefined> {
  try {
    return await quickbooks.getInvoice(reference);
  } catch {
    // Not an id: fall through to the document number, which is what a customer quotes.
  }
  const wanted = reference.trim();
  const matches = (await quickbooks.listInvoices()).filter(
    (invoice) => invoice.id === wanted || invoice.number === wanted,
  );
  return matches.length === 1 ? matches[0] : undefined;
}

/** One line of an invoice being built: what the job did, how much of it, and the unit price in cents. */
const lineParameters = obj({
  description: str({ description: "What the job did, in the invoice's own words" }),
  quantity: num({ description: "How many units, e.g. 3 hours or 10 days" }),
  unitPriceCents: int({
    description: "The unit price in integer cents, taken from the job and never rounded",
  }),
  itemId: opt(str({ description: "A QuickBooks item id, when the job names one" })),
});

/**
 * Builds the six tools over one client, the host's clock and the business's limits. Every one is plain Pi Durable: it
 * installs into any harness, and a bare harness with no client builds the same tools and refuses at
 * the point of use.
 *
 * `limits` is read at every call, so an overlay's change to the collections cadence takes effect on
 * reload, like the prompt sections. A host that passes none resolves no cadence, and a reminder then
 * refuses rather than guessing a stage. `now` dates new invoices, counts days overdue and stamps
 * reminders; it is required so no caller falls back to the system clock unnoticed. `timeZone` is the
 * company's IANA zone (`hours.timezone`): the day a due date and the days overdue are counted from is
 * the business's own. Omitted, the day is UTC's.
 */
export function bookkeeperTools(
  quickbooks: QuickBooks | undefined,
  now: () => Date,
  limits: () => Readonly<Record<string, number>> = () => ({}),
  timeZone?: string,
): BookkeeperToolset {
  /** Today as `YYYY-MM-DD`, the only date form QuickBooks accepts. */
  const today = (): string =>
    timeZone === undefined ? isoDate(now()) : localDate(now(), timeZone);

  const findCustomer = defineTool({
    name: "find_customer",
    description:
      "Find a customer by name or email. Returns each match's QuickBooks id, its display name and the email on file.",
    parameters: obj({
      name: opt(str({ description: "All or part of the customer's display name" })),
      email: opt(str({ description: "The email address on the customer's record" })),
    }),
    replay: "safe",
    execute: async (args) => {
      const books = requireQuickBooks(quickbooks);
      const searched = args.name !== undefined || args.email !== undefined;
      const byName = args.name === undefined ? undefined : await books.findCustomers(args.name);
      const candidates = !searched ? [] : (byName ?? (await books.findCustomers("")));
      const wanted = args.email?.trim().toLowerCase();
      const customers = candidates.filter(
        (candidate) =>
          wanted === undefined || (candidate.email !== undefined && same(candidate.email, wanted)),
      );
      // One details shape for a match and a miss, so a UI reads `found` and `customers` either way.
      const details: FoundCustomersDetails = {
        found: customers.length > 0,
        customers: customers.map(customerJson),
      };
      if (!searched) {
        return {
          ...textResult("Give find_customer a name or an email to search by."),
          isError: true,
          details,
        };
      }
      if (customers.length === 0) {
        return {
          ...textResult(
            "No customer matches that search. Try another spelling, or ask for the email on the " +
              "customer's record.",
          ),
          isError: true,
          details,
        };
      }
      return {
        ...textResult(
          [
            "Customers:",
            ...customers.map(
              (customer) =>
                `${customer.displayName} — ${customer.id} — ${customer.email ?? "no email on file"}`,
            ),
          ].join("\n"),
        ),
        details,
      };
    },
  });

  /**
   * How late an overdue invoice is and which reminder its age calls for, worked out here: the role
   * has no clock, so the model never reads the days off a date. With no cadence resolved the days are
   * still given and no stage is guessed; `send_reminder` decides again at the moment it sends.
   */
  const lateness = (invoice: Invoice): string => {
    if (invoice.status !== "overdue") return "";
    const days = daysOverdue(invoice.dueOn, today());
    if (days === undefined) return "";
    const late = ` — ${days} ${days === 1 ? "day" : "days"} overdue`;
    const cadence = collectionsCadence(limits());
    if (cadence === undefined) return late;
    const stage = collectionsStage(days, cadence);
    return `${late}, ${stage === undefined ? "no reminder is due yet" : `the ${stage} reminder is due`}`;
  };

  const listInvoices = defineTool({
    name: "list_invoices",
    description:
      "List a customer's invoices, filtered by status: open, overdue or paid. Returns each invoice's number, total, balance and due date, and for an overdue one how many days late it is and which reminder is due.",
    parameters: obj({
      customer: opt(
        str({
          description: "The customer's QuickBooks id from find_customer, or its exact name",
        }),
      ),
      status: opt(
        union([lit("open"), lit("overdue"), lit("paid")], {
          description: "Only invoices in this state",
        }),
      ),
    }),
    replay: "safe",
    execute: async (args) => {
      const books = requireQuickBooks(quickbooks);
      const customer =
        args.customer === undefined
          ? undefined
          : await findCustomerByReference(books, args.customer);
      const invoices =
        args.customer !== undefined && customer === undefined
          ? []
          : await books.listInvoices({
              ...(customer === undefined ? {} : { customerId: customer.id }),
              ...(args.status === undefined ? {} : { status: args.status }),
            });
      const scope =
        customer === undefined ? "every customer" : `${customer.displayName} (${customer.id})`;
      // One details shape whether the customer, the filter or the invoices come back empty.
      const details: InvoiceListDetails = {
        found: invoices.length > 0,
        customer: customer === undefined ? null : customerJson(customer),
        invoices: invoices.map(invoiceJson),
      };
      if (args.customer !== undefined && customer === undefined) {
        return {
          ...textResult(
            `No customer matches "${args.customer}". Call find_customer and use the id it returns.`,
          ),
          isError: true,
          details,
        };
      }
      return {
        ...textResult(
          [
            invoices.length === 0 ? `No invoices for ${scope}` : `Invoices for ${scope}:`,
            ...invoices.map(
              (invoice) =>
                // Across the whole book each line names its customer, by the id the round looks
                // that customer up by: in the books, and in what the office remembers about them.
                `${invoiceLabel(invoice)}${customer === undefined ? ` — customer ${invoice.customerId}` : ""} — ${invoice.status} — total ${moneyText(invoice.total)} — balance ${moneyText(invoice.balance)} — due ${invoice.dueOn}${lateness(invoice)}`,
            ),
          ].join("\n"),
        ),
        details,
      };
    },
  });

  const getInvoice = defineTool({
    name: "get_invoice",
    description:
      "Read one invoice: its lines, total, balance and due date. Takes the id from list_invoices, or the invoice number a customer quotes.",
    parameters: obj({
      invoice: str({
        description: "The invoice's QuickBooks id, or its document number",
      }),
    }),
    replay: "safe",
    execute: async (args) => {
      const books = requireQuickBooks(quickbooks);
      const invoice = await findInvoiceByReference(books, args.invoice);
      const details: InvoiceReportDetails = {
        found: invoice !== undefined,
        invoice: invoice === undefined ? null : invoiceJson(invoice),
      };
      if (invoice === undefined) {
        return {
          ...textResult(
            `No invoice matches "${args.invoice}". Call list_invoices and use the id or number it returns.`,
          ),
          isError: true,
          details,
        };
      }
      return {
        ...textResult(
          [
            `Invoice ${invoiceLabel(invoice)} — ${invoice.status}`,
            "Lines:",
            ...invoice.lines.map(
              (line) =>
                `  ${line.description} — ${line.quantity} × ${moneyText(line.unitPrice)} — ${moneyText(line.amount)}`,
            ),
            `Total: ${moneyText(invoice.total)}`,
            `Balance: ${moneyText(invoice.balance)}`,
            `Due: ${invoice.dueOn}`,
          ].join("\n"),
        ),
        details,
      };
    },
  });

  const createInvoice = defineTool({
    name: "create_invoice",
    description:
      "Create an invoice for a customer from a job's lines. The billing system works out each amount and the total, and an invoice over the business's large-amount limit waits for a person.",
    parameters: obj({
      customer: str({ description: "The customer's QuickBooks id, from find_customer" }),
      lines: arr(lineParameters, {
        minItems: 1,
        description: "One line per piece of work, each priced in integer cents",
      }),
      dueInDays: opt(
        int({
          minimum: 0,
          description: "How many days from today the invoice is due, e.g. 30",
        }),
      ),
      jobReference: opt(
        str({
          description:
            "The job this invoices, e.g. JOB-1042; it becomes the invoice's document number, so one job's invoice can be found again",
        }),
      ),
      currency: opt(
        str({
          description: "The invoice's three-letter ISO 4217 currency code; defaults to USD",
        }),
      ),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const books = requireQuickBooks(quickbooks);
      const currency = args.currency ?? "USD";
      const draft: InvoiceDraft = {
        customerId: args.customer,
        lines: args.lines.map((line) => ({
          description: line.description,
          quantity: line.quantity,
          unitPrice: { cents: line.unitPriceCents, currency },
          ...(line.itemId === undefined ? {} : { itemId: line.itemId }),
        })),
        ...(args.dueInDays === undefined ? {} : { dueOn: addDays(today(), args.dueInDays) }),
        ...(args.jobReference === undefined ? {} : { number: args.jobReference }),
      };
      const requestId = writeRequestId(api);
      const invoice = await books.createInvoice(draft, { requestId });
      const count = invoice.lines.length === 1 ? "1 line" : `${invoice.lines.length} lines`;
      const details: CreatedInvoiceDetails = {
        created: true,
        invoice: invoiceJson(invoice),
        requestId,
      };
      return {
        ...textResult(
          `Created invoice ${invoiceLabel(invoice)} for customer ${invoice.customerId}: ${count}, total ${moneyText(invoice.total)}, due ${invoice.dueOn}.`,
        ),
        details,
      };
    },
  });

  const sendInvoice = defineTool({
    name: "send_invoice",
    description:
      "Send an invoice to the customer's email on file, or to another address a person approves. An address other than the one on file waits for a person.",
    parameters: obj({
      invoice: str({
        description: "The invoice's QuickBooks id, or its document number",
      }),
      to: opt(str({ description: "Another address to send to; needs a person's approval" })),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const books = requireQuickBooks(quickbooks);
      const invoice = await findInvoiceByReference(books, args.invoice);
      const customer =
        invoice === undefined ? undefined : await books.getCustomer(invoice.customerId);
      const address = args.to ?? customer?.email;
      const details: SentInvoiceDetails = {
        sent: false,
        invoice: invoice === undefined ? null : invoiceJson(invoice),
        to: address ?? null,
      };
      if (invoice === undefined) {
        return {
          ...textResult(
            `No invoice matches "${args.invoice}". Call list_invoices and use the id or number it returns.`,
          ),
          isError: true,
          details,
        };
      }
      if (address === undefined || customer === undefined) {
        return {
          ...textResult(
            `${customer?.displayName ?? "That customer"} has no email on file, so invoice ${invoiceLabel(invoice)} has nowhere to go. Give send_invoice an address a person can approve.`,
          ),
          isError: true,
          details,
        };
      }
      const sent = await books.sendInvoice(invoice.id, {
        requestId: writeRequestId(api),
        ...(args.to === undefined ? {} : { to: args.to }),
      });
      return {
        ...textResult(
          `Sent invoice ${invoiceLabel(sent)} to ${address}. The balance is ${moneyText(sent.balance)}, due ${sent.dueOn}.`,
        ),
        details: { sent: true, invoice: invoiceJson(sent), to: address },
      };
    },
  });

  const sendReminder = defineTool({
    name: "send_reminder",
    description:
      "Send a collections reminder for an overdue invoice, in a friendly, firm or final tone. One reminder per invoice per stage, and only at the stage the invoice's age has reached in the business's cadence: an earlier or a later stage is refused. A final notice waits for a person.",
    parameters: obj({
      invoice: str({
        description: "The invoice's QuickBooks id, or its document number",
      }),
      tone: union([lit("friendly"), lit("firm"), lit("final")], {
        description:
          "friendly once the invoice is a few days overdue, firm once it has been overdue a while, and final only after the business's final stage and with a person's approval",
      }),
    }),
    replay: "unsafe",
    execute: async (args, api, context) => {
      const books = requireQuickBooks(quickbooks);
      const reference = args.invoice.trim();
      // The ledger decides first, and it decides without QuickBooks: a stage this conversation has
      // already sent is never sent again, so a repeated run, a retried call or a restart after a
      // crash costs no read and no second reminder. This is the whole point of the ledger, so it is
      // read before anything else the call could reach.
      const ledger = await api.snapshot(CollectionsDoc, api.conversationId, context);
      const recorded = sentStage(ledger?.sent ?? [], reference, undefined, args.tone);
      if (recorded !== undefined) return alreadySentResult(recorded, null, args.tone);

      const invoice = await findInvoiceByReference(books, reference);
      const customer =
        invoice === undefined ? undefined : await books.getCustomer(invoice.customerId);
      const details: ReminderDetails = {
        sent: false,
        alreadySent: false,
        invoice: invoice === undefined ? null : invoiceJson(invoice),
        tone: args.tone,
        to: customer?.email ?? null,
        sentAt: null,
        disputed: null,
      };
      if (invoice === undefined) {
        return {
          ...textResult(
            `No invoice matches "${args.invoice}". Call list_invoices and use the id or number it returns.`,
          ),
          isError: true,
          details,
        };
      }
      // The same invoice under another reference — the document number a run quotes where a person
      // gave the id — is the same reminder, so it is answered from the ledger too.
      const sameInvoice = sentStage(ledger?.sent ?? [], reference, invoice.id, args.tone);
      if (sameInvoice !== undefined) {
        return alreadySentResult(sameInvoice, details.invoice, args.tone);
      }
      // A dispute is a person's marker, and it outranks the cadence: a disputed invoice is chased at
      // no stage at all. The reason is reported rather than swallowed — an invoice dropped silently
      // from a run is worse than one chased — and no tool sets or clears the marker, so the model
      // cannot answer a customer's claim by declaring a dispute of its own.
      const inDispute = disputed(ledger, invoice.id);
      if (inDispute !== undefined) {
        return {
          ...textResult(
            `Invoice ${invoiceLabel(invoice)} is in dispute: ${inDispute.by} marked it on ${inDispute.at} — "${inDispute.reason}". It gets no reminder at any stage until a person clears the dispute. Leave it alone and say it is in dispute.`,
          ),
          isError: true,
          details: { ...details, disputed: inDispute },
        };
      }
      if (invoice.status === "paid") {
        return {
          ...textResult(
            `Invoice ${invoiceLabel(invoice)} has a zero balance, so it is paid: it gets no reminder. Leave it alone.`,
          ),
          isError: true,
          details,
        };
      }
      if (customer === undefined || customer.email === undefined) {
        return {
          ...textResult(
            `${customer?.displayName ?? "That customer"} has no email on file, so a reminder for invoice ${invoiceLabel(invoice)} has nowhere to go.`,
          ),
          isError: true,
          details,
        };
      }
      // The cadence is the business's, read resolved from its own limits on every call: the numbers
      // the skill's reference holds are the defaults, not the law. Only the stage the invoice's age
      // calls for goes out: one whose day has not arrived is refused rather than sent early, one the
      // invoice has passed is refused rather than sent beside the stage that is due, and a cadence
      // that did not resolve sends nothing.
      const days = daysOverdue(invoice.dueOn, today());
      const cadence = collectionsCadence(limits());
      if (days === undefined || cadence === undefined) {
        return {
          ...textResult(
            `The business's collections cadence could not be read, so no reminder for invoice ${invoiceLabel(invoice)} was sent. A person should check the role's collections limits.`,
          ),
          isError: true,
          details,
        };
      }
      const due = collectionsStage(days, cadence);
      if (due !== args.tone) {
        const startsAt = stageStartDay(args.tone, cadence);
        return {
          ...textResult(
            `Invoice ${invoiceLabel(invoice)} ${ageText(days)}, and the business sends a ${args.tone} reminder ${startsAt} days after the due date: ${due === undefined ? "no stage is due yet" : `the ${due} stage is the one due`}. Nothing was sent.`,
          ),
          isError: true,
          details,
        };
      }
      // QuickBooks has no reminder endpoint of its own: a dunning reminder is the invoice sent again,
      // which is why the tone is the role's wording and the receipt is the send's. The requestId is
      // the invoice and the stage, not this call, so a kill between this send and the commit below
      // leaves nothing the next attempt can duplicate: it carries the same requestId, and QuickBooks
      // answers with the receipt it already holds instead of sending a second reminder.
      const sent = await books.sendInvoice(invoice.id, {
        requestId: stageRequestId(invoice.id, args.tone),
      });
      const reminder: ReminderSent = {
        invoiceId: sent.id,
        reference,
        tone: args.tone,
        to: customer.email,
        sentAt: now().toISOString(),
      };
      // The stage is recorded in the same commit that produces the receipt the model reads, so
      // nothing can be killed between the reminder being counted and the run knowing it was sent: a
      // restart re-reads this record and sends nothing.
      const stored = await api.commit(async (tx): Promise<ReminderSent> => {
        const doc = await tx.doc(CollectionsDoc, api.conversationId);
        const prior = sentStage(doc.sent, reference, sent.id, args.tone);
        // A call of this conversation that got here first recorded the stage already: its record
        // stands, and one invoice and stage still has exactly one record.
        if (prior !== undefined) return prior;
        doc.sent.push(reminder);
        return reminder;
      }, context);
      return {
        ...textResult(
          `Sent a ${args.tone} reminder for invoice ${invoiceLabel(sent)} to ${customer.email}: balance ${moneyText(sent.balance)}, due ${sent.dueOn}.`,
        ),
        details: {
          sent: true,
          alreadySent: false,
          invoice: invoiceJson(sent),
          tone: args.tone,
          to: customer.email,
          sentAt: stored.sentAt,
          disputed: null,
        },
      };
    },
  });

  return {
    findCustomer,
    listInvoices,
    getInvoice,
    createInvoice,
    sendInvoice,
    sendReminder,
  };
}

/**
 * Whether a draft's own lines come to more than the business's `large_invoice` limit. The lines are
 * summed in integer cents exactly the way QuickBooks sums them — quantity × unit price, rounded to
 * whole cents, then added — and the limit is the *resolved* one: the manifest's default, or the value
 * an overlay set, so the role never hard-codes a threshold.
 *
 * It returns `true` (the invoice waits for a person) for anything it cannot compare: a draft whose
 * lines are missing or malformed, or a limit that did not resolve. `false` — no approval — is only
 * ever returned for a total that is genuinely within the business's own amount.
 *
 * The manifest states this same rule as data — `field: "unitPriceCents"` with `times: "quantity"` on
 * the `large_invoice` condition — because the office's gate reads the manifest and never runs this
 * code. One policy, two readers; `gates.test.ts` drives both with the same call and fails when they
 * disagree, which is what keeps the two from drifting apart again.
 */
export const largeInvoiceCondition: ApprovalCondition = (args, environment) => {
  const lines = args.lines;
  if (!Array.isArray(lines) || lines.length === 0) return true;
  let total = 0;
  for (const line of lines) {
    if (line === null || typeof line !== "object") return true;
    const fields = line as Record<string, unknown>;
    const quantity = fields.quantity;
    const unitPrice = fields.unitPriceCents;
    if (typeof quantity !== "number" || !Number.isFinite(quantity) || quantity <= 0) return true;
    if (typeof unitPrice !== "number" || !Number.isSafeInteger(unitPrice) || unitPrice < 0) {
      return true;
    }
    total += Math.round(quantity * unitPrice);
  }
  const limit = environment.limits.large_invoice;
  if (typeof limit !== "number" || !Number.isFinite(limit)) return true;
  return total > limit;
};

/**
 * Whether a send names an address other than the customer's email on file. The address on file is
 * read through the host's client — from the invoice's own customer — rather than trusted from the
 * call, and anything the client cannot answer fails safe: the send waits for a person.
 *
 * A send with no `to` goes to the customer's own stored address, so it is not gated at all: that is
 * the case the manifest's `new_recipient` approval exists to distinguish.
 */
export function newRecipientCondition(quickbooks: QuickBooks | undefined): ApprovalCondition {
  return async (args, _environment, context) => {
    const to = args.to;
    if (to === undefined) return false;
    if (typeof to !== "string" || to.trim().length === 0) return true;
    const reference = args.invoice;
    if (typeof reference !== "string" || reference.trim().length === 0) return true;
    if (quickbooks === undefined) return true;
    try {
      const invoice = await findInvoiceByReference(quickbooks, reference);
      if (invoice === undefined) return true;
      const customer = await quickbooks.getCustomer(invoice.customerId);
      if (customer.email === undefined) return true;
      return !same(to, customer.email);
    } catch {
      context.abortSignal?.throwIfAborted();
      return true;
    }
  };
}

/** Why an outside sender gets nothing from a customer's records. */
const CUSTOMER_RECORDS =
  "and its sender is not verified as the customer whose records these are, so no customer or invoice details were read";

/** Why an outside sender gets nothing from the payables side: no outsider is ever its audience. */
const PAYABLES_RECORDS = "so no supplier bill, bank statement or payment details were read";

/**
 * Every tool that reads the books, and what its refusal says was not read. A write is one of them when
 * its receipt or its refusal says what the books hold: where an invoice went and what is owed on it,
 * how overdue it is, that a bill was paid, or that a supplier is not approved.
 */
const LOOKUPS: ReadonlyMap<string, string> = new Map([
  ["find_customer", CUSTOMER_RECORDS],
  ["list_invoices", CUSTOMER_RECORDS],
  ["get_invoice", CUSTOMER_RECORDS],
  ["create_invoice", `${CUSTOMER_RECORDS} and no invoice was created`],
  ["send_invoice", `${CUSTOMER_RECORDS} and nothing was sent`],
  ["send_reminder", `${CUSTOMER_RECORDS} and nothing was sent`],
  ["list_vendor_bills", PAYABLES_RECORDS],
  ["reconcile_summary", PAYABLES_RECORDS],
  ["record_vendor_bill", `${PAYABLES_RECORDS} and nothing was recorded`],
  ["pay_vendor_bill", `${PAYABLES_RECORDS} and nothing was paid`],
]);

/**
 * Refuses every read of the books when the host's verified sender wrote from outside the office
 * (`origin: "external"`): a customer's or supplier's email or text, or work another role handed over
 * from one, since a hand-off keeps its root's sender. Nothing in an outside message proves the sender
 * is the customer whose records an invoice number or a name points at, and supplier bills and the
 * bank statement are the business's own, so the model is given none to quote (telling it not to, in
 * the skill, did not hold).
 *
 * A hook rather than a check inside each tool, so it stands in front of whatever `execute` the host
 * runs, and in front of the approval gate, so nobody is asked to approve an outsider's send or payment.
 * A colleague, or a sender nobody knows, is checked against the role's lists instead; a role given no
 * resolver installs no guard. A resolver that throws blocks the call: an unreadable record is
 * not an unknown sender. `billing` names the person the question goes to.
 */
export function outsideSenderLookupGuard(
  sender: SenderResolver,
  billing: string,
): HookRegistration {
  return hook(ToolTask, {
    beforeTool: async (call, api) => {
      const notRead = LOOKUPS.get(call.name);
      if (notRead === undefined) return undefined;
      const asker = await sender({ conversationId: api.conversationId, taskId: api.taskId });
      if (asker?.origin !== "external") return undefined;
      return {
        block: `Not looked up: this message came from outside the office, ${notRead}. Their question goes to ${billing}, who owns billing. Quote, confirm or guess nothing from the books.`,
      };
    },
  });
}
