/**
 * What an outside sender reaches through the Sales tools: their own lead and quotes, and nobody
 * else's. Every tool is run over `fakeSalesDesk`, as the model calls it. No network, no model.
 */

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { SenderResolver } from "@officehum/sdk";
import { describe, expect, it } from "vitest";
import manifest from "../officehum.json" with { type: "json" };
import { loadCompanyFacts } from "./company.js";
import { fakeSalesDesk, type SalesDesk } from "./desk.js";
import { closedDealGuard, type SalesToolset, salesTools } from "./tools.js";

const company = loadCompanyFacts();
const NOW = new Date("2026-11-01T09:00:00.000Z");
const desk = (): SalesDesk => fakeSalesDesk({ now: () => NOW });

const from =
  (contact: string, origin: "internal" | "external" = "external"): SenderResolver =>
  async () => ({ origin, channel: "email", contact });

/** Nina at Bramble & Co: lead L-211, quote Q-3047. */
const NINA = from("Nina@brambleandco.example");
const STRANGER = from("someone@elsewhere.example");
/** A colleague's own address on an outside channel: it does not prove who typed it. */
const SPOOF = from(company.people[0]?.email ?? "");

const CALL = { conversationId: "conversation-1", taskId: "task-1", callId: "call-1" };

/** Every other client on the demonstration pipeline, by name, id and quote. */
const OTHERS = /L-2(?!11)\d\d|Harborview|Lloyd Center|Riverside|Cascadia|Q-30(?!47)\d\d/;

async function run(
  people: SalesDesk,
  sender: SenderResolver | undefined,
  tool: keyof SalesToolset,
  args: Record<string, unknown>,
): Promise<string> {
  const set = salesTools({
    desk: people,
    company,
    limits: () => ({ quote_limit_cents: 500000 }),
    ...(sender === undefined ? {} : { sender }),
  });
  const { execute } = set[tool] as unknown as {
    execute: (a: object, c: object, x: unknown) => Promise<{ output?: { text?: string }[] }>;
  };
  const result = await execute(args, CALL, BACKGROUND_CONTEXT);
  return (result.output ?? []).map((block) => block.text ?? "").join("\n");
}

const LINES = [{ priceBookItemId: "restroom-sanitise", quantity: 2 }];

/** Each tool on another client's record. */
const ON_ANOTHERS = [
  ["getQuote", { quoteId: "Q-3052" }],
  ["getQuote", { client: "L-207" }],
  ["getQuote", { client: "Cascadia Legal Group" }],
  ["createQuote", { leadId: "L-207", lines: LINES }],
  ["logActivity", { leadId: "L-207", kind: "note", summary: "Called." }],
  ["updateLeadStage", { leadId: "L-207", stage: "lost", reason: "They said so." }],
  ["recordQuoteOutcome", { quoteId: "Q-3052", outcome: "sent" }],
  ["scheduleFollowUp", { leadId: "L-207", on: "2026-11-05", what: "Call." }],
] as const;

describe("a client writing from outside the office", () => {
  it("lists their own lead only, whatever they search for", async () => {
    const all = await run(desk(), NINA, "listLeads", {});
    expect(all).toContain("Leads (1):");
    expect(all).toContain("Bramble & Co");
    expect(all).not.toMatch(OTHERS);
    expect(await run(desk(), NINA, "listLeads", { query: "Cascadia" })).not.toMatch(OTHERS);
  });

  it("reads their own quote, by its number or their name", async () => {
    expect(await run(desk(), NINA, "getQuote", { quoteId: "Q-3047" })).toContain("$3,135.00");
    expect(await run(desk(), NINA, "getQuote", { client: "bramble & co" })).toContain("Q-3047");
  });

  it("is quoted, and their lead is kept up to date", async () => {
    const people = desk();
    expect(await run(people, NINA, "createQuote", { leadId: "L-211", lines: LINES })).toContain(
      "Created draft quote",
    );
    expect(
      await run(people, NINA, "logActivity", { leadId: "L-211", kind: "email", summary: "Hi" }),
    ).toContain("on lead L-211");
  });

  it("is not shown the office's own notes on them, or what their lead is thought to be worth", async () => {
    const [lead] = (await desk().listLeads()).filter(({ id }) => id === "L-211");
    const said = await run(desk(), NINA, "listLeads", {});
    expect(said).toContain("L-211");
    expect(said).not.toContain(lead?.notes);
    expect(said).not.toContain("a year");
  });

  it("is told no price of a quote a person has not approved", async () => {
    const people = desk();
    const created = await run(people, NINA, "createQuote", {
      leadId: "L-211",
      lines: LINES,
      discountPercent: 10,
    });
    const id = /Q-\d+/.exec(created)?.[0] ?? "";
    const read = await run(people, NINA, "getQuote", { quoteId: id });
    const listed = await run(people, NINA, "getQuote", { client: "L-211" });
    for (const said of [created, read]) {
      expect(said).toContain(id);
      expect(said).toContain("person's approval");
      expect(said).not.toContain("$");
    }
    expect(created).toContain("request_quote_approval");
    const line = listed.split("\n").find((entry) => entry.includes(id));
    expect(line).toContain("approval");
    expect(line).not.toContain("$");
    // The person who approves it still sees all of it, and staff read it as before.
    expect(await run(people, undefined, "getQuote", { quoteId: id })).toContain("$");
    const set = salesTools({ desk: people, company, limits: () => ({}), sender: NINA });
    const facts = await set.quoteApprovalFacts({ quoteId: id }, BACKGROUND_CONTEXT as never, CALL);
    expect(facts.summary).toContain("$");
  });

  it.each(ON_ANOTHERS)(
    "%s on another client's record reads and writes nothing",
    async (tool, args) => {
      const people = desk();
      const before = [await people.listLeads(), await people.pipelineReport()];
      const said = await run(people, NINA, tool, args);
      expect(said).toContain("on this sender's account");
      // The words they gave are theirs to read back; nothing else of the record may be there.
      const given = Object.values(args).map(String);
      expect(given.reduce((rest, value) => rest.replaceAll(value, ""), said)).not.toMatch(OTHERS);
      expect([await people.listLeads(), await people.pipelineReport()]).toEqual(before);
    },
  );

  it("says the same of another client's quote as of one that does not exist", async () => {
    const another = await run(desk(), NINA, "getQuote", { quoteId: "Q-3052" });
    const missing = await run(desk(), NINA, "getQuote", { quoteId: "Q-9999" });
    expect(another.replace("Q-3052", "Q-9999")).toBe(missing);
  });

  it("puts nobody else's quote to a person for approval", async () => {
    const people = desk();
    const set = salesTools({ desk: people, company, limits: () => ({}), sender: NINA });
    await expect(
      set.quoteApprovalFacts({ quoteId: "Q-3052" }, BACKGROUND_CONTEXT as never, CALL),
    ).rejects.toThrow("on this sender's account");
  });
});

describe("an outside sender who is no client's contact", () => {
  it.each([
    ["a stranger", STRANGER],
    ["a colleague's address from outside", SPOOF],
  ])("%s is shown no lead and no quote", async (_who, sender) => {
    for (const [tool, args] of [["listLeads", {}], ...ON_ANOTHERS] as const) {
      const said = await run(desk(), sender, tool, args);
      const given = Object.values(args).map(String);
      expect(
        given.reduce((rest, value) => rest.replaceAll(value, ""), said),
        tool,
      ).not.toMatch(/L-2\d\d|Bramble|Harborview|Lloyd Center|Riverside|Cascadia|Q-30\d\d/);
    }
  });

  it("may still ask what a service costs", async () => {
    expect(await run(desk(), STRANGER, "searchPriceBook", { query: "deep clean" })).toContain("$");
  });
});

describe("the pipeline report", () => {
  it("is given to no outside sender, a client included", async () => {
    for (const sender of [NINA, STRANGER, SPOOF]) {
      const said = await run(desk(), sender, "pipelineReport", {});
      expect(said).not.toMatch(/\$\d|\d leads?/);
    }
  });
});

describe("everybody else", () => {
  // The role's lists check a colleague and a sender nobody knows before a tool runs (`index.test.ts`).
  it("reaches the whole desk: a colleague, an unknown sender and a role with no resolver", async () => {
    for (const sender of [
      from(company.people[0]?.email ?? "", "internal"),
      async () => undefined,
      undefined,
    ]) {
      expect(await run(desk(), sender, "listLeads", {})).toContain("Leads (5):");
      expect(await run(desk(), sender, "getQuote", { quoteId: "Q-3052" })).toContain("Q-3052");
      expect(await run(desk(), sender, "pipelineReport", {})).toContain("Pipeline on");
    }
  });
});

describe("the closed deal guard, for an outside sender", () => {
  type BeforeTool = (call: object, api: object) => Promise<{ block: string } | undefined>;
  const guard = (people: SalesDesk, sender: SenderResolver): BeforeTool =>
    (closedDealGuard(people, sender) as unknown as { handlers: { beforeTool: BeforeTool } })
      .handlers.beforeTool;
  const move = (leadId: string) => ({
    name: "update_lead_stage",
    arguments: { leadId, stage: "qualified", reason: "Please." },
  });

  it("does not say that another client's deal is closed", async () => {
    const people = desk();
    await people.updateLeadStage(
      { leadId: "L-207", stage: "lost", reason: "Closed by a person." },
      { requestId: "close" },
    );
    const said = await guard(people, NINA)(move("L-207"), CALL);
    expect(said?.block ?? "").not.toMatch(/closed|Cascadia/);
    expect((await guard(people, STRANGER)(move("L-207"), CALL))?.block).not.toMatch(
      /closed|Cascadia/,
    );
  });

  it("still blocks the client's own closed deal", async () => {
    const people = desk();
    await people.updateLeadStage(
      { leadId: "L-211", stage: "lost", reason: "Closed by a person." },
      { requestId: "close" },
    );
    expect((await guard(people, NINA)(move("L-211"), CALL))?.block).toContain("is closed as lost");
  });
});

it("decides what an outside sender gets from every read tool the role ships", () => {
  const narrowed = ["list_leads", "get_quote", "pipeline_report"];
  // The company's own facts and its prices, which any client may ask for.
  const open = ["search_price_book", "read_company"];
  const reads = manifest.tools.filter((tool) => tool.replay === "safe").map((tool) => tool.name);
  expect(reads.toSorted()).toEqual([...narrowed, ...open].toSorted());
});
