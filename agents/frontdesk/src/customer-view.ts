/**
 * What a customer writing from outside the office may reach at the Front Desk: the contact that
 * carries their own address or number, the bookings linked to it, and nobody else's.
 *
 * An inbound email or text conversation is already held to the open calendar and one reply
 * (`inboundCustomerToolGuard`). This covers the same customer's request once another role has handed
 * it over as a ticket, where the desk has all its tools and only the host's sender says who asked.
 *
 * A booking holds a name and no address, and a name proves nothing, so a booking is theirs only when
 * it was made for their contact.
 */

import { outsideContact, type SenderCall, type SenderResolver } from "@officehum/sdk";
import type { Contact } from "./contacts.js";

/** Whose records a call may reach: everybody's, or one outside customer's own. */
export interface CustomerView {
  /** Whether the call's work came from outside the office, so the view is one customer's. */
  readonly outside: boolean;
  owns(contact: Pick<Contact, "email" | "phone">): boolean;
}

const WHOLE_DESK: CustomerView = { outside: false, owns: () => true };

/** The view for one call. A resolver that throws gives none, so the call gets no answer. */
export async function customerView(
  sender: SenderResolver | undefined,
  call: SenderCall,
): Promise<CustomerView> {
  const contact = await outsideContact(sender, call);
  if (contact === undefined) return WHOLE_DESK;
  const address = contact.trim().toLowerCase();
  return {
    outside: true,
    owns: ({ email, phone }) => address !== "" && (email === address || phone === address),
  };
}

/** The bookings linked to the contacts this view owns. */
export function ownBookingIds(
  view: CustomerView,
  contacts: readonly Contact[],
): ReadonlySet<string> {
  return new Set(
    contacts.filter((contact) => view.owns(contact)).flatMap(({ bookingIds }) => bookingIds),
  );
}

/** What the model reads in place of a list that holds nothing of the outside sender's. */
export function nothingOfTheirs(what: "contact" | "booking"): string {
  return `This message came from outside the office, and no ${what} is on record under this sender's own address or number. Say you cannot find one under their details, and say nothing about anyone else's.`;
}
