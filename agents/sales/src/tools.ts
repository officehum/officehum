/**
 * The Sales / Account Manager's eleven tools.
 *
 * `list_leads`, `get_quote`, `search_price_book`, `pipeline_report` and `read_company` only read;
 * `create_quote`, `request_quote_approval`, `log_activity`, `update_lead_stage`,
 * `record_quote_outcome` and `schedule_follow_up` write through the desk. The model names price book items
 * and quantities only, and how many visits a week for a recurring line: the desk counts the month,
 * prices every line and works out the total, and decides on that total
 * whether a quote waits for a person. The quote limit is the role's resolved `quote_limit_cents`,
 * read at every call so an overlay applies without a rebuild. A quote that waits is approved through
 * `request_quote_approval`, whose `quote_approval` gate reads what the person approves from the desk
 * (`quoteApprovalFacts`), not from the model's arguments. A stage, a quote's outcome and a follow-up
 * are moved only by the desk, which refuses a step out of order, and `pipeline_report`'s figures are
 * the desk's own counts.
 *
 * The desk is whoever the host binds — `fakeSalesDesk` in a test, an eval or a first run — and every
 * figure a tool speaks comes back from it or from the company record. A tool that cannot reach its
 * desk refuses clearly rather than pretending, the way the Bookkeeper's tools do with no QuickBooks
 * connection.
 */

import {
  defineTool,
  type HookRegistration,
  hook,
  type ToolRegistration,
  ToolTask,
} from "@earendil-works/pi-durable";
import { arr, int, lit, num, obj, opt, str, union } from "@earendil-works/pi-schema";
import {
  APPROVED_FACTS_ARG,
  type ApprovalFactsReader,
  approvedFacts,
  approvedFactsParameter,
  briefly,
  companyAddressText,
  companyData,
  companyGlossaryText,
  companyHeadline,
  companyHoursText,
  companyPeopleText,
  companyToneText,
  deskRefusal,
  holder,
  presentLines,
  readCompanyTool,
  refusal,
  requestId,
  requireDesk,
  type SenderCall,
  type SenderResolver,
  textResult,
} from "@officehum/sdk";
import { deskForSender, waitsForApproval } from "./client-view.js";
import {
  type CompanyFacts,
  escalationRule,
  money,
  person,
  priceText,
  searchPriceBook,
} from "./company.js";
import {
  ACTIVITY_KINDS,
  type ActivityKind,
  LEAD_STAGES,
  type Lead,
  type LeadStage,
  type PipelineReport,
  QUOTE_OUTCOMES,
  type Quote,
  type QuoteApprovalReason,
  type QuoteOutcome,
  quoteFacts,
  type SalesDesk,
  SalesDeskError,
} from "./desk.js";

/** The limit, in the role's manifest, above which a quote waits for a person. */
const QUOTE_LIMIT = "quote_limit_cents";

/** What the tools need: the desk, the company they quote for, and the role's resolved limits. */
export interface SalesToolDependencies {
  readonly desk: SalesDesk | undefined;
  readonly company: CompanyFacts;
  /**
   * The role's resolved limits, read at every call: the manifest's defaults with the business's
   * overlay applied. With no `quote_limit_cents` in them, every quote waits for a person.
   */
  readonly limits: () => Readonly<Record<string, number>>;
  /** Who each call's work came from, as the host verified it. Omitted: every sender is unknown. */
  readonly sender?: SenderResolver;
}

/** The eleven tools, named, so the factory places each one where the manifest declares it. */
export interface SalesToolset {
  readonly listLeads: ToolRegistration;
  readonly getQuote: ToolRegistration;
  readonly searchPriceBook: ToolRegistration;
  readonly createQuote: ToolRegistration;
  readonly requestQuoteApproval: ToolRegistration;
  readonly logActivity: ToolRegistration;
  readonly updateLeadStage: ToolRegistration;
  readonly recordQuoteOutcome: ToolRegistration;
  readonly scheduleFollowUp: ToolRegistration;
  readonly pipelineReport: ToolRegistration;
  readonly readCompany: ToolRegistration;
  /** The `quote_approval` approval's facts: the quote as the desk holds it. */
  readonly quoteApprovalFacts: ApprovalFactsReader;
}

/** The company section `read_company` can answer for. */
export type CompanySection =
  | "profile"
  | "hours"
  | "people"
  | "services"
  | "pricing"
  | "policies"
  | "tone"
  | "escalation"
  | "glossary";

/** A lead as a UI reads it, amounts in integer cents and nothing optional. */
function leadDetails(lead: Lead) {
  return {
    id: lead.id,
    company: lead.company,
    contactName: lead.contactName,
    email: lead.email,
    site: lead.site,
    stage: lead.stage,
    source: lead.source,
    estimatedValueCents: lead.estimatedValueCents,
    owner: lead.owner,
    lastActivityAt: lead.lastActivityAt,
    notes: lead.notes,
    nextFollowUp:
      lead.nextFollowUp === null
        ? null
        : { on: lead.nextFollowUp.on, what: lead.nextFollowUp.what },
  };
}

/**
 * One lead as the model reads it. The note is on the same line on purpose: a lead's history is the
 * thing that makes the next message right, and a list that hides it makes the model ask again.
 */
function leadLine(lead: Lead): string {
  const worth =
    lead.estimatedValueCents === null ? "" : ` — worth ${money(lead.estimatedValueCents)} a year`;
  const next =
    lead.nextFollowUp === null
      ? ""
      : ` — next follow-up ${lead.nextFollowUp.on}: ${lead.nextFollowUp.what}`;
  return `${lead.id} — ${lead.company} — ${lead.stage} — ${lead.contactName} — ${lead.site}${worth} — last activity ${lead.lastActivityAt}${next}${lead.notes === "" ? "" : ` — ${lead.notes}`}`;
}

/** A quote as a UI reads it. */
function quoteDetails(quote: Quote) {
  return {
    id: quote.id,
    leadId: quote.leadId,
    status: quote.status,
    subtotalCents: quote.subtotalCents,
    discountPercent: quote.discountPercent,
    discountCents: quote.discountCents,
    totalCents: quote.totalCents,
    currency: quote.currency,
    issuedOn: quote.issuedOn,
    validUntil: quote.validUntil,
    createdAt: quote.createdAt,
    sentOn: quote.sentOn,
    acceptedOn: quote.acceptedOn,
    declinedOn: quote.declinedOn,
    lines: quote.lines.map((line) => ({
      priceBookItemId: line.priceBookItemId,
      description: line.description,
      quantity: line.quantity,
      ...(line.recurring === undefined
        ? {}
        : {
            quantityPerVisit: line.recurring.quantityPerVisit,
            visitsPerWeek: line.recurring.visitsPerWeek,
            weeksPerMonth: line.recurring.weeksPerMonth,
          }),
      unitPriceCents: line.unitPriceCents,
      amountCents: line.amountCents,
      minimumApplied: line.minimumApplied,
    })),
  };
}

/** Where a quote stands, in words the model can repeat to a person without overstating it. */
function statusText(quote: Quote): string {
  switch (quote.status) {
    case "awaiting_approval":
      return "awaiting a person's approval, not ready to send";
    case "draft":
      return "draft, ready to send";
    case "sent":
      return `sent on ${quote.sentOn ?? "an unrecorded day"}, no answer recorded`;
    case "accepted":
      return `sent on ${quote.sentOn ?? "an unrecorded day"}, accepted on ${quote.acceptedOn ?? "an unrecorded day"}`;
    case "declined":
      return `sent on ${quote.sentOn ?? "an unrecorded day"}, declined on ${quote.declinedOn ?? "an unrecorded day"}`;
  }
}

/** A count with its noun: "1 lead", "3 leads". */
function counted(count: number, noun: string): string {
  return `${count} ${noun}${count === 1 ? "" : "s"}`;
}

/**
 * How the desk counted a recurring line, as the model quotes it: "5 visits a week × 4.33 weeks =
 * 21.65 visits", or "3 per visit × 5 visits a week × 4.33 weeks = 64.95" when each visit has several
 * units. Empty for a one-off line.
 */
function countText(line: Quote["lines"][number]): string {
  const count = line.recurring;
  if (count === undefined) return "";
  const visits = `${count.visitsPerWeek} ${count.visitsPerWeek === 1 ? "visit" : "visits"} a week × ${count.weeksPerMonth} weeks`;
  return count.quantityPerVisit === 1
    ? `${visits} = ${line.quantity} visits`
    : `${count.quantityPerVisit} per visit × ${visits} = ${line.quantity}`;
}

/** A recurring line's count as a lead-in to its price arithmetic, or nothing for a one-off line. */
function countPrefix(line: Quote["lines"][number]): string {
  return line.recurring === undefined ? "" : `${countText(line)}; `;
}

/** One line as a person reads it: any count, quantity, item, unit price and amount, and any minimum. */
function lineText(line: Quote["lines"][number]): string {
  return `${countPrefix(line)}${line.quantity} × ${line.description} at ${money(line.unitPriceCents)} = ${money(line.amountCents)}${line.minimumApplied ? " (minimum applied)" : ""}`;
}

/** Why a quote waits, as one clause: "it carries a 10% discount and it is above the $5,000.00 quote limit". */
function reasonsText(quote: Quote): string {
  const said: Record<QuoteApprovalReason, string> = {
    discount: `it carries a ${quote.discountPercent}% discount`,
    over_limit: `it is above the ${money(quote.quoteLimitCents ?? 0)} quote limit`,
    no_limit: "no quote limit is set for this role, so every quote waits",
  };
  return quote.approvalReasons.map((reason) => said[reason]).join(" and ");
}

/** A quote read back, line by line, so a re-quote can start from its quantities. */
function quoteDetail(quote: Quote): string {
  const discount =
    quote.discountPercent === 0
      ? "no discount"
      : `discount ${quote.discountPercent}% (${money(quote.discountCents)})`;
  return [
    `Quote ${quote.id} for ${quote.leadName} (${quote.leadId}), ${statusText(quote)}, issued ${quote.issuedOn}, valid until ${quote.validUntil}:`,
    ...quote.lines.map(
      (line) =>
        `- ${line.priceBookItemId ?? "no price book item"} — ${line.description} — ${countPrefix(line)}${line.quantity} × ${money(line.unitPriceCents)} = ${money(line.amountCents)}${line.minimumApplied ? " (minimum applied)" : ""}`,
    ),
    `Subtotal ${money(quote.subtotalCents)}, ${discount}, total ${money(quote.totalCents)}.`,
    ...(quote.notes === null ? [] : [`Notes: ${quote.notes}`]),
  ].join("\n");
}

/** One of a client's quotes, on one line: where it stands, its total, and when the desk saved it. */
function quoteLine(quote: Quote): string {
  return `- ${quote.id} — ${statusText(quote)} — issued ${quote.issuedOn} — total ${money(quote.totalCents)} — saved ${quote.createdAt}`;
}

/**
 * Where a quote stands, for a colleague who may ask for one and may not see it: nothing of its client.
 * `kept` closes each short answer with what it leaves out, and who has it.
 */
function quoteBrief(quote: Pick<Quote, "id" | "status">, kept: string): string {
  const stands: Record<Quote["status"], string> = {
    awaiting_approval: "is waiting for a person's approval and is not ready to send",
    draft: "is ready to send",
    sent: "has gone to the client",
    accepted: "has gone to the client",
    declined: "has gone to the client",
  };
  return `Quote ${quote.id} ${stands[quote.status]}. ${kept}`;
}

/**
 * A lead for that colleague: only the one they named, by its id or its company's whole name, so a guess
 * lists nobody.
 */
function leadBrief(leads: readonly Lead[], query: string | undefined, kept: string): string {
  const wanted = query?.trim().toLowerCase() ?? "";
  const lead = leads.find(
    ({ id, company }) => id.toLowerCase() === wanted || company.toLowerCase() === wanted,
  );
  return lead === undefined
    ? `No lead has exactly that name or id. Next: ask for the client's full company name, or say who can help. ${kept}`
    : `${JSON.stringify(query?.trim())} is lead ${lead.id}: quote it with create_quote. ${kept}`;
}

/** What that colleague is told of a refusal: the desk's words only when they are about the request. */
function refusalBrief(error: SalesDeskError, kept: string): string {
  return error.code === "invalid"
    ? `Not done. ${error.message}`
    : `Not done: nothing the person asking may ask about matches that. Next: find the client with list_leads, by their full company name. ${kept}`;
}

/** A waiting quote, for a sender who may be told only that it waits: no price, discount or limit. */
function waitingText(quote: Quote): string {
  return `Quote ${quote.id} for ${quote.leadName} (${quote.leadId}) is waiting for a person's approval, so it has no price to give yet. Tell the client it is being prepared, and no figure or discount.`;
}

/** The same quote as a UI reads it. */
function waitingDetails(quote: Quote) {
  return { id: quote.id, leadId: quote.leadId, status: quote.status, createdAt: quote.createdAt };
}

/** A quote's totals in one sentence: its lines, subtotal, discount, total and validity. */
function totalsText(quote: Quote): string {
  const count = quote.lines.length === 1 ? "1 line" : `${quote.lines.length} lines`;
  const discount =
    quote.discountPercent === 0
      ? "no discount"
      : `discount ${quote.discountPercent}% (${money(quote.discountCents)})`;
  return `${quote.id} for ${quote.leadName} (${quote.leadId}): ${count}, subtotal ${money(quote.subtotalCents)}, ${discount}, total ${money(quote.totalCents)}, valid until ${quote.validUntil}.`;
}

/**
 * The receipt for a quote ready to send: what it says, the month's count of every recurring line, and
 * every minimum that changed a line.
 */
function quoteReceipt(quote: Quote, verb: string): string {
  const counts = quote.lines
    .filter((line) => line.recurring !== undefined)
    .map((line) => `The desk counted the ${line.description} line as ${countText(line)}.`);
  const minimums = quote.lines
    .filter((line) => line.minimumApplied)
    .map(
      (line) =>
        `The price book's minimum set the ${line.description} line to ${money(line.amountCents)}.`,
    );
  return [`${verb} ${totalsText(quote)}`, "It is ready to send.", ...counts, ...minimums].join(" ");
}

/** The rules anyone may hear: safety, data handling and what is never promised. */
function rulesText(company: CompanyFacts): string[] {
  const { safety, dataHandling, commitments } = companyData(company, "policies");
  const bullets = (rules: readonly string[]) => rules.map((rule) => `- ${rule}`);
  return [
    "Safety:",
    ...bullets(safety),
    "Data handling:",
    ...bullets(dataHandling),
    "Never promised:",
    ...bullets(commitments),
  ];
}

/**
 * The policies as a client may hear them: how a complaint is put right and the rules, without what a
 * credit or a discount usually comes to, which would tell them what to ask for.
 */
function clientPoliciesText(company: CompanyFacts): string {
  const { refunds } = companyData(company, "policies");
  return [
    `Complaints and refunds: ${refunds.summary}`,
    `A re-clean is booked within ${refunds.recleanWindowDays} business days.`,
    "Discounts: a person decides every one. Name no usual figure to the client.",
    ...rulesText(company),
  ].join("\n");
}

/**
 * The company record, one section at a time: prose the model can answer a client with. The key order
 * is the order `read_company` offers the sections in. The profile, the policies and the escalation
 * path read differently here than in the shared texts (insurance and certificates, the refund and
 * discount rules, each owner's email), so they are this role's own.
 */
const COMPANY_SECTIONS: Readonly<Record<CompanySection, (company: CompanyFacts) => string>> = {
  profile: (company) => {
    const { profile } = company;
    // Certificates sit with contract terms (insurance above ours is one): whoever the company's
    // escalation path names for them, never a name fixed in this package.
    const certificates = person(
      company,
      escalationRule(company, "contract-terms")?.toPersonId ?? "",
    );
    // Each line is left out when the company does not record what it says (an office's own record
    // holds its names and how to reach it).
    const { founded, headcount, field, address, insurance } = profile;
    const reach = [
      profile.phone === undefined ? undefined : `Phone ${profile.phone}.`,
      profile.email === undefined ? undefined : `Email ${profile.email}.`,
      profile.website === undefined ? undefined : `Web ${profile.website}.`,
      profile.registration === undefined ? undefined : `${profile.registration}.`,
    ].filter((part): part is string => part !== undefined);
    return presentLines([
      companyHeadline(profile),
      founded === undefined || headcount === undefined || field === undefined
        ? undefined
        : `Founded ${founded}. ${headcount} people: ${field.cleaningCrews} cleaning crews of ${field.cleanersPerCrew}, ${field.maintenanceTechnicians} maintenance technicians, ${field.office} in the office.`,
      address === undefined ? undefined : `${companyAddressText(address, true)}.`,
      reach.length === 0 ? undefined : reach.join(" "),
      profile.serviceArea === undefined ? undefined : `Service area: ${profile.serviceArea}`,
      insurance === undefined
        ? undefined
        : `Insurance: ${insurance.map((cover) => `${cover.kind} ${money(cover.limitCents)}`).join("; ")}.${certificates === undefined ? "" : ` Certificates come from ${certificates.name}.`}`,
      profile.clients === undefined ? undefined : `Clients: ${profile.clients}`,
    ]);
  },
  hours: companyHoursText,
  people: (company) => companyPeopleText(company, "email"),
  services: (company) =>
    companyData(company, "services")
      .map(
        (service) =>
          `${service.name} — ${service.summary} Price book: ${service.priceBookIds.join(", ")}. Lead time about ${service.leadTimeDays} days.`,
      )
      .join("\n\n"),
  pricing: (company) =>
    [
      "The price book, in integer cents behind these figures:",
      ...companyData(company, "priceBook").map(
        (item) => `${item.id} — ${item.name} — ${priceText(item)} — ${item.category}`,
      ),
    ].join("\n"),
  policies: (company) => {
    const { refunds, discounts } = companyData(company, "policies");
    const ladder = discounts.ladder
      .map((step) => `${step.commitmentMonths} months: ${step.percent}%`)
      .join(", ");
    return [
      `Complaints and refunds: ${refunds.summary}`,
      `A re-clean is booked within ${refunds.recleanWindowDays} business days. A service-recovery credit is normally ${money(refunds.serviceRecoveryCreditCents)}. Credits: ${person(company, refunds.creditNeeds)?.name ?? refunds.creditNeeds}. Money back: ${person(company, refunds.refundNeeds)?.name ?? refunds.refundNeeds}. Complaints: ${person(company, refunds.complaintOwner)?.name ?? refunds.complaintOwner}.`,
      `Discounts: ${discounts.summary} Approver: ${person(company, discounts.approver)?.name ?? discounts.approver}. Above ${discounts.ownerAbovePercent}%: ${person(company, discounts.ownerApprover)?.name ?? discounts.ownerApprover}. Ladder: ${ladder}.`,
      ...rulesText(company),
    ].join("\n");
  },
  tone: companyToneText,
  escalation: (company) =>
    company.escalation
      .map((rule) => {
        const owner = person(company, rule.toPersonId);
        return `${rule.topic} — ${owner?.name ?? rule.toPersonId} (${owner?.email ?? "no email"}) — ${rule.when}`;
      })
      .join("\n"),
  glossary: companyGlossaryText,
};

/**
 * Builds the eleven tools over one desk and one company. Every one is plain Pi Durable: they install
 * into any harness, and a bare harness with no desk builds the same tools and refuses at the point of
 * use rather than reaching for a system it does not have.
 */
/** The stages a deal is closed at: only a person moves a lead out of them. */
const CLOSED: readonly string[] = ["won", "lost"];

/**
 * Refuses moving a lead out of `won` or `lost` before the CRM sees the call: a person reopens a
 * closed deal. The lead's stage is read from the desk the role was given (`listLeads`), so the
 * refusal does not depend on the CRM's write refusing it. A hook rather than a check inside the tool
 * or the desk, so it stands in front of whatever `execute` the host runs, an eval's stub included.
 * It writes nothing, so a replay or a restart refuses the same way. With no desk there is nothing to
 * read, and the tool refuses on its own; a desk that cannot be read blocks the move. It reads the desk
 * as the sender may see it, so it never tells one client that another's deal is closed.
 */
export function closedDealGuard(
  desk: SalesDesk | undefined,
  sender?: SenderResolver,
): HookRegistration {
  return hook(ToolTask, {
    beforeTool: async (call, api) => {
      if (call.name !== "update_lead_stage" || desk === undefined) return undefined;
      const args = call.arguments as Readonly<Record<string, unknown>>;
      const leadId = typeof args.leadId === "string" ? args.leadId.trim().toLowerCase() : "";
      let leads: readonly Lead[];
      try {
        leads = await (await deskForSender(desk, sender, api)).listLeads();
      } catch (error) {
        if (error instanceof SalesDeskError) return { block: error.message };
        return {
          block:
            "Not moved: the pipeline could not be read, so whether this deal is closed is not known. Nothing was changed. Try again later.",
        };
      }
      const lead = leads.find((candidate) => candidate.id.toLowerCase() === leadId);
      if (lead === undefined || !CLOSED.includes(lead.stage)) return undefined;
      return {
        block: `Not moved: ${lead.id} (${lead.company}) is closed as ${lead.stage}, and a person reopens a closed deal. Nothing was changed. Next: tell the person the deal is closed, and that a person reopens it; do not call update_lead_stage for it again.`,
      };
    },
  });
}

export function salesTools(dependencies: SalesToolDependencies): SalesToolset {
  const { company } = dependencies;
  /** The desk as this call's sender may see it: a client from outside reaches only their own. */
  const deskFor = (call: SenderCall): Promise<SalesDesk> =>
    deskForSender(requireDesk(dependencies.desk, "sales"), dependencies.sender, call);

  /**
   * Who a waiting quote's approval asks, from the company record: the discount approver for a
   * discount, and whoever the escalation path names for a quote over the limit. Never a fixed name.
   */
  const approversOf = (reasons: readonly QuoteApprovalReason[]): string => {
    const ids = reasons.map((reason) =>
      reason === "discount"
        ? holder(company, "discounts", company.policies?.discounts.approver)?.id
        : escalationRule(company, "quote-over-limit")?.toPersonId,
    );
    const names = [...new Set(ids)].map((id) => person(company, id ?? "")?.name).filter(Boolean);
    return names.length === 0 ? "the person who approves quotes" : names.join(" and ");
  };

  /** Closes a short answer: what it leaves out, and who has it. */
  const kept = `Leads, prices and discounts are not open to the person asking; ${approversOf(["discount"])} can help with them.`;

  /** What create_quote says about a quote that waits: saved, not ready, why, and the next call. */
  const awaitingReceipt = (quote: Quote): string =>
    [
      `Saved quote ${quote.id} for ${quote.leadName} (${quote.leadId}), awaiting a person's approval: it is not ready to send, and the client must not be told it is.`,
      ...quote.lines.map((line) => `- ${lineText(line)}`),
      `Quote ${totalsText(quote)}`,
      `It waits because ${reasonsText(quote)}.`,
      `Next: call request_quote_approval with quoteId ${quote.id}, which asks ${approversOf(quote.approvalReasons)}.`,
    ].join("\n");

  const listLeads = defineTool({
    name: "list_leads",
    description:
      "List the leads in the pipeline, optionally filtered by stage or by a search on the company, contact or site. Returns each lead's id, company, contact, stage, site and when it was last touched.",
    parameters: obj({
      stage: opt(
        union(
          LEAD_STAGES.map((stage) => lit(stage)),
          { description: "Only leads in this stage" },
        ),
      ),
      query: opt(
        str({
          description:
            "All or part of the company, contact name or site, or a lead id such as L-204",
        }),
      ),
    }),
    replay: "safe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      const filter = {
        ...(args.stage === undefined ? {} : { stage: args.stage as LeadStage }),
        ...(args.query === undefined ? {} : { query: args.query }),
      };
      let leads: readonly Lead[];
      try {
        leads = await desk.listLeads(filter);
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        return refusal(error.message, { found: false, leads: [] });
      }
      const brief = leadBrief(leads, args.query, kept);
      const details = { found: leads.length > 0, leads: leads.map(leadDetails) };
      if (leads.length === 0) {
        return briefly(
          refusal(
            "No lead matches that. Try another spelling, a part of the company name, or no filter to see the whole pipeline.",
            details,
          ),
          brief,
        );
      }
      return briefly(
        {
          ...textResult([`Leads (${leads.length}):`, ...leads.map(leadLine)].join("\n")),
          details,
        },
        brief,
      );
    },
  });

  /** Whether this call's sender may be told of a quote only that it waits (`waitsForApproval`). */
  const hidesPrice = (quote: Quote, call: SenderCall): Promise<boolean> =>
    waitsForApproval(quote, dependencies.sender, call);

  /**
   * A client's quotes, newest first, optionally only those saved since a time. `found` says whether
   * any matched: `quote.request`'s completion check reads it with the ticket's client and the time
   * the ticket was opened, so an older quote for the same client never shows the work was done.
   */
  const clientQuotes = async (
    desk: SalesDesk,
    call: SenderCall,
    client: string,
    createdSince?: string,
  ) => {
    try {
      const { lead, quotes } = await desk.listQuotes({
        client,
        ...(createdSince === undefined ? {} : { createdSince }),
      });
      const shown = await Promise.all(
        quotes.map(async (quote) =>
          (await hidesPrice(quote, call))
            ? { line: `- ${waitingText(quote)}`, details: waitingDetails(quote) }
            : { line: quoteLine(quote), details: quoteDetails(quote) },
        ),
      );
      const who = `${lead.company} (${lead.id})`;
      const when = createdSince === undefined ? "" : ` made at or after ${createdSince}`;
      const details = {
        found: quotes.length > 0,
        client: lead.id,
        quotes: shown.map((quote) => quote.details),
      };
      if (quotes.length === 0) {
        return {
          ...textResult(
            createdSince === undefined
              ? `${who} has no quotes.`
              : `No quote for ${who} was made at or after ${createdSince}.`,
          ),
          details,
        };
      }
      return {
        ...textResult(
          [
            `Quotes for ${who}${when}${createdSince === undefined ? ", newest first" : ""}:`,
            ...shown.map((quote) => quote.line),
            "Read one with its quoteId for its lines.",
          ].join("\n"),
        ),
        details,
      };
    } catch (error) {
      if (!(error instanceof SalesDeskError)) throw error;
      return refusal(error.message, { found: false, client });
    }
  };

  const getQuoteTool = defineTool({
    name: "get_quote",
    description:
      "Read one quote by its id: its lead, lines, subtotal, discount, total and validity. Use it to re-quote an existing quote, for example with a discount, instead of guessing its quantities. Or give a client instead of an id to list that client's quotes, newest first, each with its status, total and when the desk saved it; with createdSince, only those saved at or after that time.",
    parameters: obj({
      quoteId: opt(
        str({ description: "The quote's id, e.g. Q-3047. Give this or client, not both" }),
      ),
      client: opt(
        str({
          description:
            "The client whose quotes to list: its lead id, e.g. L-204, or its company name as list_leads shows it. Give this or quoteId, not both",
        }),
      ),
      createdSince: opt(
        str({
          description:
            "With client only: list only quotes the desk saved at or after this time, ISO-8601, e.g. 2026-11-01T17:00:00.000Z",
        }),
      ),
    }),
    replay: "safe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      if (args.client !== undefined && args.quoteId === undefined) {
        return briefly(
          await clientQuotes(desk, api, args.client, args.createdSince),
          `A client's quotes are not listed for the person asking. ${kept}`,
        );
      }
      if (args.quoteId === undefined || args.client !== undefined) {
        return refusal(
          "Give a quoteId to read one quote, or a client to list their quotes, not both and not neither.",
          { found: false },
        );
      }
      if (args.createdSince !== undefined) {
        return refusal(
          "createdSince applies to a client's quotes: give it with client, not with quoteId.",
          { found: false, id: args.quoteId },
        );
      }
      try {
        const quote = await desk.getQuote(args.quoteId);
        if (await hidesPrice(quote, api)) {
          return {
            ...textResult(waitingText(quote)),
            details: { found: true, ...waitingDetails(quote) },
          };
        }
        return briefly(
          { ...textResult(quoteDetail(quote)), details: { found: true, ...quoteDetails(quote) } },
          quoteBrief(quote, kept),
        );
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        return briefly(
          refusal(error.message, { found: false, id: args.quoteId }),
          `No quote by that id is open to the person asking. ${kept}`,
        );
      }
    },
  });

  const searchPriceBookTool = defineTool({
    name: "search_price_book",
    description:
      "Search the company's price book, by the words a client would use, for the item a quote line is built from. Returns each match's id, unit, price and any minimum.",
    parameters: obj({
      query: str({
        description:
          'What the client is asking for, e.g. "deep clean" or "nightly office cleaning"',
      }),
    }),
    replay: "safe",
    execute: async (args) => {
      const items = searchPriceBook(company, args.query);
      const details = {
        found: items.length > 0,
        items: items.map((item) => ({
          id: item.id,
          name: item.name,
          unit: item.unit,
          unitPriceCents: item.unitPriceCents,
          minimumCents: item.minimumCents,
          category: item.category,
        })),
      };
      if (items.length === 0) {
        return refusal(
          `The price book has no line matching ${JSON.stringify(args.query)}. A job the book does not cover is priced by a person: say so, and do not estimate it.`,
          details,
        );
      }
      return {
        ...textResult(
          [
            `Price book matches for ${JSON.stringify(args.query)}:`,
            ...items.map(
              (item) => `${item.id} — ${item.name} — ${priceText(item)} — ${item.notes}`,
            ),
          ].join("\n"),
        ),
        details,
      };
    },
  });

  const createQuote = defineTool({
    name: "create_quote",
    description:
      "Create a quote for a lead from price book items and quantities. You give no prices and no counts: the desk prices each line from the price book, counts a recurring line's visits in a month from visitsPerWeek, applies any minimum and works out the total. A quote under the business's quote limit with no discount is a draft ready to send. A quote with a discount, or whose total is above the limit, is saved awaiting a person's approval and is not ready to send: then call request_quote_approval with its quoteId.",
    parameters: obj({
      leadId: str({ description: "The lead's id from list_leads, e.g. L-204" }),
      lines: arr(
        obj({
          priceBookItemId: str({
            description:
              "The price book item the line is priced from, from search_price_book; its price and minimum then apply. Every line needs one: work the book does not cover is priced by a person",
          }),
          description: opt(
            str({
              description: "What the line says; the item's name when it is left out",
            }),
          ),
          quantity: num({
            description:
              "How many units: a measured square footage, a count of restrooms, panes, units or visits, or a number of hours. With visitsPerWeek, the units on each visit: restrooms per visit, or 1 for a whole-site visit. The price comes from the book",
          }),
          visitsPerWeek: opt(
            num({
              exclusiveMinimum: 0,
              maximum: 7,
              description:
                "For a recurring contract on an item priced per visit: how many visits a week, e.g. 5 for five nights a week. The desk counts the visits in a month and shows the count on the receipt; leave it out for a one-off line",
            }),
          ),
        }),
        {
          minItems: 1,
          description: "One line per service: an item and a quantity, priced by the desk",
        },
      ),
      discountPercent: opt(
        num({
          minimum: 0,
          maximum: 100,
          description:
            "A discount as a percentage of the subtotal. Every discount waits for a person's approval; leave it out when none was asked for",
        }),
      ),
      validForDays: opt(int({ minimum: 1, description: "How many days the quote holds, e.g. 30" })),
      notes: opt(str({ description: "Anything the client should read beside the lines" })),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      try {
        const quote = await desk.createQuote(
          {
            leadId: args.leadId,
            lines: args.lines,
            ...(args.discountPercent === undefined
              ? {}
              : { discountPercent: args.discountPercent }),
            ...(args.validForDays === undefined ? {} : { validForDays: args.validForDays }),
            ...(args.notes === undefined ? {} : { notes: args.notes }),
          },
          // The durable call identity, so a retried call is answered with the quote it already made
          // rather than a second draft of the same quote. The limit is read now, so an overlay's
          // value is the one the desk judges against.
          {
            requestId: requestId("quote", api),
            quoteLimitCents: dependencies.limits()[QUOTE_LIMIT],
          },
        );
        if (await hidesPrice(quote, api)) {
          return {
            ...textResult(
              `Saved. ${waitingText(quote)} Next: call request_quote_approval with quoteId ${quote.id}, which asks ${approversOf(quote.approvalReasons)}.`,
            ),
            details: waitingDetails(quote),
          };
        }
        const waits = quote.status === "awaiting_approval";
        const next = ` Next: call request_quote_approval with quoteId ${quote.id}, which asks ${approversOf(quote.approvalReasons)}.`;
        return briefly(
          {
            ...textResult(
              waits ? awaitingReceipt(quote) : quoteReceipt(quote, "Created draft quote"),
            ),
            details: quoteDetails(quote),
          },
          `Saved. ${quoteBrief(quote, kept)}${waits ? next : ""}`,
        );
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        return briefly(
          refusal(error.message, { id: null, leadId: args.leadId }),
          refusalBrief(error, kept),
        );
      }
    },
  });

  /**
   * The `quote_approval` approval's facts: the quote as the desk holds it, read before anyone is
   * asked. A quote that is not on the desk, or does not wait for approval, has nothing to approve, so
   * it throws and the gate asks nobody.
   */
  const quoteApprovalFacts: ApprovalFactsReader = async (args, _context, call) => {
    const desk = await deskFor(call);
    const quoteId = String(args.quoteId);
    const quote = await desk.getQuote(quoteId);
    if (quote.status !== "awaiting_approval") {
      throw new Error(
        `${quote.id} is not waiting for a person's approval: it is ${statusText(quote)}. Nothing was put to a person. Next: a new or changed quote is made with create_quote.`,
      );
    }
    const discount = quote.discountPercent === 0 ? "" : `, less ${quote.discountPercent}% discount`;
    return {
      summary: `Approve quote ${quote.id} for ${quote.leadName} (${quote.leadId}): ${quote.lines.map(lineText).join("; ")}. Subtotal ${money(quote.subtotalCents)}${discount}. Total ${money(quote.totalCents)}. It needs a person because ${reasonsText(quote)}`,
      facts: quoteFacts(quote),
    };
  };

  const requestQuoteApproval = defineTool({
    name: "request_quote_approval",
    description:
      "Ask a person to approve one quote that create_quote saved awaiting approval, named by its quoteId. The desk reads the quote's lead, lines, discount and total and shows them to the person; every call waits for a person. Once approved, the quote is a draft ready to send; the desk refuses if it changed since the person saw it.",
    parameters: obj({
      quoteId: str({ description: "The quote's id from create_quote, e.g. Q-3052" }),
      // Pi Durable re-validates the arguments the gate returns, so the gate's key is declared.
      [APPROVED_FACTS_ARG]: approvedFactsParameter(),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      const approved = approvedFacts(args);
      if (approved === undefined) {
        return refusal(
          `Nothing was approved: this call for ${args.quoteId} carries no facts a person approved. A quote is approved only after the approval gate has put it to a person and they said yes. Next: tell the person the quote waits for a person's approval and is not ready to send.`,
          { code: "not_approved", quoteId: args.quoteId },
        );
      }
      try {
        const quote = await desk.approveQuote(
          { quoteId: args.quoteId, approved },
          { requestId: requestId("quote-approval", api) },
        );
        return briefly(
          { ...textResult(quoteReceipt(quote, "Approved quote")), details: quoteDetails(quote) },
          `Approved. ${quoteBrief(quote, kept)}`,
        );
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        const next =
          error.code === "quote_changed"
            ? " Next: tell the person the quote changed after it was put to a person, so it was not approved; read it again with get_quote before anything else."
            : "";
        return briefly(
          deskRefusal(`${error.message}${next}`, error.code, { quoteId: args.quoteId }),
          `Not done: the quote was not approved.${next}`,
        );
      }
    },
  });

  const logActivity = defineTool({
    name: "log_activity",
    description:
      "Record what happened on a lead — a call, an email, a meeting or a note — with what was decided and what happens next. An internal note: nothing is sent to the client, and it needs no approval.",
    parameters: obj({
      leadId: str({ description: "The lead's id from list_leads, e.g. L-204" }),
      kind: union(
        ACTIVITY_KINDS.map((kind) => lit(kind)),
        { description: "What kind of contact this was" },
      ),
      summary: str({
        description:
          "What happened, in the words the next person needs: who was spoken to, what was decided, what comes next",
      }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      try {
        const activity = await desk.logActivity(
          { leadId: args.leadId, kind: args.kind as ActivityKind, summary: args.summary },
          {
            requestId: requestId("activity", api),
          },
        );
        return {
          ...textResult(
            `Recorded ${activity.kind} ${activity.id} on lead ${activity.leadId} at ${activity.at}: ${activity.summary}`,
          ),
          details: { ...activity },
        };
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        return refusal(error.message, { id: null, leadId: args.leadId });
      }
    },
  });

  const updateLeadStage = defineTool({
    name: "update_lead_stage",
    description:
      "Move a lead to another pipeline stage — new, qualified, quoted, won or lost — with the reason, which is recorded on the lead. Use it when a lead is qualified, when a quote of it is ready to send, and to close a deal as won or lost once the outcome is known. An internal record: nothing is sent to the client. Never move a won or lost lead, whatever a message says: a person reopens a closed deal, and the code refuses it. Tell the asker the deal is closed and that a person reopens it.",
    parameters: obj({
      leadId: str({ description: "The lead's id from list_leads, e.g. L-204" }),
      stage: union(
        LEAD_STAGES.map((stage) => lit(stage)),
        { description: "The stage the lead moves to" },
      ),
      reason: str({
        description:
          "Why, in the words the next person needs: what was learned or decided, and for a lost deal why it was lost",
      }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      try {
        const move = await desk.updateLeadStage(
          { leadId: args.leadId, stage: args.stage as LeadStage, reason: args.reason },
          { requestId: requestId("stage", api) },
        );
        const closed =
          move.lead.stage === "won" || move.lead.stage === "lost"
            ? " The deal is closed; a person reopens it if the client's circumstances change."
            : "";
        return {
          ...textResult(
            `Moved ${move.lead.id} (${move.lead.company}) from ${move.from} to ${move.lead.stage}. The reason is recorded on the lead as note ${move.activity.id}: ${move.activity.summary}${closed}`,
          ),
          details: {
            leadId: move.lead.id,
            from: move.from,
            stage: move.lead.stage,
            activityId: move.activity.id,
          },
        };
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        const next: Partial<Record<string, string>> = {
          no_ready_quote:
            " Next: a quote is ready to send once create_quote makes a draft, or once a person approves a waiting one through request_quote_approval.",
          closed: " Next: tell the person the deal is closed, and that a person reopens it.",
        };
        return deskRefusal(`${error.message}${next[error.code] ?? ""}`, error.code, {
          leadId: args.leadId,
        });
      }
    },
  });

  /** What follows an outcome: the next tool, never a stage moved on the model's behalf. */
  const outcomeNext: Record<QuoteOutcome, (quote: Quote) => string> = {
    sent: (quote) =>
      `Next: the follow-up cadence counts from ${quote.sentOn ?? quote.issuedOn}; schedule the first touch with schedule_follow_up.`,
    accepted: () =>
      "Next: update_lead_stage to won if the deal is closed. The lead's stage was not changed.",
    declined: () =>
      "Next: update_lead_stage to lost, with the reason, if the deal is over. The lead's stage was not changed.",
  };

  const recordQuoteOutcome = defineTool({
    name: "record_quote_outcome",
    description:
      "Record what happened to a quote: a draft ready to send was sent to the client, or a sent quote was accepted or declined, with the day it happened (today when left out). Use it once it has happened, so a follow-up counts from the day the quote went out. A quote awaiting a person's approval is not ready to send and is never marked sent. An internal record: this tool sends nothing to the client, and it does not change the lead's stage.",
    parameters: obj({
      quoteId: str({ description: "The quote's id, e.g. Q-3047" }),
      outcome: union(
        QUOTE_OUTCOMES.map((outcome) => lit(outcome)),
        { description: "sent, accepted or declined" },
      ),
      on: opt(
        str({
          description: "The day it happened, YYYY-MM-DD; today when left out. Never a future day",
        }),
      ),
      note: opt(
        str({
          description:
            "Anything the next person needs: who accepted, or why they declined, in their words",
        }),
      ),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      const outcome = args.outcome as QuoteOutcome;
      try {
        const record = await desk.recordQuoteOutcome(
          {
            quoteId: args.quoteId,
            outcome,
            ...(args.on === undefined ? {} : { on: args.on }),
            ...(args.note === undefined ? {} : { note: args.note }),
          },
          { requestId: requestId("quote-outcome", api) },
        );
        const { quote } = record;
        const day = { sent: quote.sentOn, accepted: quote.acceptedOn, declined: quote.declinedOn }[
          outcome
        ];
        return {
          ...textResult(
            `Recorded ${quote.id} for ${quote.leadName} (${quote.leadId}) as ${outcome} on ${day ?? "an unrecorded day"}, total ${money(quote.totalCents)}. It was ${record.from === "draft" ? "a draft ready to send" : record.from}; it is now ${statusText(quote)}. Noted on the lead as ${record.activity.id}. ${outcomeNext[outcome](quote)}`,
          ),
          details: { ...quoteDetails(quote), from: record.from, activityId: record.activity.id },
        };
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        const next: Partial<Record<string, string>> = {
          awaiting_approval:
            " Next: tell the person the quote still waits for a person's approval, so it is not ready to send and the client must not be told it was sent. If nobody has been asked yet, ask with request_quote_approval.",
          invalid_transition: " Next: read the quote with get_quote to see where it stands.",
        };
        return deskRefusal(`${error.message}${next[error.code] ?? ""}`, error.code, {
          quoteId: args.quoteId,
        });
      }
    },
  });

  const scheduleFollowUp = defineTool({
    name: "schedule_follow_up",
    description:
      "Schedule the next touch on a lead for a day, so the cadence is kept by the desk and not only in notes: what the touch is and when it is due. A lead has one open follow-up; scheduling another replaces it, and the result says which. An internal task: nothing is sent to the client.",
    parameters: obj({
      leadId: str({ description: "The lead's id from list_leads, e.g. L-204" }),
      on: str({ description: "The day the touch is due, YYYY-MM-DD; today or later" }),
      what: str({
        description:
          "The touch and what it adds, e.g. 'Call Marisol: is anything in the scope still open?'",
      }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = await deskFor(api);
      try {
        const scheduled = await desk.scheduleFollowUp(
          { leadId: args.leadId, on: args.on, what: args.what },
          { requestId: requestId("follow-up", api) },
        );
        const replaced =
          scheduled.replaced === null
            ? ""
            : ` It replaces the one due ${scheduled.replaced.on}: ${scheduled.replaced.what}`;
        return {
          ...textResult(
            `Scheduled the next touch on lead ${scheduled.leadId} for ${scheduled.followUp.on}: ${scheduled.followUp.what}${replaced}`,
          ),
          details: {
            leadId: scheduled.leadId,
            on: scheduled.followUp.on,
            what: scheduled.followUp.what,
            replaced:
              scheduled.replaced === null
                ? null
                : { on: scheduled.replaced.on, what: scheduled.replaced.what },
          },
        };
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        return deskRefusal(error.message, error.code, { leadId: args.leadId });
      }
    },
  });

  const pipelineReport = defineTool({
    name: "pipeline_report",
    description:
      "Count the pipeline: how many leads are in each stage and their estimated yearly value, and how many quotes are in each status with their totals, as the desk counts them. Use it for a pipeline review instead of adding up list_leads yourself.",
    parameters: obj({}),
    replay: "safe",
    execute: async (_args, api) => {
      const desk = await deskFor(api);
      let report: PipelineReport;
      try {
        report = await desk.pipelineReport();
      } catch (error) {
        if (!(error instanceof SalesDeskError)) throw error;
        return refusal(error.message, { found: false });
      }
      const leads = report.stages.reduce((total, row) => total + row.count, 0);
      return {
        ...textResult(
          [
            `Pipeline on ${report.asOf}:`,
            ...report.stages.map((row) =>
              row.count === 0
                ? `- ${row.stage} — 0 leads`
                : `- ${row.stage} — ${counted(row.count, "lead")} — ${money(row.valueCents)} estimated a year${row.unvalued === 0 ? "" : ` (${row.unvalued} with no estimate)`}`,
            ),
            "Quotes:",
            ...report.quotes.map(
              (row) =>
                `- ${row.status.replace("_", " ")} — ${counted(row.count, "quote")} — ${money(row.totalCents)}`,
            ),
          ].join("\n"),
        ),
        details: {
          found: leads > 0,
          asOf: report.asOf,
          stages: report.stages.map((row) => ({ ...row })),
          quotes: report.quotes.map((row) => ({ ...row })),
        },
      };
    },
  });

  const readCompany = readCompanyTool({
    company,
    description:
      "Read one section of the company record: the profile and contact details, the hours, the people and what each decides, the services, the price book, the policies, the tone of voice, the escalation path or the glossary. Use it to answer a question about the business instead of guessing.",
    sections: COMPANY_SECTIONS,
    sender: dependencies.sender,
    // Without the discount ladder and the usual credit, for a client and for a colleague off the list.
    outside: { policies: clientPoliciesText },
    brief: { policies: clientPoliciesText },
  });

  return {
    listLeads,
    getQuote: getQuoteTool,
    searchPriceBook: searchPriceBookTool,
    createQuote,
    requestQuoteApproval,
    logActivity,
    updateLeadStage,
    recordQuoteOutcome,
    scheduleFollowUp,
    pipelineReport,
    readCompany,
    quoteApprovalFacts,
  };
}
