import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import { createRegistry, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { openLocalCalendar } from "@officehum/runner";
import type { SenderResolver } from "@officehum/sdk";
import { afterEach, describe, expect, it } from "vitest";
import frontdesk, { ContactsDoc } from "./index.js";

const temps: string[] = [];
afterEach(() => {
  for (const directory of temps.splice(0)) rmSync(directory, { recursive: true, force: true });
});

const from =
  (origin: "external" | "internal", contact: string, channel = "email"): SenderResolver =>
  async () => ({ origin, channel, contact });

const DANA = from("external", "dana@example.com");
const STRANGER = from("external", "stranger@example.net");

/**
 * Two customers, each with a contact and a booking linked to it, and a third booking under Dana's
 * name that no contact carries. The desk makes one call; `said` is what the model reads back.
 */
async function ask(
  sender: SenderResolver | undefined,
  tool: string,
  args: (ids: { dana: string; omar: string; unlinked: string }) => Record<string, string | number>,
) {
  const directory = mkdtempSync(join(tmpdir(), "officehum-frontdesk-customer-"));
  temps.push(directory);
  const calendar = openLocalCalendar(join(directory, "calendar.sqlite"));
  const dana = await calendar.book("2030-01-15T09:00:00Z", "Dana Reyes", "seed-1");
  const omar = await calendar.book("2030-01-15T10:00:00Z", "Omar Haddad", "seed-2");
  const unlinked = await calendar.book("2030-01-15T11:00:00Z", "Dana Reyes", "seed-3");
  const asked: string[] = [];
  const role = frontdesk({
    calendar,
    messenger: { identity: "test-mail", send: async () => ({ id: "sent-1" }) } as never,
    approve: async ({ approvalId }) => {
      asked.push(approvalId);
      return { approved: true };
    },
    ...(sender === undefined ? {} : { sender }),
  });
  const faux = fauxProvider({ provider: "customer-view-test", models: [{ id: "model" }] });
  faux.setResponses([
    fauxAssistantMessage(
      fauxToolCall(tool, args({ dana: dana.id, omar: omar.id, unlinked: unlinked.id })),
      { stopReason: "toolUse" },
    ),
    fauxAssistantMessage("Finished"),
  ]);
  const models = createModels();
  models.setProvider(faux.provider);
  const registry = createRegistry();
  for (const extension of role.extensions) registry.install(extension);
  const harness = await Harness.open(new MemoryStorage(), { models, registry }, BACKGROUND_CONTEXT);
  await harness.commit(async (tx) => {
    const state = await tx.doc(ContactsDoc);
    const contact = (id: string, name: string, email: string, phone: string, booking: string) => ({
      id,
      name,
      email,
      phone,
      revision: 1,
      bookingIds: [booking],
      lastSeenAt: null,
    });
    state.nextId = 3;
    state.contacts.push(
      contact("contact-1", "Dana Reyes", "dana@example.com", "+14155550101", dana.id),
      contact("contact-2", "Omar Haddad", "omar@example.com", "+14155550102", omar.id),
    );
  }, BACKGROUND_CONTEXT);
  const root = await harness.root(BACKGROUND_CONTEXT, {
    agent: { ...role.agent, model: { provider: "customer-view-test", modelId: "model" } },
  });
  const submission = await root.submit({ type: "input", content: "Please" }, BACKGROUND_CONTEXT);
  await submission.wait(BACKGROUND_CONTEXT);
  const view = await root.context(BACKGROUND_CONTEXT);
  const result = [...view.messages].reverse().find((message) => message.role === "toolResult");
  const contacts = (await harness.snapshot(ContactsDoc, BACKGROUND_CONTEXT))?.contacts ?? [];
  const bookings = calendar.bookings();
  await harness.close(BACKGROUND_CONTEXT);
  calendar.close();
  return { said: JSON.stringify(result), asked, dana, omar, unlinked, contacts, bookings };
}

const none = () => ({});

describe("a customer writing from outside the office", () => {
  it("is shown their own contact and nobody else's", async () => {
    const { said } = await ask(DANA, "list_contacts", none);
    expect(said).toContain("dana@example.com");
    expect(said).not.toMatch(/omar|contact-2|\+14155550102/iu);
  });

  it("finds nobody else by searching for them", async () => {
    const { said } = await ask(DANA, "list_contacts", () => ({ query: "contact-2" }));
    expect(said).not.toMatch(/omar|\+14155550102/iu);
    // They have a contact, so a search that misses it must not read as if they had none.
    expect(said).toContain("dana@example.com");
  });

  it("is known by their address in any case, or by the number they text from", async () => {
    for (const sender of [
      from("external", " Dana@Example.com "),
      from("external", "+14155550101", "sms"),
    ]) {
      const { said } = await ask(sender, "list_contacts", none);
      expect(said).toContain("dana@example.com");
      expect(said).not.toMatch(/omar/iu);
    }
  });

  it("is shown only the bookings on their own contact, never one that shares their name", async () => {
    const { said, dana, omar, unlinked } = await ask(DANA, "list_bookings", none);
    expect(said).toContain(dana.id);
    expect(said).not.toContain(omar.id);
    expect(said).not.toContain(unlinked.id);
    expect(said).not.toMatch(/omar/iu);
  });

  it("is shown nothing when the office has no contact for them", async () => {
    for (const sender of [STRANGER, from("external", "")]) {
      for (const tool of ["list_contacts", "list_bookings"]) {
        const { said } = await ask(sender, tool, none);
        expect(said).not.toMatch(/dana|omar|contact-\d/iu);
        expect(said).toContain("from outside the office");
      }
    }
  });

  it("moves and cancels their own booking, once a person approves", async () => {
    const moved = await ask(DANA, "reschedule_appointment", ({ dana }) => ({
      id: dana,
      start: "2030-01-16T09:00:00Z",
    }));
    expect(moved.bookings.find(({ id }) => id === moved.dana.id)?.start).toBe(
      "2030-01-16T09:00:00Z",
    );
    const canceled = await ask(DANA, "cancel_appointment", ({ dana }) => ({ id: dana }));
    expect(canceled.bookings.map(({ id }) => id)).not.toContain(canceled.dana.id);
  });

  it("changes nobody else's booking, even when a person approves it", async () => {
    for (const whose of ["omar", "unlinked"] as const) {
      const moved = await ask(DANA, "reschedule_appointment", (ids) => ({
        id: ids[whose],
        start: "2030-01-16T09:00:00Z",
      }));
      expect(moved.bookings.find(({ id }) => id === moved[whose].id)?.start).toBe(
        moved[whose].start,
      );
      const canceled = await ask(DANA, "cancel_appointment", (ids) => ({ id: ids[whose] }));
      expect(canceled.bookings.map(({ id }) => id)).toContain(canceled[whose].id);
      expect(canceled.said).not.toMatch(/omar/iu);
    }
  });

  it("corrects their own contact and nobody else's, which reads as one that does not exist", async () => {
    const correct = (id: string) => () => ({ id, expectedRevision: 1, name: "New Name" });
    const own = await ask(DANA, "update_contact", correct("contact-1"));
    expect(own.contacts.map(({ name }) => name)).toEqual(["New Name", "Omar Haddad"]);
    const other = await ask(DANA, "update_contact", correct("contact-2"));
    expect(other.contacts.map(({ name }) => name)).toEqual(["Dana Reyes", "Omar Haddad"]);
    const missing = await ask(DANA, "update_contact", correct("contact-9"));
    expect(other.said).toContain("Unknown contact contact-2.");
    expect(missing.said).toContain("Unknown contact contact-9.");
  });

  it("is told the same of another customer's contact or booking as of none, before anyone is asked", async () => {
    const start = "2030-01-16T09:00:00Z";
    const mail = { channel: "email", text: "Hello", messengerId: "test-mail" };
    const calls = [
      ["book_appointment", (id: string) => ({ start, customer: "Wrong Name", contactId: id })],
      ["send_message", (id: string) => ({ ...mail, contactId: id, to: "omar@example.com" })],
      ["update_contact", (id: string) => ({ id, expectedRevision: 1, name: "New" })],
    ] as const;
    for (const [tool, args] of calls) {
      const other = await ask(DANA, tool, () => args("contact-2") as never);
      const missing = await ask(DANA, tool, () => args("contact-9") as never);
      const content = (said: string) => JSON.stringify(JSON.parse(said).content);
      expect(content(other.said).replaceAll("contact-2", "contact-9"), tool).toBe(
        content(missing.said),
      );
      expect(other.said, tool).toContain("Unknown contact contact-2.");
      expect(other.asked, tool).toEqual([]);
    }
    const booking = await ask(DANA, "cancel_appointment", ({ omar }) => ({ id: omar }));
    expect(booking.asked).toEqual([]);
  });

  it("books and writes to their own contact as before", async () => {
    const booked = await ask(DANA, "book_appointment", () => ({
      start: "2030-01-16T09:00:00Z",
      customer: "Dana Reyes",
      contactId: "contact-1",
    }));
    expect(booked.bookings).toHaveLength(4);
  });

  it("is not told that a detail they give is on another customer's contact", async () => {
    for (const [tool, args] of [
      ["create_contact", { name: "Eve", email: "omar@example.com" }],
      ["create_contact", { name: "Eve", phone: "+14155550102" }],
      ["update_contact", { id: "contact-1", expectedRevision: 1, email: "omar@example.com" }],
    ] as const) {
      const { said, contacts } = await ask(DANA, tool, () => args as never);
      expect(said, tool).not.toMatch(/contact-2|already used/u);
      expect(said, tool).toContain("Nothing was saved");
      expect(contacts, tool).toHaveLength(2);
    }
    const staff = await ask(from("internal", "eileen-hart"), "create_contact", () => ({
      name: "Eve",
      email: "omar@example.com",
    }));
    expect(staff.said).toContain("already used by contact-2");
  });

  it("still books a free slot, once a person approves", async () => {
    const { bookings } = await ask(STRANGER, "book_appointment", () => ({
      start: "2030-01-16T09:00:00Z",
      customer: "New Customer",
    }));
    expect(bookings).toHaveLength(4);
  });
});

describe("everybody else at the Front Desk", () => {
  it("shows a colleague every contact and booking, as with no resolver", async () => {
    for (const sender of [from("internal", "eileen-hart"), undefined]) {
      expect((await ask(sender, "list_contacts", none)).said).toMatch(/dana@.*omar@/u);
      const { said, dana, omar, unlinked } = await ask(sender, "list_bookings", none);
      for (const { id } of [dana, omar, unlinked]) expect(said).toContain(id);
    }
  });

  it("shows nothing to a sender the office does not know, and asks nobody", async () => {
    for (const sender of [from("internal", "nobody"), async () => undefined]) {
      for (const tool of ["list_contacts", "list_bookings", "cancel_appointment"]) {
        const { said, asked, bookings } = await ask(sender, tool, ({ omar }) =>
          tool === "cancel_appointment" ? { id: omar } : none(),
        );
        expect(said, tool).toContain("Not shown: the office does not know who is asking");
        expect(said, tool).not.toMatch(/dana|omar/iu);
        expect(asked, tool).toEqual([]);
        expect(bookings, tool).toHaveLength(3);
      }
    }
    // The open calendar is nobody's record.
    const free = await ask(
      async () => undefined,
      "check_schedule",
      () => ({ date: "2030-01-15" }),
    );
    expect(free.said).not.toContain("Not shown");
  });

  it("changes any booking or contact as before", async () => {
    const canceled = await ask(
      from("internal", "eileen-hart"),
      "cancel_appointment",
      ({ omar }) => ({
        id: omar,
      }),
    );
    expect(canceled.bookings.map(({ id }) => id)).not.toContain(canceled.omar.id);
    const { contacts } = await ask(from("internal", "eileen-hart"), "update_contact", () => ({
      id: "contact-2",
      expectedRevision: 1,
      name: "New Name",
    }));
    expect(contacts[1]?.name).toBe("New Name");
  });

  it("gets no answer when the host cannot say who is asking", async () => {
    const broken: SenderResolver = async () => {
      throw new Error("board unreadable");
    };
    for (const tool of ["list_contacts", "list_bookings"]) {
      expect((await ask(broken, tool, none)).said).not.toMatch(/dana|omar/iu);
    }
    const { bookings } = await ask(broken, "cancel_appointment", ({ omar }) => ({ id: omar }));
    expect(bookings).toHaveLength(3);
  });
});
