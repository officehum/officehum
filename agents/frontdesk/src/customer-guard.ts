/** The guard that holds an outside customer's calls to their own contact and bookings. */

import { type HookRegistration, hook, ToolTask } from "@earendil-works/pi-durable";
import type { SenderResolver } from "@officehum/sdk";
import { ContactsDoc } from "./contacts.js";
import { customerView, ownBookingIds } from "./customer-view.js";

/** The tools that act for a named contact, and the argument that names it. */
const CONTACT_TOOLS: ReadonlyMap<string, string> = new Map([
  ["update_contact", "id"],
  ["book_appointment", "contactId"],
  ["send_message", "contactId"],
]);

const BOOKING_TOOLS: ReadonlySet<string> = new Set([
  "reschedule_appointment",
  "cancel_appointment",
]);

/**
 * Refuses an outside customer's call on a contact or a booking that is not their own. It runs before
 * the approval gate, so nobody is asked about it, and somebody else's contact is refused in the same
 * words as one that does not exist, before its name or address is compared with what the call says.
 */
export function outsideCustomerGuard(sender: SenderResolver): HookRegistration {
  return hook(ToolTask, {
    beforeTool: async (call, api, context) => {
      const args = call.arguments as Readonly<Record<string, unknown>>;
      const named = CONTACT_TOOLS.get(call.name);
      const booking = BOOKING_TOOLS.has(call.name);
      if (!booking && (named === undefined || args[named] === undefined)) return undefined;
      const view = await customerView(sender, api);
      if (!view.outside) return undefined;
      const state = await api.snapshot(ContactsDoc, context);
      const contacts = state?.contacts ?? [];
      if (booking) {
        const id = String(args.id);
        if (ownBookingIds(view, contacts).has(id)) return undefined;
        return {
          block: `No booking ${JSON.stringify(id)} is on this sender's own contact, so nothing was changed. Find what is theirs with list_bookings, and say nothing about anyone else's.`,
        };
      }
      const id = String(args[named ?? ""]).trim();
      if (contacts.some((contact) => contact.id === id && view.owns(contact))) return undefined;
      // A customer who corrected their own address no longer owns the contact by the old one, and a
      // rerun of that call must still reach the tool, which answers with its receipt.
      const key = `${api.conversationId}:${api.taskId}:${call.id}`;
      if (state?.operations.some((operation) => operation.key === key)) return undefined;
      return { block: `Unknown contact ${id}.` };
    },
  });
}
