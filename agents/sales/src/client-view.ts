/**
 * The desk as an outside sender may see it. A client writing from outside the office reaches the leads
 * under their own address and those leads' quotes, and nobody else's; anyone else outside reaches
 * none. The tools, the approval facts and the closed deal guard all take their desk from
 * `deskForSender`, so none of them can read past it.
 *
 * What the office thinks of a client is not theirs to read: their lead comes without the office's notes
 * and without what it is thought to be worth. A quote a person has not approved yet is theirs, but the
 * tools say only that it waits (`waitsForApproval`), and never its price.
 *
 * A lead or quote that is someone else's is refused in the same words as one that does not exist, and
 * no refusal lists what the desk holds.
 */

import { outsideContact, type SenderCall, type SenderResolver } from "@officehum/sdk";
import {
  type ClientQuotes,
  type Lead,
  type Quote,
  type SalesDesk,
  SalesDeskError,
} from "./desk.js";

/**
 * The desk for one call: the client's own view for a sender from outside, and the whole pipeline for
 * anyone else, whom the role's lists check before a tool runs. A resolver that throws gives no desk.
 */
export async function deskForSender(
  desk: SalesDesk,
  sender: SenderResolver | undefined,
  call: SenderCall,
): Promise<SalesDesk> {
  const contact = await outsideContact(sender, call);
  return contact === undefined ? desk : clientView(desk, contact);
}

/** Whether a quote is one this call's sender may be told only that it waits: outside, and not approved. */
export async function waitsForApproval(
  quote: Pick<Quote, "status">,
  sender: SenderResolver | undefined,
  call: SenderCall,
): Promise<boolean> {
  return quote.status === "awaiting_approval" && (await outsideContact(sender, call)) !== undefined;
}

/** The desk narrowed to the leads whose contact address is `contact`, whole and ignoring case. */
function clientView(desk: SalesDesk, contact: string): SalesDesk {
  const address = contact.trim().toLowerCase();
  const theirs = (lead: Lead): boolean =>
    address !== "" && lead.email.trim().toLowerCase() === address;

  /** The sender's own leads. Throws when they have none, so no tool suggests another search. */
  const ownLeads = async (): Promise<readonly Lead[]> => {
    const leads = (await desk.listLeads()).filter(theirs);
    if (leads.length === 0) {
      throw new SalesDeskError(
        "This message came from outside the office, and no lead is on this sender's account: their address is no client's contact on the desk. Nothing was read or recorded. Tell them nothing about any client, lead or quote. Next: answer only from the price book and the company record.",
        "not_found",
      );
    }
    return leads;
  };

  const notTheirs = (what: "lead" | "quote", id: string): SalesDeskError =>
    new SalesDeskError(
      `No ${what} ${JSON.stringify(id)} is on this sender's account. Nothing was read or recorded. Next: find what is theirs with list_leads, and say nothing about any other client.`,
      "not_found",
    );

  /** The sender's own lead a client is named by, its id or its company name, in any case. */
  const ownLead = async (client: string): Promise<Lead> => {
    const wanted = client.trim().toLowerCase();
    const lead = (await ownLeads()).find(
      (candidate) =>
        candidate.id.toLowerCase() === wanted || candidate.company.toLowerCase() === wanted,
    );
    if (lead === undefined) throw notTheirs("lead", client);
    return lead;
  };

  /** The sender's own quote, found among their leads' quotes and never by asking for another's. */
  const ownQuote = async (id: string): Promise<Quote> => {
    const wanted = id.trim();
    for (const lead of await ownLeads()) {
      const { quotes } = await desk.listQuotes({ client: lead.id });
      const quote = quotes.find((candidate) => candidate.id === wanted);
      if (quote !== undefined) return quote;
    }
    throw notTheirs("quote", id);
  };

  return {
    async listLeads(filter) {
      await ownLeads();
      return (await desk.listLeads(filter))
        .filter(theirs)
        .map((lead) => ({ ...lead, notes: "", estimatedValueCents: null, nextFollowUp: null }));
    },
    getQuote: ownQuote,
    async listQuotes(filter): Promise<ClientQuotes> {
      const lead = await ownLead(filter.client);
      return desk.listQuotes({ ...filter, client: lead.id });
    },
    async createQuote(draft, options) {
      await ownLead(draft.leadId);
      return desk.createQuote(draft, options);
    },
    async approveQuote(input, options) {
      await ownQuote(input.quoteId);
      return desk.approveQuote(input, options);
    },
    async logActivity(entry, options) {
      await ownLead(entry.leadId);
      return desk.logActivity(entry, options);
    },
    async updateLeadStage(change, options) {
      await ownLead(change.leadId);
      return desk.updateLeadStage(change, options);
    },
    async recordQuoteOutcome(outcome, options) {
      await ownQuote(outcome.quoteId);
      return desk.recordQuoteOutcome(outcome, options);
    },
    async scheduleFollowUp(followUp, options) {
      await ownLead(followUp.leadId);
      // The touch it replaces is the office's own note, like the lead's.
      return { ...(await desk.scheduleFollowUp(followUp, options)), replaced: null };
    },
    async pipelineReport() {
      throw new SalesDeskError(
        "This message came from outside the office, and the pipeline report is only for people inside it. Nothing was read. Tell the sender nothing about the pipeline, its value or its quotes.",
        "not_found",
      );
    },
  };
}
