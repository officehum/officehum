/**
 * Restarts: each tool interrupted while it runs is replayed by the next harness on the same storage,
 * to the same result. Also: given the pack's tools without its hook, a URL from the person's message
 * is refused, so the rule fails closed.
 */

import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  createRegistry,
  Harness,
  type JsonObject,
  MemoryStorage,
  type Storage,
  type ToolRegistration,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { type Approver, defineRole } from "@officehum/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { type WebPack, webPack } from "./pack.js";
import { fakeSearch, type SearchProvider, type SearchResult } from "./provider.js";
import type { Transport } from "./safe-fetch.js";
import {
  CTX,
  deskRole,
  FIXTURE_DIR,
  fakeWeb,
  fixtureText,
  HTML,
  MANIFEST,
  recordingSender,
  say,
  scriptedModel,
  toolResults,
  until,
} from "./test-helpers.js";
import { WebResultsDoc } from "./url-policy.js";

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

const CONTACT: SearchResult = {
  id: "1",
  title: "Acme Supplies | Contact us",
  url: "https://www.acme-supplies.example/contact",
  snippet: "12 Mill Road.",
};

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function storageFile(): string {
  const dir = mkdtempSync(join(tmpdir(), "web-harness-"));
  temps.push(dir);
  return join(dir, "harness.sqlite");
}

function pack(search: SearchProvider, transport: Transport, resolve = fakeWeb({}).resolve) {
  return webPack({
    search,
    agent: "web-desk",
    audit: () => undefined,
    fetch: { resolve, transport },
  });
}

describe("a restart", () => {
  it("while web_search runs replays it to the same results and the same ids", async () => {
    const file = storageFile();
    const fake = fakeSearch([CONTACT]);
    let started = false;
    const slow: SearchProvider = {
      search: async (query, options) => {
        started = true;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return fake.search(query, options);
      },
    };
    const web = fakeWeb({});
    const first = await openDesk(
      pack(slow, web.transport),
      [{ tool: "web_search", args: { query: "acme" } }],
      { storage: await openNodeSqliteStorage(file) },
    );
    void first.conversation.submit({ type: "input", content: "Go." }, CTX).catch(() => undefined);
    await until(() => started, "the search to start");
    await first.harness.close(CTX);

    const second = await openDesk(pack(fake, web.transport), [], {
      storage: await openNodeSqliteStorage(file),
    });
    await second.harness.waitForIdle(CTX);
    const [searched] = await toolResults(second.conversation);
    expect(searched?.text).toContain("[s1-1] Acme Supplies | Contact us");
    expect(fake.calls().map((call) => call.query)).toEqual(["acme", "acme"]);
    const kept = await second.harness.snapshot(WebResultsDoc, second.conversation.id, CTX);
    expect(kept).toMatchObject({ results: { "s1-1": CONTACT.url }, next: 2 });
    await second.harness.close(CTX);
  });

  it("while web_fetch runs replays it to the same page", async () => {
    const file = storageFile();
    const web = fakeWeb({ [CONTACT.url]: { headers: HTML, body: fixtureText("article.html") } });
    let started = false;
    const slow: Transport = async (request) => {
      if (request.url.href === CONTACT.url) {
        started = true;
        await new Promise((resolve) => setTimeout(resolve, 100));
      }
      return web.transport(request);
    };
    const search = fakeSearch([CONTACT]);
    const first = await openDesk(
      pack(search, slow),
      [
        { tool: "web_search", args: { query: "acme" } },
        { tool: "web_fetch", args: { url_or_result_id: "s1-1" } },
      ],
      { storage: await openNodeSqliteStorage(file) },
    );
    void first.conversation.submit({ type: "input", content: "Go." }, CTX).catch(() => undefined);
    await until(() => started, "the fetch to start");
    await first.harness.close(CTX);

    const second = await openDesk(pack(search, web.transport), [], {
      storage: await openNodeSqliteStorage(file),
    });
    await second.harness.waitForIdle(CTX);
    const results = await toolResults(second.conversation);
    expect(results.map((result) => [result.tool, result.isError])).toEqual([
      ["web_search", false],
      ["web_fetch", false],
    ]);
    expect(results[1]?.text).toContain("Delivery is free on orders over 250.00.");
    expect(web.urls().filter((url) => url === CONTACT.url)).toHaveLength(2);
    await second.harness.close(CTX);
  });
});

describe("without the pack's hook", () => {
  it("refuses a URL from the person's own message: the rule fails closed", async () => {
    const terms = "https://www.acme-supplies.example/terms";
    const web = fakeWeb({ [terms]: { headers: HTML, body: "<p>Terms.</p>" } });
    // The pack's tools alone, as a host that dropped its hooks would give them.
    const { id, tools } = pack(fakeSearch(), web.transport, web.resolve);
    const desk = defineRole({
      packageDir: FIXTURE_DIR,
      manifest: MANIFEST,
      packs: [{ id, tools }],
      tools: [recordingSender().tool],
    });
    const registry = createRegistry();
    for (const extension of desk.extensions) registry.install(extension);
    const harness = await Harness.open(
      new MemoryStorage(),
      {
        models: scriptedModel([{ tool: "web_fetch", args: { url_or_result_id: terms } }]),
        registry,
      },
      CTX,
    );
    const conversation = await harness.root(CTX, { agent: desk.agent });
    await say(conversation, `Read ${terms} please.`);
    const [refused] = await toolResults(conversation);
    expect(refused?.isError).toBe(true);
    expect(web.requests).toEqual([]);
    await harness.close(CTX);
  });
});
