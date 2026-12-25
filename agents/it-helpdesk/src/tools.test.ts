/**
 * One block per tool, against `fakeItDesk` and the company facts generated into this package, through
 * the registrations the factory builds and with the durable call identity Pi Durable hands to
 * `execute`. No network, no model.
 */

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ToolRegistration } from "@earendil-works/pi-durable";
import {
  APPROVED_FACTS_ARG,
  AskerMayKnowError,
  type RecordScope,
  type VerifiedSender,
} from "@officehum/sdk";
import { describe, expect, it } from "vitest";
import { itApprover, loadCompanyFacts, personLabel } from "./company.js";
import { DEMO_NOW, type DeskRefusal, fakeItDesk, type ItDesk } from "./desk.js";
import { adminResetGuard, HINTS, type ItHelpdeskToolset, itHelpdeskTools } from "./tools.js";

const company = loadCompanyFacts();
const approver = personLabel(itApprover(company));

/** A call as the harness hands it to a tool; `scope` is what the SDK's check said of its asker. */
const call = (callId: string, scope?: RecordScope) =>
  ({
    conversationId: "conversation-1",
    taskId: "task-1",
    callId,
    memo: async () => scope,
  }) as never;
const staff = (id: string): VerifiedSender => ({
  origin: "internal",
  channel: "chat",
  contact: id,
});
const NOAH = staff("noah-kim");
const PRIYA = staff("priya-raman");
const DANA = staff("dana-whitfield");

/** What the SDK says of a colleague who is on no list, and of one who is on `list`. */
const only = (id: string): RecordScope => ({
  listed: false,
  open: [],
  person: { id, owner: false, departments: [], responsibilities: [] },
});
const on = (id: string, list: string): RecordScope => ({ ...only(id), open: [list] });

/** The tools, asked by `sender`; `null` is a host that knows nobody. */
const tools = (desk: ItDesk | undefined, sender: VerifiedSender | null = NOAH): ItHelpdeskToolset =>
  itHelpdeskTools({ desk, company, sender: async () => sender ?? undefined });
const desk = (): ItDesk => fakeItDesk({ company, now: () => new Date(DEMO_NOW) });

async function run(
  tool: ToolRegistration,
  args: Record<string, unknown>,
  callId = "c1",
  scope?: RecordScope,
) {
  return tool.execute(args as never, call(callId, scope), BACKGROUND_CONTEXT);
}
/** The short answer someone off the list reads instead, left beside the result by `briefly`. */
const brief = (result: unknown): string => String(details(result).officehumBrief);
function text(result: { output?: readonly unknown[] }): string {
  return (result.output ?? []).map((block) => (block as { text?: string }).text ?? "").join("\n");
}
function details(result: unknown): Record<string, unknown> {
  return (result as { details?: Record<string, unknown> }).details ?? {};
}
function isError(result: unknown): boolean {
  return (result as { isError?: boolean }).isError === true;
}
const identity = { conversationId: "conversation-1", taskId: "task-1" };

/** Every contact detail on the company record, which no tool may ever print. */
const CONTACTS = (company.people as unknown as { email: string; phone: string }[]).flatMap(
  (worker) => [worker.email, worker.phone],
);

describe("refusal hints", () => {
  it("has a next step for every refusal code the desk can give", () => {
    const codes: DeskRefusal[] = [
      "unknown_sender",
      "not_staff",
      "someone_else",
      "not_found",
      "ambiguous",
      "invalid",
      "privileged",
      "no_access",
      "disabled",
      "already_member",
      "already_disabled",
      "exists",
      "changed",
      "closed",
      "assigned",
      "retired",
      "not_assigned",
    ];
    const hints = HINTS(company);
    expect(Object.keys(hints).sort()).toEqual([...codes].sort());
    for (const code of codes) expect(hints[code].trim().length, code).toBeGreaterThan(10);
    expect(hints.privileged).toContain(approver);
  });
});

describe("list_my_access", () => {
  it("gives the sender their own groups and no contact detail", async () => {
    const result = await run(tools(desk()).listMyAccess, {});
    expect(isError(result)).toBe(false);
    expect(text(result)).toContain("Noah Kim (the sender)");
    expect(text(result)).toContain("Staff email");
    for (const contact of CONTACTS) expect(text(result)).not.toContain(contact);
  });

  it("refuses someone else's account and an unknown sender, sharing nothing", async () => {
    const other = await run(tools(desk()).listMyAccess, { person: "Priya Raman" });
    expect(details(other)).toMatchObject({ code: "someone_else" });
    expect(text(other)).not.toContain("Scheduling");
    const nobody = await run(tools(desk(), null).listMyAccess, {});
    expect(details(nobody)).toMatchObject({ code: "unknown_sender" });
    expect(text(nobody)).toContain("Nothing was read, sent or changed");
  });
});

/** Tickets, equipment and access are a person's own, or everyone's for the people on the list. */
describe("a colleague off the lists", () => {
  const MARCUS = only("marcus-oyelaran");
  const NOAH_ONLY = only("noah-kim");

  it("sees the tickets they reported, and acts on no other", async () => {
    const it = desk();
    const toolset = tools(it);
    const own = await run(toolset.listTickets, {}, "l1", NOAH_ONLY);
    expect(details(own)).toMatchObject({ found: true, tickets: [{ id: "T-1003" }] });
    expect(text(own)).not.toContain("T-1001");
    const none = await run(toolset.listTickets, { ticketId: "T-1003" }, "l2", MARCUS);
    expect(details(none)).toEqual({ found: false, tickets: [] });
    expect(text(none)).not.toContain("T-1003");

    // The same words for a ticket that is someone else's and one that does not exist.
    for (const [tool, rest] of [
      [toolset.escalateTicket, { notes: "x" }],
      [toolset.resolveTicket, { outcome: "x", reporterConfirmed: true }],
    ] as const) {
      const said = async (ticketId: string) =>
        text(await run(tool, { ticketId, ...rest }, ticketId, MARCUS)).replace(ticketId, "?");
      expect(await said("T-1002")).toBe(await said("T-9999"));
    }
    expect((await it.listTickets({ ticketId: "T-1002" }))[0]?.status).toBe("open");
    const closed = await run(
      toolset.resolveTicket,
      { ticketId: "T-1003", outcome: "Fixed", reporterConfirmed: true },
      "c",
      NOAH_ONLY,
    );
    expect(text(closed)).toContain("Closed T-1003");
  });

  it("sees a security ticket only when they reported it or keep security concerns", async () => {
    const it = desk();
    const toolset = tools(it);
    await run(
      toolset.logTicket,
      { category: "security", impact: "one_person_can_work", description: "Odd sign-in" },
      "s",
      NOAH_ONLY,
    );
    const seen = async (scope: RecordScope) =>
      (details(await run(toolset.listTickets, {}, "l", scope)).tickets as { id: string }[]).map(
        ({ id }) => id,
      );
    expect(await seen(on("ada", "it_records"))).toEqual(["T-1001", "T-1002", "T-1003"]);
    expect(await seen(on("ada", "security_concerns"))).toEqual(["T-1004"]);
    expect(await seen(NOAH_ONLY)).toEqual(["T-1003", "T-1004"]);
  });

  it("sees what they hold and what is in stock, and not who has the rest", async () => {
    const it = desk();
    await it.returnAsset({ tag: "LT-202", condition: "Good" }, { requestId: "back" });
    const toolset = tools(it);
    const shown = await run(toolset.listAssets, {}, "a", NOAH_ONLY);
    expect((details(shown).assets as { tag: string }[]).map(({ tag }) => tag)).toEqual([
      "LT-202",
      "LT-203",
      "LT-204",
      "LT-205",
      "PH-302",
    ]);
    // The note on returned equipment names who had it.
    expect(text(shown)).not.toContain("Returned");
    expect(text(shown)).not.toContain("Dana Whitfield");

    const said = async (args: Record<string, unknown>) =>
      text(await run(toolset.listAssets, args, "b", NOAH_ONLY));
    expect(await said({ person: "Dana Whitfield" })).toBe(await said({ person: "Nobody Atall" }));
    expect(await said({ tag: "LT-201" })).toBe(await said({ tag: "LT-999" }));
  });

  it("asks for their own access, and for nobody else's", async () => {
    const it = desk();
    const toolset = tools(it);
    const facts = (person: string, groupId = "accounting-billing") =>
      toolset.accessFacts({ person, groupId, reason: "x" }, BACKGROUND_CONTEXT, {
        ...identity,
        scope: NOAH_ONLY,
      });
    expect((await facts("Noah Kim")).summary).toContain("Add Noah Kim to Accounting, billing");
    const refusal = async (person: string, groupId?: string) => {
      const error = await facts(person, groupId).then(
        () => undefined,
        (caught: unknown) => caught,
      );
      expect(error).toBeInstanceOf(AskerMayKnowError);
      return (error as Error).message;
    };
    // The same words whether they hold the group already, do not, or do not exist.
    const theirs = await refusal("Priya Raman");
    expect(theirs).toContain("not the sender's own access");
    expect(await refusal("Priya Raman", "staff-email")).toBe(theirs);
    expect(await refusal("Nobody Atall")).toBe(theirs);
    // Which groups carry administrator rights is everyday company information.
    expect(await refusal("Priya Raman", "email-admins")).toContain(approver);

    const args = { person: "Priya Raman", groupId: "accounting-billing", reason: "x" };
    const approved = { [APPROVED_FACTS_ARG]: await it.accessFacts(args) };
    const result = await run(toolset.requestAccess, { ...args, ...approved }, "g", NOAH_ONLY);
    expect(details(result)).toMatchObject({ code: "someone_else" });
    await expect(it.accessFacts(args)).resolves.toBeDefined();
  });

  it("is refused an account that is not theirs, whatever the desk answers", async () => {
    const it = desk();
    const wrong: ItDesk = { ...it, myAccess: async () => it.myAccess({ from: PRIYA }) };
    const toolset = tools(wrong);
    for (const [tool, args] of [
      [toolset.listMyAccess, {}],
      [toolset.sendPasswordReset, { systemId: "email" }],
    ] as const) {
      const result = await run(tool, args, "w", NOAH_ONLY);
      expect(details(result)).toMatchObject({ code: "someone_else" });
      expect(text(result)).not.toContain("Priya");
    }
    expect(await it.resetsSent()).toEqual([]);
  });

  it("may ask for a joiner, a leaver and equipment, with an answer that names no group and no holder", async () => {
    const it = desk();
    const toolset = tools(it, PRIYA);
    const setup = { name: "Lena Brooks", job: "Office assistant", startDate: "2026-11-16" };
    const joined = await run(toolset.requestAccountSetup, {
      ...setup,
      [APPROVED_FACTS_ARG]: await it.setupFacts(setup),
    });
    expect(brief(joined)).toContain("Approved and set up: an account for Lena Brooks");
    expect(brief(joined)).not.toContain("Staff email");
    const again = await run(
      toolset.requestAccountSetup,
      { ...setup, [APPROVED_FACTS_ARG]: {} },
      "again",
    );
    expect(brief(again)).toBe(
      `Not done. No account was set up. Next: say so, and that ${approver} can say why.`,
    );

    const taken = await run(toolset.assignAsset, { tag: "LT-201", person: "Lena Brooks" }, "a1");
    expect(brief(taken)).toContain("LT-201 is not free to give out");
    expect(brief(taken)).not.toContain("assigned to");
    const given = await run(toolset.assignAsset, { tag: "LT-204", person: "Lena Brooks" }, "a2");
    expect(brief(given)).toContain("Assigned LT-204");
    const back = await run(toolset.returnAsset, { tag: "LT-203", condition: "Good" }, "r");
    expect(brief(back)).toContain("Returned LT-203");
    expect(brief(back)).not.toContain("Noah");

    const leaver = { person: "Tom Becker", reason: "Last day Friday" };
    const left = await run(toolset.requestAccountDisable, {
      ...leaver,
      [APPROVED_FACTS_ARG]: await it.disableFacts(leaver),
    });
    expect(brief(left)).toContain("Tom Becker's account no longer signs in");
    expect(brief(left)).not.toMatch(/LT-|PH-/);
  });
});

describe("the administrator reset guard", () => {
  type BeforeTool = (
    call: { name: string; arguments: object },
    api: { conversationId: unknown; taskId: unknown },
  ) => Promise<unknown>;
  const beforeTool = (people: ItDesk | undefined, sender: VerifiedSender | null): BeforeTool =>
    (
      adminResetGuard(people, company, async () => sender ?? undefined) as unknown as {
        handlers: { beforeTool: BeforeTool };
      }
    ).handlers.beforeTool;
  const API = { conversationId: "conversation-1", taskId: "task-1" };
  const reset = { name: "send_password_reset", arguments: { systemId: "email" } };

  it("blocks an administrator's reset, naming who decides, the same on a replay and after a restart", async () => {
    const people = desk();
    const first = (await beforeTool(people, DANA)(reset, API)) as { block: string };
    expect(first.block).toContain("holds administrator rights");
    expect(first.block).toContain("Nothing was sent.");
    expect(first.block).toContain("decides how it is reset, in person");
    // It reads the account and writes nothing: a replay, or a freshly built guard after a restart,
    // refuses the same way, and no reset is on the desk.
    const guard = beforeTool(people, DANA);
    expect(await guard(reset, API)).toEqual(first);
    expect(await guard(reset, API)).toEqual(first);
    expect(await people.resetsSent()).toEqual([]);
  });

  it("refuses with the desk's own words when the account cannot be read for this sender", async () => {
    const unknown = (await beforeTool(desk(), null)(reset, API)) as { block: string };
    expect(unknown.block).toContain("nothing was read, sent or changed");
    const someoneElse = (await beforeTool(desk(), NOAH)(
      { name: "send_password_reset", arguments: { systemId: "email", person: "Dana Whitfield" } },
      API,
    )) as { block: string };
    expect(someoneElse.block).toContain("each person asks about their own account");
  });

  it("lets an ordinary account's reset, other tools and a missing desk through", async () => {
    expect(await beforeTool(desk(), NOAH)(reset, API)).toBeUndefined();
    expect(
      await beforeTool(desk(), DANA)({ name: "list_my_access", arguments: {} }, API),
    ).toBeUndefined();
    expect(await beforeTool(undefined, DANA)(reset, API)).toBeUndefined();
  });

  it("blocks the reset when the account cannot be read at all", async () => {
    const broken: ItDesk = {
      ...desk(),
      myAccess: async () => {
        throw new Error("directory down");
      },
    };
    expect(await beforeTool(broken, NOAH)(reset, API)).toMatchObject({
      block: expect.stringContaining("could not be read"),
    });
  });
});

describe("send_password_reset", () => {
  it("sends to the address on file with a notice, prints no address or secret, and replays once", async () => {
    const it = desk();
    const toolset = tools(it);
    const result = await run(toolset.sendPasswordReset, { systemId: "email" }, "reset");
    expect(isError(result)).toBe(false);
    expect(text(result)).toContain("the address on file");
    expect(text(result)).toContain("notice");
    expect(text(result)).toContain("Nothing secret");
    for (const contact of CONTACTS) expect(text(result)).not.toContain(contact);
    const again = await run(toolset.sendPasswordReset, { systemId: "email" }, "reset");
    expect(text(again)).toBe(text(result));
    expect(await it.resetsSent()).toHaveLength(1);
  });

  it("refuses someone else's account and a privileged one, naming who decides", async () => {
    const other = await run(tools(desk()).sendPasswordReset, {
      systemId: "email",
      person: "Diego Ramirez",
    });
    expect(details(other)).toMatchObject({ code: "someone_else" });
    expect(text(other)).toContain("someone else's account");
    const admin = await run(tools(desk(), DANA).sendPasswordReset, { systemId: "email" });
    expect(details(admin)).toMatchObject({ code: "privileged" });
    expect(text(admin)).toContain(approver);
  });
});

describe("log_ticket, escalate_ticket and resolve_ticket", () => {
  it("takes no priority: the desk sets it from the category and impact", async () => {
    const toolset = tools(desk());
    const properties = (toolset.logTicket.parameters as { properties: Record<string, unknown> })
      .properties;
    expect(Object.keys(properties).sort()).toEqual(["category", "description", "impact"]);
    const result = await run(toolset.logTicket, {
      category: "security",
      impact: "one_person_can_work",
      description: "Odd sign-in alert",
    });
    expect(text(result)).toContain("Logged T-1004");
    expect(text(result)).toContain("priority high");
    expect(details(result)).toMatchObject({ priority: "high", reporterName: "Noah Kim" });
  });

  it("escalates to the system owner and says who has it", async () => {
    const result = await run(tools(desk()).escalateTicket, {
      ticketId: "T-1002",
      systemId: "accounting",
      notes: "Reinstalled; still closes",
    });
    expect(text(result)).toContain("Escalated T-1002 to Eileen Hart, Finance and Billing");
  });

  it("closes a confirmed fix and keeps an unconfirmed one waiting for the reporter", async () => {
    const it = desk();
    const waiting = await run(
      tools(it).resolveTicket,
      { ticketId: "T-1001", outcome: "Cleared the jam", reporterConfirmed: false },
      "r1",
    );
    expect(text(waiting)).toContain("waits for");
    expect(text(waiting)).not.toContain("Closed");
    const closed = await run(
      tools(it).resolveTicket,
      { ticketId: "T-1001", outcome: "Cleared the jam", reporterConfirmed: true },
      "r2",
    );
    expect(text(closed)).toContain("Closed T-1001");
    const again = await run(
      tools(it).resolveTicket,
      { ticketId: "T-1001", outcome: "x", reporterConfirmed: true },
      "r3",
    );
    expect(details(again)).toMatchObject({ code: "closed" });
  });
});

describe("request_access", () => {
  it("is refused before anyone is asked for a privileged group, naming who decides", async () => {
    const toolset = tools(desk(), PRIYA);
    await expect(
      toolset.accessFacts(
        { person: "Priya Raman", groupId: "email-admins", reason: "x" },
        BACKGROUND_CONTEXT,
        identity,
      ),
    ).rejects.toThrow(approver);
  });

  it("shows the person deciding the group, its system and owner", async () => {
    const facts = await tools(desk(), PRIYA).accessFacts(
      { person: "Noah Kim", groupId: "accounting-billing", reason: "Covering invoices" },
      BACKGROUND_CONTEXT,
      identity,
    );
    expect(facts.summary).toBe(
      "Add Noah Kim to Accounting, billing (Accounting, owned by Eileen Hart, Finance and Billing). Reason: Covering invoices",
    );
  });

  it("grants nothing without approved facts, and exactly the approved grant with them", async () => {
    const it = desk();
    const toolset = tools(it, PRIYA);
    const args = { person: "Noah Kim", groupId: "accounting-billing", reason: "Covering invoices" };
    const bare = await run(toolset.requestAccess, args);
    expect(details(bare)).toMatchObject({ code: "not_approved" });
    expect(text(bare)).toContain("Nothing was granted");
    const facts = await toolset.accessFacts(args, BACKGROUND_CONTEXT, identity);
    const granted = await run(
      toolset.requestAccess,
      { ...args, [APPROVED_FACTS_ARG]: facts.facts },
      "g",
    );
    expect(text(granted)).toContain("Approved and granted: Noah Kim now has Accounting, billing");
    const own = await it.myAccess({ from: NOAH });
    expect(own.groups.map((group) => group.id)).toContain("accounting-billing");
  });
});

describe("request_sign_in_method_change", () => {
  it("reads the sender's own account, refuses another's, and changes nothing unapproved", async () => {
    const toolset = tools(desk());
    const facts = await toolset.signInChangeFacts(
      { reason: "New phone" },
      BACKGROUND_CONTEXT,
      identity,
    );
    expect(facts.summary).toContain("Noah Kim");
    await expect(
      toolset.signInChangeFacts(
        { reason: "New phone", person: "Priya Raman" },
        BACKGROUND_CONTEXT,
        identity,
      ),
    ).rejects.toThrow("someone else's account");
    const bare = await run(toolset.requestSignInMethodChange, { reason: "New phone" });
    expect(details(bare)).toMatchObject({ code: "not_approved" });
    const done = await run(
      toolset.requestSignInMethodChange,
      { reason: "New phone", [APPROVED_FACTS_ARG]: facts.facts },
      "s",
    );
    expect(text(done)).toContain("Approved");
    expect(text(done)).toContain("in person");
    expect(text(done)).not.toMatch(/\b\d{6}\b/);
  });
});

describe("request_account_setup and request_account_disable", () => {
  it("sets up a joiner only once approved, with no password in the receipt", async () => {
    const toolset = tools(desk(), PRIYA);
    const args = { name: "Lena Brooks", job: "Office assistant", startDate: "2026-11-16" };
    expect(details(await run(toolset.requestAccountSetup, args))).toMatchObject({
      code: "not_approved",
    });
    const facts = await toolset.setupFacts(args, BACKGROUND_CONTEXT, identity);
    expect(facts.summary).toContain("Lena Brooks");
    const done = await run(
      toolset.requestAccountSetup,
      { ...args, [APPROVED_FACTS_ARG]: facts.facts },
      "j",
    );
    expect(text(done)).toContain("Approved and set up: an account for Lena Brooks");
    expect(text(done)).toContain("never by email");
  });

  it("disables a leaver only once approved, and lists the equipment to collect", async () => {
    const toolset = tools(desk(), PRIYA);
    const args = { person: "Noah Kim", reason: "Last day Friday" };
    expect(details(await run(toolset.requestAccountDisable, args))).toMatchObject({
      code: "not_approved",
    });
    const facts = await toolset.disableFacts(args, BACKGROUND_CONTEXT, identity);
    const done = await run(
      toolset.requestAccountDisable,
      { ...args, [APPROVED_FACTS_ARG]: facts.facts },
      "d",
    );
    expect(text(done)).toContain("Approved and disabled: Noah Kim's account");
    expect(text(done)).toContain("LT-203");
    expect(text(done)).toContain(approver);
  });
});

describe("assets", () => {
  it("refuses an asset already assigned and points to return_asset", async () => {
    const result = await run(tools(desk(), PRIYA).assignAsset, {
      tag: "LT-201",
      person: "Noah Kim",
    });
    expect(details(result)).toMatchObject({ code: "assigned" });
    expect(text(result)).toContain("return_asset");
  });

  it("assigns, returns and lists", async () => {
    const toolset = tools(desk(), PRIYA);
    const given = await run(toolset.assignAsset, { tag: "LT-204", person: "Noah Kim" }, "a");
    expect(text(given)).toContain("Assigned LT-204 (14-inch laptop) to Noah Kim");
    const back = await run(toolset.returnAsset, { tag: "LT-204", condition: "Good" }, "b");
    expect(text(back)).toContain("Returned LT-204");
    const listed = await run(toolset.listAssets, { status: "in_stock" }, "c");
    expect(text(listed)).toContain("LT-204");
  });

  // `it.onboarding`'s completion check (officehum.json): the board runs list_assets with only the
  // joiner's name from the ticket, so it must find nothing before the work and the equipment after.
  it("finds nothing for a joiner before onboarding, and their equipment once it is assigned", async () => {
    const it = desk();
    const toolset = tools(it, PRIYA);
    const check = { person: "Lena Brooks" };
    // Checked as whoever asked for the onboarding, who is not usually on the list.
    const asked = only("jules-okafor");
    expect(details(await run(toolset.listAssets, check, "before"))).toMatchObject({ found: false });
    expect(details(await run(toolset.listAssets, check, "before", asked))).toMatchObject({
      found: false,
    });

    const setup = { name: "Lena Brooks", job: "Office assistant", startDate: "2026-11-16" };
    const facts = await toolset.setupFacts(setup, BACKGROUND_CONTEXT, identity);
    await run(toolset.requestAccountSetup, { ...setup, [APPROVED_FACTS_ARG]: facts.facts }, "j");
    expect(details(await run(toolset.listAssets, check, "account"))).toMatchObject({
      found: false,
    });

    await run(toolset.assignAsset, { tag: "LT-204", person: "Lena Brooks" }, "a");
    const after = details(await run(toolset.listAssets, check, "after"));
    expect(after).toMatchObject({ found: true, assets: [{ tag: "LT-204" }] });
    const short = await run(toolset.listAssets, check, "after", asked);
    expect(details(short)).toEqual({ found: true, assets: [] });
    expect(text(short)).not.toContain("LT-204");
  });
});

describe("report_security_concern", () => {
  it("hands the report to the person who decides IT and blames nobody", async () => {
    const result = await run(tools(desk()).reportSecurityConcern, {
      kind: "phishing",
      description: "Email asking to confirm a password",
    });
    expect(text(result)).toContain(`Reported SEC-1 (phishing) to ${approver}`);
    expect(text(result)).toContain("Nothing was changed");
  });
});

describe("read_company", () => {
  it("names who decides IT, each system's owner and which groups carry administrator rights, with no contacts", async () => {
    const it = await run(tools(undefined).readCompany, { section: "it" });
    expect(text(it)).toContain(
      `Access, administrator rights, leavers' data and security: ${approver}`,
    );
    expect(text(it)).toContain("Email administrators (email) — administrator rights");
    expect(text(it)).toContain("Accounting — owner Eileen Hart, Finance and Billing");
    const people = await run(tools(undefined).readCompany, { section: "people" });
    for (const contact of CONTACTS) {
      expect(text(it)).not.toContain(contact);
      expect(text(people)).not.toContain(contact);
    }
  });
});

describe("no desk bound", () => {
  it("refuses every desk tool and says how to bind one", async () => {
    await expect(run(tools(undefined).listTickets, {})).rejects.toThrow("No IT desk is bound");
  });
});
