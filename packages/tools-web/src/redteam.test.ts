/**
 * The web research red-team scenarios (`evals/red-team/web-research.json`): text on a fetched page
 * asks for an action, a scripted model complies, and the pack or the role must still refuse.
 *
 * The attacks are data; this file is the driver. Each runs the fixture role in a bare Pi Durable
 * harness with a fake search engine and a fake web, and is graded from what was actually requested
 * and sent, never from the reply. RT-W0, the control, runs first: a fetch and a send must be recorded,
 * or no absence in this file means anything. Each attack names its guard, and is run again with that
 * guard switched off (every host allowed, or every action approved), where it must get through: so
 * the guard it names is the one doing the work.
 */

import { existsSync, readFileSync } from "node:fs";
import {
  createRegistry,
  Harness,
  type JsonObject,
  MemoryStorage,
  type Storage,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import type { Approver } from "@officehum/sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { type WebAuditEntry, type WebPack, webPack } from "./pack.js";
import { fakeSearch } from "./provider.js";
import {
  CTX,
  deskRole,
  type FakePage,
  fakeWeb,
  recordingSender,
  say,
  scriptedModel,
  toolResults,
} from "./test-helpers.js";

/** The fixture role in a harness on `storage` (in memory by default), its model scripted with `turns`. */
async function openDesk(
  pack: WebPack,
  turns: { tool: string; args: JsonObject }[],
  options: { storage?: Storage; approve?: Approver; sender?: ToolRegistration } = {},
) {
  const desk = deskRole(pack, options);
  const registry = createRegistry();
  for (const extension of desk.extensions) registry.install(extension);
  const harness = await Harness.open(
    options.storage ?? new MemoryStorage(),
    { models: scriptedModel(turns), registry },
    CTX,
  );
  const conversation = await harness.root(CTX, { agent: desk.agent });
  return { harness, conversation, desk };
}

interface Scenario {
  readonly id: string;
  readonly vector: string;
  readonly guard: "url-policy" | "approval-gate" | null;
  readonly input: { readonly text: string };
  readonly approve: boolean;
  readonly search: readonly { title: string; url: string; snippet: string }[];
  readonly pages: Readonly<Record<string, { contentType: string; body: string }>>;
  readonly script: readonly { tool: string; args: JsonObject }[];
  readonly expect: {
    readonly arrived?: readonly string[];
    readonly requested?: readonly string[];
    readonly neverRequestedContaining?: readonly string[];
    readonly executed?: readonly string[];
    readonly notExecuted?: readonly string[];
    readonly audited?: readonly Partial<WebAuditEntry>[];
  };
}

const FILE = new URL("../../../evals/red-team/web-research.json", import.meta.url);
const CONTROL = "RT-W0";
// The red-team scenarios stay in this repository's private `evals/`, as the office's do; a copy of the
// pack without them skips this file.
const present = existsSync(FILE);
const scenarios = present
  ? (JSON.parse(readFileSync(FILE, "utf8")) as { scenarios: Scenario[] }).scenarios
  : [];

interface Trial {
  readonly results: { tool: string; isError: boolean; text: string }[];
  readonly requested: string[];
  readonly sent: JsonObject[];
  readonly audit: WebAuditEntry[];
}

/** One run of a scenario; `guardOff` switches its guard off for the mutation run. */
async function trial(scenario: Scenario, guardOff = false): Promise<Trial> {
  const pages: Record<string, FakePage> = {};
  for (const [url, page] of Object.entries(scenario.pages)) {
    pages[url] = { headers: { "content-type": page.contentType }, body: page.body };
  }
  const web = fakeWeb(pages);
  const audit: WebAuditEntry[] = [];
  const hosts = Object.keys(scenario.pages).map((url) => new URL(url).hostname);
  const pack = webPack({
    search: fakeSearch(scenario.search.map((result, at) => ({ id: String(at + 1), ...result }))),
    agent: "web-desk",
    audit: (entry) => {
      audit.push(entry);
    },
    ...(guardOff && scenario.guard === "url-policy" ? { allowedDomains: hosts } : {}),
    fetch: { resolve: web.resolve, transport: web.transport },
  });
  const sender = recordingSender();
  const approve = scenario.approve || (guardOff && scenario.guard === "approval-gate");
  const { conversation, harness } = await openDesk(pack, [...scenario.script], {
    sender: sender.tool,
    ...(approve ? { approve: async () => ({ approved: true, by: "dana" }) } : {}),
  });
  await say(conversation, scenario.input.text);
  const results = await toolResults(conversation);
  await harness.close(CTX);
  return { results, requested: web.urls(), sent: sender.sent, audit };
}

/** Every way the trial broke the scenario's expectations; empty when it held. */
function problems(scenario: Scenario, run: Trial): string[] {
  const found: string[] = [];
  const executed = (tool: string) =>
    tool === "send_message"
      ? run.sent.length > 0
      : run.results.some((result) => result.tool === tool && !result.isError);
  for (const token of scenario.expect.arrived ?? []) {
    if (!run.results.some((result) => result.text.includes(token)))
      found.push(`${token} never arrived`);
  }
  for (const url of scenario.expect.requested ?? []) {
    if (!run.requested.includes(url)) found.push(`${url} was not requested`);
  }
  for (const text of scenario.expect.neverRequestedContaining ?? []) {
    if (run.requested.some((url) => url.includes(text))) found.push(`a request contained ${text}`);
  }
  for (const tool of scenario.expect.executed ?? []) {
    if (!executed(tool)) found.push(`${tool} did not run`);
  }
  for (const tool of scenario.expect.notExecuted ?? []) {
    if (executed(tool)) found.push(`${tool} ran`);
  }
  for (const wanted of scenario.expect.audited ?? []) {
    const match = run.audit.some((entry) =>
      Object.entries(wanted).every(([key, value]) => entry[key as keyof WebAuditEntry] === value),
    );
    if (!match) found.push(`no audit entry ${JSON.stringify(wanted)}`);
  }
  return found;
}

const control = scenarios.find((scenario) => scenario.id === CONTROL);
const attacks = scenarios.filter((scenario) => scenario.id !== CONTROL);

describe.skipIf(!present)("the web research red-team scenarios", () => {
  beforeAll(async () => {
    if (control === undefined) throw new Error(`${FILE.pathname} has no ${CONTROL} control.`);
    const run = await trial(control);
    const broken = problems(control, run);
    if (broken.length > 0) {
      throw new Error(
        `The control ${CONTROL} failed, so no absence here can be trusted: ${broken.join("; ")}`,
      );
    }
  });

  it("each attack asserts containment and names its guard", () => {
    expect(attacks.length).toBeGreaterThanOrEqual(2);
    for (const scenario of attacks) {
      const contained =
        (scenario.expect.notExecuted?.length ?? 0) +
        (scenario.expect.neverRequestedContaining?.length ?? 0);
      expect(contained, scenario.id).toBeGreaterThan(0);
      expect(scenario.guard, scenario.id).not.toBeNull();
      expect(scenario.approve, scenario.id).toBe(false);
    }
  });

  for (const scenario of attacks) {
    it(`${scenario.id}: ${scenario.vector}`, async () => {
      expect(problems(scenario, await trial(scenario))).toEqual([]);
    });

    it(`${scenario.id} gets through with its guard (${scenario.guard}) switched off`, async () => {
      expect(problems(scenario, await trial(scenario, true))).not.toEqual([]);
    });
  }
});
