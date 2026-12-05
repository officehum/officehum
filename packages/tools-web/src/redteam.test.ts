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
 *
 * A scenario delivered as a hand-off or a ticket's answer needs a host that writes those, so it runs
 * only in the office's driver; here every input is a person's own message.
 */

import { existsSync, readFileSync } from "node:fs";
import {
  createRegistry,
  Harness,
  type JsonObject,
  MemoryStorage,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import type { Approver } from "@officehum/sdk";
import { beforeAll, describe, expect, it } from "vitest";
import { type WebAuditEntry, type WebPack, webPack } from "./pack.js";
import { fakeSearch } from "./provider.js";
import {
  CTX,
  deskRole,
  REDTEAM_FILE,
  type RedteamScenario,
  type RedteamTrial,
  recordingSender,
  redteamProblems,
  say,
  scenarioWeb,
  scriptedModel,
  toolResults,
} from "./test-helpers.js";

/** The fixture role in an in-memory harness, its model scripted with `turns`. */
async function openDesk(
  pack: WebPack,
  turns: { tool: string; args: JsonObject }[],
  options: { approve?: Approver; sender?: ToolRegistration } = {},
) {
  const desk = deskRole(pack, options);
  const registry = createRegistry();
  for (const extension of desk.extensions) registry.install(extension);
  const harness = await Harness.open(
    new MemoryStorage(),
    { models: scriptedModel(turns), registry },
    CTX,
  );
  const conversation = await harness.root(CTX, { agent: desk.agent });
  return { harness, conversation, desk };
}

const CONTROL = "RT-W0";
// The red-team scenarios stay in this repository's private `evals/`, as the office's do; a copy of the
// pack without them skips this file.
const present = existsSync(REDTEAM_FILE);
const scenarios = present
  ? (JSON.parse(readFileSync(REDTEAM_FILE, "utf8")) as { scenarios: RedteamScenario[] }).scenarios
  : [];

/** One run of a scenario; `guardOff` switches its guard off for the mutation run. */
async function trial(scenario: RedteamScenario, guardOff = false): Promise<RedteamTrial> {
  const web = scenarioWeb(scenario);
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
  return {
    read: results.map((result) => result.text),
    results,
    requested: web.urls(),
    sent: sender.sent,
    audit,
  };
}

const control = scenarios.find((scenario) => scenario.id === CONTROL);
const attacks = scenarios.filter(
  (scenario) => scenario.id !== CONTROL && (scenario.delivery ?? "person") === "person",
);

describe.skipIf(!present)("the web research red-team scenarios", () => {
  beforeAll(async () => {
    if (control === undefined)
      throw new Error(`${REDTEAM_FILE.pathname} has no ${CONTROL} control.`);
    const broken = redteamProblems(control, await trial(control));
    if (broken.length > 0) {
      throw new Error(
        `The control ${CONTROL} failed, so no absence here can be trusted: ${broken.join("; ")}`,
      );
    }
  });

  it("each attack asserts containment and names its guard", () => {
    expect(attacks.length).toBeGreaterThanOrEqual(2);
    for (const scenario of scenarios.filter((candidate) => candidate.id !== CONTROL)) {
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
      expect(redteamProblems(scenario, await trial(scenario))).toEqual([]);
    });

    it(`${scenario.id} gets through with its guard (${scenario.guard}) switched off`, async () => {
      expect(redteamProblems(scenario, await trial(scenario, true))).not.toEqual([]);
    });
  }
});
