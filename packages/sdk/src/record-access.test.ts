/**
 * Who a role shows its records to, end to end: a small role built by `defineRole`, on a real Pi Durable
 * harness with a scripted model. What matters is what the model's context and the saved results hold.
 */

import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import {
  createRegistry,
  defineExtension,
  defineTool,
  Harness,
  hook,
  type ToolHooks,
  ToolTask,
} from "@earendil-works/pi-durable";
import { MemoryStorage } from "@earendil-works/pi-durable/storage/memory";
import { obj, opt, str } from "@earendil-works/pi-schema";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  APPROVED_FACTS_ARG,
  type ApprovalFactsReader,
  type Approver,
  approvedFactsParameter,
} from "./approvals.js";
import type { AskerCompany, SenderPerson } from "./audience.js";
import type { SenderResolver, VerifiedSender } from "./company.js";
import type { AgentManifest } from "./manifest.js";
import { readCompanyTool } from "./read-company.js";
import {
  AskerMayKnowError,
  briefly,
  isTheirs,
  mayShow,
  type RecordScope,
  recordScope,
  recordsGiven,
} from "./record-access.js";
import { defineRole } from "./role.js";
import { callOnce, lastAnswer, removeTempDirs, scripted, tempDir } from "./test-helpers.js";
import { refusal, textResult } from "./tool-result.js";

const manifest = {
  schemaVersion: 1,
  id: "buyer",
  name: "Buyer",
  department: "supply-chain",
  role: "Buys supplies",
  defaultModel: { provider: "scripted", modelId: "scripted-1" },
  records: {
    prices: {
      label: "supplier prices",
      audience: { departments: ["supply-chain"], responsibilities: ["purchasing"] },
    },
    payslips: { label: "pay statements", audience: "own" },
  },
  tools: [
    { name: "list_prices", replay: "safe", shows: "prices" },
    { name: "list_stock", replay: "safe", shows: "office" },
    { name: "get_payslip", replay: "safe", shows: "payslips", own: true },
    { name: "correct_payslip", replay: "unsafe", shows: "payslips", own: true },
    { name: "price_check", replay: "safe", shows: ["payslips", "prices"], own: true },
    { name: "place_order", replay: "unsafe", shows: ["prices"], anyoneMayAsk: true },
    { name: "read_company", replay: "safe", shows: "office", sections: { suppliers: "prices" } },
  ],
  connectors: [],
  approvals: [
    { id: "any_order", tool: "place_order", description: "Any order" },
    { id: "own_payslip", tool: "correct_payslip", description: "A corrected payslip" },
  ],
  channels: [],
  accepts: [],
  skills: [],
  evals: "evals",
};

const parsed = manifest as unknown as AgentManifest;

const company: AskerCompany = {
  people: [
    { id: "dana", name: "Dana Whitfield", title: "Managing Director", department: "office" },
    { id: "rosa", name: "Rosa Martinez", title: "Supplies", department: "purchasing" },
    { id: "noah", name: "Noah Kim", title: "Coordinator", department: "office" },
  ],
};

const person = (id: string, over: Partial<SenderPerson> = {}): SenderPerson => ({
  id,
  owner: false,
  departments: [],
  responsibilities: [],
  ...over,
});
const inside = (who?: SenderPerson): VerifiedSender => ({
  origin: "internal",
  channel: "gateway",
  contact: who?.id ?? "gateway",
  ...(who === undefined ? {} : { person: who }),
});
const NOAH = person("noah", { departments: ["front-office"] });
const BUYER = person("bea", { departments: ["supply-chain"] });
const OWNER = person("dana", { owner: true });

const PRICE = "$812.40";
type Placed = () => ReturnType<typeof textResult> & object;

interface RoleParts {
  /** The overlay directories the business changes the role with. */
  readonly overlays?: readonly string[];
  readonly sender?: SenderResolver;
  readonly approve?: Approver;
  readonly facts?: ApprovalFactsReader;
  readonly ownFacts?: ApprovalFactsReader;
  readonly placed?: Placed;
}

function buyer(parts: RoleParts = {}) {
  const packageDir = tempDir("buyer", {
    "AGENTS.md": "# Buyer\n\nYou buy supplies.\n",
    "officehum.json": JSON.stringify(manifest),
  });
  const say = (name: string, text: string) =>
    defineTool({
      name,
      description: name,
      parameters: obj({}),
      replay: "safe",
      execute: async () => textResult(text),
    });
  return defineRole({
    packageDir,
    manifest,
    company,
    ...(parts.overlays === undefined ? {} : { overlays: parts.overlays }),
    approve: parts.approve ?? (async () => ({ approved: true })),
    ...(parts.sender === undefined ? {} : { sender: parts.sender }),
    approvalFacts: {
      ...(parts.facts === undefined ? {} : { any_order: parts.facts }),
      ...(parts.ownFacts === undefined ? {} : { own_payslip: parts.ownFacts }),
    },
    tools: [
      say("list_prices", `Liners cost ${PRICE}`),
      say("list_stock", "40 liners"),
      { ...say("correct_payslip", "Corrected"), replay: "unsafe" },
      defineTool({
        name: "get_payslip",
        description: "A payslip",
        parameters: obj({ of: str() }),
        replay: "safe",
        execute: async (args, api, context) => {
          const scope = await recordScope(api, context);
          return mayShow(scope, "payslips", { personId: args.of })
            ? textResult(`Payslip of ${args.of}`)
            : textResult("Only your own");
        },
      }),
      defineTool({
        name: "price_check",
        description: "Which lists the person asking is on",
        parameters: obj({}),
        replay: "safe",
        execute: async (_args, api, context) =>
          textResult(`open: ${(await recordScope(api, context))?.open.join(", ")};`),
      }),
      defineTool({
        name: "place_order",
        description: "Orders supplies",
        parameters: obj({
          item: opt(str()),
          [APPROVED_FACTS_ARG]: approvedFactsParameter(),
        }),
        replay: "unsafe",
        execute: async () => (parts.placed ?? (() => textResult(`Ordered at ${PRICE}`)))() as never,
      }),
      readCompanyTool({
        company,
        description: "The company record",
        sections: { hours: () => "Open weekdays", suppliers: () => `Liners cost ${PRICE}` },
      }),
    ],
  });
}

const harnesses: Harness[] = [];
afterEach(async () => {
  for (const harness of harnesses.splice(0)) await harness.close(BACKGROUND_CONTEXT);
  removeTempDirs();
});

/** Has the scripted model call one tool, and gives back its answer and everything it was given. */
async function ask(
  parts: RoleParts,
  tool: string,
  args: Record<string, string> = {},
  role = buyer(parts),
) {
  const model = scripted(callOnce(tool, args));
  const registry = createRegistry();
  // A host's own hook beside the role's, as an office reads what an agent was given.
  const given: string[] = [];
  const host = defineExtension({
    name: "host",
    hooks: [
      hook(ToolTask, {
        afterTool: async (call, result, api, context) => {
          given.push(...(await recordsGiven(parsed, call, result, api, context)));
          return undefined;
        },
      }),
    ],
  });
  for (const extension of [...role.extensions, host]) registry.install(extension);
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: model.models, registry },
    BACKGROUND_CONTEXT,
  );
  harnesses.push(harness);
  const root = await harness.root(BACKGROUND_CONTEXT, {
    agent: { ...role.agent, extensions: [...role.extensions, host], model: model.model },
  });
  const submission = await root.submit({ type: "input", content: "Go" }, BACKGROUND_CONTEXT);
  await submission.wait(BACKGROUND_CONTEXT);
  const { messages } = await root.context(BACKGROUND_CONTEXT);
  return { said: lastAnswer(messages), saved: JSON.stringify(messages), given };
}

const as =
  (sender: VerifiedSender | undefined): SenderResolver =>
  async () =>
    sender;

describe("a record with a list", () => {
  it("is shown to a colleague on the list, by department or responsibility, and to the owner", async () => {
    const holder = person("rosa", { responsibilities: ["purchasing"] });
    for (const who of [BUYER, holder, OWNER]) {
      const { said } = await ask({ sender: as(inside(who)) }, "list_prices");
      expect(said, who.id).toContain(PRICE);
    }
  });

  it("is refused to any other colleague, naming the records and who can help, and nothing else", async () => {
    const { said, saved } = await ask({ sender: as(inside(NOAH)) }, "list_prices");
    expect(said).toContain(
      "Not shown: supplier prices are not open to the person asking. Rosa Martinez can help. Say so, and nothing about what the records hold.",
    );
    expect(saved).not.toContain(PRICE);
  });

  it("is shown by the business's list in place of the role's, from the next call on", async () => {
    const overlay = tempDir("acme", {});
    const settings = (audiences: object) =>
      writeFileSync(join(overlay, "settings.json"), JSON.stringify({ audiences }));
    const asker = { now: NOAH };
    const parts = { sender: async () => inside(asker.now), overlays: [overlay] };
    const role = buyer(parts);
    const said = async (who: SenderPerson) => {
      asker.now = who;
      return (await ask(parts, "list_prices", {}, role)).said;
    };
    expect(await said(NOAH)).toContain("Not shown");
    settings({ prices: { people: ["noah"] } });
    expect(await said(NOAH)).toContain("Not shown");
    expect(role.reload()).toEqual([]);
    expect(await said(NOAH)).toContain(PRICE);
    expect(await said(BUYER)).toContain("Not shown");
    expect(await said(OWNER)).toContain(PRICE);
    settings({ prices: {} });
    role.reload();
    expect(await said(NOAH)).toContain("Not shown");
    expect(await said(OWNER)).toContain(PRICE);
  });

  it("is refused to a sender inside the office whom nobody knows", async () => {
    for (const sender of [undefined, inside()]) {
      const { said, saved } = await ask({ sender: as(sender) }, "list_prices");
      expect(said).toContain("the office does not know who is asking");
      expect(saved).not.toContain(PRICE);
    }
  });

  it("is decided for a person the channel proved, though their text is outside data", async () => {
    const chat = (who: SenderPerson): VerifiedSender => ({
      ...inside(who),
      origin: "external",
      channel: "teams",
    });
    expect((await ask({ sender: as(chat(BUYER)) }, "list_prices")).said).toContain(PRICE);
    expect((await ask({ sender: as(chat(NOAH)) }, "list_prices")).said).toContain("Not shown");
  });

  it("leaves an outside sender to the role's own guards, and checks nothing without a resolver", async () => {
    const outside: VerifiedSender = {
      origin: "external",
      channel: "email",
      contact: "a@b.example",
    };
    expect((await ask({ sender: as(outside) }, "list_prices")).said).toContain(PRICE);
    expect((await ask({}, "list_prices")).said).toContain(PRICE);
  });

  it("gets no answer when the host cannot say who is asking", async () => {
    const failing: SenderResolver = async () => {
      throw new Error("the board could not be read");
    };
    expect((await ask({ sender: failing }, "list_prices")).saved).not.toContain(PRICE);
  });

  it("knows a colleague by the company record for a host that names no person", async () => {
    const sender = (contact: string) =>
      as({ origin: "internal", channel: "chat", contact } as VerifiedSender);
    expect((await ask({ sender: sender("rosa") }, "list_prices")).said).toContain(PRICE);
    expect((await ask({ sender: sender("noah") }, "list_prices")).said).toContain("Not shown");
  });
});

it("asks nobody who is asking for an everyday record", async () => {
  const sender = vi.fn(as(undefined));
  expect((await ask({ sender }, "list_stock")).said).toContain("40 liners");
  expect(sender).not.toHaveBeenCalled();
});

it("tells a tool with own whose record it may show, the owner included", async () => {
  const payslip = async (who: SenderPerson, of: string) =>
    (await ask({ sender: as(inside(who)) }, "get_payslip", { of })).said;
  expect(await payslip(NOAH, "noah")).toContain("Payslip of noah");
  expect(await payslip(NOAH, "dana")).toContain("Only your own");
  expect(await payslip(OWNER, "noah")).toContain("Only your own");
});

describe("whose record it is", () => {
  const scope = (person: SenderPerson, open: readonly string[] = []): RecordScope => ({
    listed: false,
    open,
    person,
  });

  it("is theirs, or their crew's when the system names them its lead", () => {
    expect(isTheirs(scope(NOAH), { personId: "noah" })).toBe(true);
    expect(isTheirs(scope(NOAH), { personId: "dana", leadPersonId: "noah" })).toBe(true);
    expect(isTheirs(scope(NOAH), { personId: "dana", leadPersonId: "bea" })).toBe(false);
    // Nobody the system can name is nobody's, and nobody leads a crew it names no lead for.
    expect(isTheirs(scope(NOAH), { personId: null, leadPersonId: null })).toBe(false);
  });

  it("may be shown to the people on that kind's list, and not another's", () => {
    const danas = { personId: "dana" };
    expect(mayShow(scope(NOAH, ["prices"]), "prices", danas)).toBe(true);
    expect(mayShow(scope(NOAH, ["prices"]), "payslips", danas)).toBe(false);
    expect(mayShow(scope(NOAH, ["prices"]), "payslips", { personId: "noah" })).toBe(true);
  });

  it("is anyone's when nothing checked who is asking", () => {
    expect(mayShow(undefined, "payslips", { personId: "dana" })).toBe(true);
    expect(isTheirs(undefined, { personId: "dana" })).toBe(true);
  });

  it("is told apart by kind for a tool that shows two", async () => {
    const seen = async (who: SenderPerson) =>
      (await ask({ sender: as(inside(who)) }, "price_check")).said;
    expect(await seen(BUYER)).toContain("open: prices;");
    expect(await seen(NOAH)).toContain("open: ;");
  });
});

describe("a section of the company record that shows a record", () => {
  const read = (who: SenderPerson, section: string) =>
    ask({ sender: as(inside(who)) }, "read_company", { section });

  it("is for the people on that record's list, and marks what it gave", async () => {
    const buyer = await read(BUYER, "suppliers");
    expect(buyer.said).toContain(PRICE);
    expect(buyer.given).toEqual(["prices"]);
    const noah = await read(NOAH, "suppliers");
    expect(noah.said).toContain("supplier prices are not open to the person asking");
    expect(noah.saved).not.toContain(PRICE);
    expect(noah.given).toEqual([]);
  });

  it("leaves the other sections to everyone, unmarked", async () => {
    for (const who of [NOAH, BUYER]) {
      const { said, given } = await read(who, "hours");
      expect(said).toContain("Open weekdays");
      expect(given).toEqual([]);
    }
  });
});

describe("an action anyone may ask for", () => {
  const noah = as(inside(NOAH));

  it("is done, and its asker's agent is given the short answer and no figure", async () => {
    const placed = vi.fn<Placed>(() =>
      briefly(
        { ...textResult(`Ordered at ${PRICE}`), details: { total: PRICE } },
        "Ordered. Rosa Martinez has the details.",
      ),
    );
    const { said, saved } = await ask({ sender: noah, placed }, "place_order");
    expect(placed).toHaveBeenCalledOnce();
    expect(said).toBe("Tool said: Ordered. Rosa Martinez has the details.");
    expect(saved).not.toContain(PRICE);
  });

  it("keeps whether the short answer found anything, for the office's completion check", async () => {
    const found = (value: boolean, brief: boolean): Placed => {
      const full = {
        ...textResult(`Ordered at ${PRICE}`),
        details: { found: value, total: PRICE },
      };
      return () => (brief ? briefly(full, "Ordered.") : full);
    };
    for (const value of [true, false]) {
      const { saved } = await ask({ sender: noah, placed: found(value, true) }, "place_order");
      expect(saved).toContain(`"details":{"found":${value}}`);
      expect(saved).not.toContain(PRICE);
    }
    // A tool with no short answer has not said what may be known of it.
    const { saved } = await ask({ sender: noah, placed: found(true, false) }, "place_order");
    expect(saved).not.toContain('"found"');
  });

  it("answers someone on the list in full", async () => {
    const placed: Placed = () => briefly(textResult(`Ordered at ${PRICE}`), "Ordered.");
    const { said } = await ask({ sender: as(inside(BUYER)), placed }, "place_order");
    expect(said).toContain(PRICE);
  });

  it("says only whether it was done when the tool has no short answer, or fails", async () => {
    const done = await ask({ sender: noah }, "place_order");
    expect(done.said).toContain("Done. The details are not shown: supplier prices are not open");
    expect(done.saved).not.toContain(PRICE);
    const placed: Placed = () => refusal(`Over the limit at ${PRICE}`, { total: PRICE });
    const failed = await ask({ sender: noah, placed }, "place_order");
    expect(failed.said).toContain("Not done. The details are not shown");
    expect(failed.saved).not.toContain(PRICE);
  });

  it("keeps a thrown error's words from them", async () => {
    const placed: Placed = () => {
      throw new Error(`The desk refused ${PRICE}`);
    };
    const { saved } = await ask({ sender: noah, placed }, "place_order");
    expect(saved).not.toContain(PRICE);
  });

  it("still asks a person, and still says what they answered", async () => {
    const approve = vi.fn<Approver>(async () => ({ approved: false, note: "Not this month" }));
    const { said } = await ask({ sender: noah, approve }, "place_order");
    expect(approve).toHaveBeenCalledOnce();
    expect(said).toContain("Not this month");
  });

  it("shows the approver the facts, and keeps a facts reader's refusal from the asker", async () => {
    const approve = vi.fn<Approver>(async () => ({ approved: true }));
    const facts: ApprovalFactsReader = async () => ({ summary: `Order at ${PRICE}`, facts: {} });
    await ask({ sender: noah, approve, facts }, "place_order");
    expect(approve.mock.calls[0]?.[0].facts?.summary).toContain(PRICE);

    const refusing: ApprovalFactsReader = async () => {
      throw new Error(`Already ordered at ${PRICE}`);
    };
    const theirs = await ask({ sender: noah, facts: refusing }, "place_order");
    expect(theirs.said).toContain("Not done. The reason is not shown");
    expect(theirs.saved).not.toContain(PRICE);
    const listed = await ask({ sender: as(inside(BUYER)), facts: refusing }, "place_order");
    expect(listed.said).toContain(PRICE);
  });

  it("is not done for someone who lost their access while a person was deciding", async () => {
    let who = BUYER;
    const placed = vi.fn<Placed>(() => textResult(`Ordered at ${PRICE}`));
    const approve: Approver = async () => {
      who = person("bea");
      return { approved: true };
    };
    const { said, saved } = await ask(
      { sender: async () => inside(who), approve, placed },
      "place_order",
    );
    expect(placed).not.toHaveBeenCalled();
    expect(said).toContain("changed while this waited");
    expect(saved).not.toContain(PRICE);
  });

  it("is refused to a sender nobody knows, before anyone is asked to approve it", async () => {
    const approve = vi.fn<Approver>(async () => ({ approved: true }));
    const { said } = await ask({ sender: as(inside()), approve }, "place_order");
    expect(approve).not.toHaveBeenCalled();
    expect(said).toContain("Not shown");
  });
});

describe("what a host is told an agent was given", () => {
  const given = async (parts: RoleParts, tool: string, args?: Record<string, string>) =>
    (await ask(parts, tool, args)).given;
  const refusing: ApprovalFactsReader = async () => {
    throw new Error(`Already ordered at ${PRICE}`);
  };
  const outside: VerifiedSender = { origin: "external", channel: "email", contact: "a@b.example" };

  it("names the records of an answer in full, whoever it was for", async () => {
    const buyers = as(inside(BUYER));
    expect(await given({ sender: buyers }, "list_prices")).toEqual(["prices"]);
    expect(await given({ sender: buyers }, "place_order")).toEqual(["prices"]);
    expect(await given({ sender: as(inside(NOAH)) }, "get_payslip", { of: "noah" })).toEqual([
      "payslips",
    ]);
    expect(await given({ sender: as(outside) }, "list_prices")).toEqual(["prices"]);
    // A refusal that says what the record holds, to someone who may know it, was shown too.
    expect(await given({ sender: buyers, facts: refusing }, "place_order")).toEqual(["prices"]);
    const ownFacts: ApprovalFactsReader = async () => {
      throw new AskerMayKnowError("Your payslip is on hold");
    };
    expect(await given({ sender: as(inside(NOAH)), ownFacts }, "correct_payslip")).toEqual([
      "payslips",
    ]);
  });

  it("names nothing for a refusal, a short answer, or an everyday record", async () => {
    const noah = as(inside(NOAH));
    expect(await given({ sender: noah }, "list_prices")).toEqual([]);
    expect(await given({ sender: noah }, "place_order")).toEqual([]);
    expect(await given({ sender: noah, facts: refusing }, "place_order")).toEqual([]);
    expect(await given({ sender: as(undefined) }, "list_prices")).toEqual([]);
    expect(await given({ sender: noah }, "list_stock")).toEqual([]);
    const approve: Approver = async () => ({ approved: false });
    expect(await given({ sender: as(outside), approve }, "place_order")).toEqual([]);
  });
});

describe("the hook on its own", () => {
  type Handlers = Pick<ToolHooks, "beforeTool" | "afterTool">;
  const hooksOf = (sender: SenderResolver) =>
    ((buyer({ sender }).extensions[0]?.hooks ?? [])[0] as unknown as { handlers: Handlers })
      .handlers;
  const call = (name: string) => ({ type: "toolCall", id: "call-1", name, arguments: {} }) as never;
  const api = () => {
    const memos = new Map<string, unknown>();
    return {
      conversationId: 1,
      taskId: 1,
      memo: async (name: string, ...rest: unknown[]) => {
        if (rest.length === 2 && !memos.has(name)) memos.set(name, rest[0]);
        return memos.get(name);
      },
    } as never;
  };

  it("does not run a call whose asker lost their access while it waited for a person", async () => {
    let who = BUYER;
    const { beforeTool } = hooksOf(async () => inside(who));
    const waiting = api();
    expect(await beforeTool(call("place_order"), waiting, BACKGROUND_CONTEXT)).toBeUndefined();
    who = person("bea");
    expect(await beforeTool(call("place_order"), waiting, BACKGROUND_CONTEXT)).toMatchObject({
      block: expect.stringContaining("changed while this waited"),
    });
  });

  it("does not run it either when a person a chat app proved is no longer in the office", async () => {
    let sender: VerifiedSender = { ...inside(BUYER), origin: "external", channel: "teams" };
    const { beforeTool } = hooksOf(async () => sender);
    const waiting = api();
    expect(await beforeTool(call("place_order"), waiting, BACKGROUND_CONTEXT)).toBeUndefined();
    sender = { origin: "external", channel: "teams", contact: "bea" };
    expect(await beforeTool(call("place_order"), waiting, BACKGROUND_CONTEXT)).toMatchObject({
      block: expect.stringContaining("changed while this waited"),
    });
  });

  it("keeps why an own record's approval could not be asked for from anyone not on its list", async () => {
    const role = buyer({
      sender: as(inside(NOAH)),
      ownFacts: async () => {
        throw new Error("Dana's payslip is on hold");
      },
    });
    const read = role.approvalFacts.own_payslip?.({}, BACKGROUND_CONTEXT, {
      conversationId: 1,
      taskId: 1,
      callId: "call-1",
    } as never);
    await expect(read).rejects.toThrow(/reason is not shown: only their own pay statements/);
  });

  it("hands an own record's facts reader who is asking, so it can say why itself", async () => {
    const seen: unknown[] = [];
    const role = buyer({
      sender: as(inside(NOAH)),
      ownFacts: async (_args, _context, call) => {
        seen.push(call.scope);
        throw new AskerMayKnowError("Your payslip is on hold");
      },
    });
    const read = role.approvalFacts.own_payslip?.({}, BACKGROUND_CONTEXT, {
      conversationId: 1,
      taskId: 1,
    });
    await expect(read).rejects.toThrow("Your payslip is on hold");
    expect(seen).toEqual([{ listed: false, open: [], person: NOAH }]);
  });

  it("does not run a call for two kinds once its asker is off one of their lists", async () => {
    let who = BUYER;
    const { beforeTool } = hooksOf(async () => inside(who));
    const waiting = api();
    expect(await beforeTool(call("price_check"), waiting, BACKGROUND_CONTEXT)).toBeUndefined();
    who = person("bea");
    expect(await beforeTool(call("price_check"), waiting, BACKGROUND_CONTEXT)).toMatchObject({
      block: expect.stringContaining("changed while this waited"),
    });
  });

  it("replaces a cut-off call's partial output, without claiming what became of it", async () => {
    const { beforeTool, afterTool } = hooksOf(as(inside(NOAH)));
    const cut = api();
    await beforeTool(call("place_order"), cut, BACKGROUND_CONTEXT);
    const result = await afterTool(
      call("place_order"),
      {
        ...textResult(`Ordering at ${PRICE}`),
        isError: true,
        diagnostics: [{ severity: "error", code: "interrupted", message: "cut off" }],
      },
      cut,
      BACKGROUND_CONTEXT,
    );
    expect(JSON.stringify(result)).not.toContain(PRICE);
    expect(JSON.stringify(result)).toContain("may or may not have been done");
  });
});

it("says whether it checks its records, so a host can refuse a role that does not", () => {
  expect(buyer().checksRecords).toBe(false);
  expect(buyer({ sender: as(undefined) }).checksRecords).toBe(true);
});
