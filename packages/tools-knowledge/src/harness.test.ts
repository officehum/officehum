/**
 * The pack in a fixture role, in a bare Pi Durable harness: a scripted model, the fake search and
 * nothing from a host. The role declares `knowledge_search` from the pack (`"pack": "knowledge"`)
 * and is given the pack as `packs`, as a host gives it. Covers `packTools`, a search in a
 * conversation, and a restart while the search is running, which replays the call to the same result.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createModels } from "@earendil-works/pi-ai/models";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import {
  type Conversation,
  createRegistry,
  Harness,
  type JsonObject,
  MemoryStorage,
} from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import { type AgentManifest, checkAgent, defineRole, packTools } from "@officehum/sdk";
import { afterEach, describe, expect, it } from "vitest";
import { fakeKnowledgeSearch } from "./fake.js";
import { knowledgePack, renderPassages } from "./pack.js";
import type { KnowledgePassage, KnowledgeSearch } from "./search.js";

const CTX = BACKGROUND_CONTEXT;
const FIXTURE_DIR = fileURLToPath(new URL("../fixtures/knowledge-desk", import.meta.url));
const MANIFEST = JSON.parse(
  readFileSync(new URL("../fixtures/knowledge-desk/officehum.json", import.meta.url), "utf8"),
) as AgentManifest;

const HANDBOOK: KnowledgePassage = {
  citation: "handbook.pdf, p. 5",
  fileName: "handbook.pdf",
  marker: "p. 5",
  department: "operations",
  provenance: "internal",
  text: "Ask for time off two weeks ahead.",
  link: "#knowledge/file-1",
};

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

function role(search: KnowledgeSearch | undefined) {
  return defineRole({
    packageDir: FIXTURE_DIR,
    manifest: MANIFEST,
    ...(search === undefined ? {} : { packs: [knowledgePack({ search })] }),
  });
}

/** A scripted model: each request takes the next turn, and answers "Done." when there is none. */
function scriptedModel(turns: { tool: string; args: JsonObject }[]) {
  const faux = fauxProvider({
    provider: "scripted",
    api: "scripted",
    models: [{ id: "scripted-1" }],
  });
  const respond: FauxResponseFactory = (_context, _options, _state, model) => {
    faux.appendResponses([respond]);
    const turn = turns.shift();
    const message =
      turn === undefined
        ? fauxAssistantMessage("Done.")
        : fauxAssistantMessage(fauxToolCall(turn.tool, turn.args), { stopReason: "toolUse" });
    return { ...message, provider: model.provider, model: model.id };
  };
  faux.setResponses([respond]);
  const models = createModels();
  models.setProvider(faux.provider);
  return models;
}

async function open(
  search: KnowledgeSearch,
  storage: string,
  turns: { tool: string; args: JsonObject }[],
) {
  const desk = role(search);
  const registry = createRegistry();
  for (const extension of desk.extensions) registry.install(extension);
  const harness = await Harness.open(
    await openNodeSqliteStorage(storage),
    { models: scriptedModel(turns), registry },
    CTX,
  );
  const conversation = await harness.root(CTX, { agent: desk.agent });
  return { harness, conversation };
}

const toolResults = async (conversation: Conversation) =>
  (await conversation.context(CTX)).messages
    .filter((message) => message.role === "toolResult")
    .map((message) =>
      (message.content as { type: string; text?: string }[]).map((b) => b.text ?? "").join(""),
    );

async function until(check: () => boolean, what: string): Promise<void> {
  for (let tries = 0; tries < 500; tries++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}

describe("the fixture role", () => {
  it("passes checkAgent with the pack's tool", async () => {
    const issues = (
      await checkAgent(role(fakeKnowledgeSearch()), MANIFEST, {
        strict: true,
        packs: ["knowledge"],
      })
    ).issues;
    expect(issues).toEqual([]);
  });

  it("loads without the pack and offers none of its tools", async () => {
    const bare = role(undefined);
    expect(
      bare.extensions.flatMap((extension) => extension.tools ?? []).map((t) => t.name),
    ).toEqual(["read_skill"]);
  });

  it("is offered the tool only by a manifest that declares it from the knowledge pack", () => {
    const pack = knowledgePack({ search: fakeKnowledgeSearch() });
    expect(packTools(MANIFEST, [pack]).tools.map((tool) => tool.name)).toEqual([
      "knowledge_search",
    ]);
    const undeclared = { tools: [] };
    expect(packTools(undeclared, [pack]).tools).toEqual([]);
    const ownTool = { tools: [{ name: "knowledge_search", replay: "safe" as const }] };
    expect(packTools(ownTool, [pack]).tools).toEqual([]);
    const otherPack = {
      tools: [{ name: "knowledge_search", replay: "safe" as const, pack: "data" }],
    };
    expect(packTools(otherPack, [pack]).tools).toEqual([]);
  });

  it("searches in a bare harness and reads the framed passage", async () => {
    const search = fakeKnowledgeSearch([HANDBOOK]);
    const desk = role(search);
    const registry = createRegistry();
    for (const extension of desk.extensions) registry.install(extension);
    const harness = await Harness.open(
      new MemoryStorage(),
      {
        models: scriptedModel([{ tool: "knowledge_search", args: { query: "time off notice" } }]),
        registry,
      },
      CTX,
    );
    const conversation = await harness.root(CTX, { agent: desk.agent });
    const submission = await conversation.submit({ type: "input", content: "Go ahead." }, CTX);
    await submission.wait(CTX);
    expect(await toolResults(conversation)).toEqual([renderPassages([HANDBOOK])]);
    expect(search.calls()[0]?.lookup.conversationId).toBe(conversation.id);
    await harness.close(CTX);
  });
});

describe("a restart", () => {
  it("while the search is running replays the call to the same result", async () => {
    const dir = mkdtempSync(join(tmpdir(), "knowledge-harness-"));
    temps.push(dir);
    const file = join(dir, "harness.sqlite");
    const fake = fakeKnowledgeSearch([HANDBOOK]);
    let started = false;
    // The first run's search takes long enough that the harness closes before its result is kept.
    const slow: KnowledgeSearch = {
      search: async (lookup, request) => {
        started = true;
        await new Promise((resolve) => setTimeout(resolve, 100));
        return fake.search(lookup, request);
      },
    };
    const first = await open(slow, file, [
      { tool: "knowledge_search", args: { query: "time off notice" } },
    ]);
    void first.conversation
      .submit({ type: "input", content: "Go ahead." }, CTX)
      .catch(() => undefined);
    await until(() => started, "the search to start");
    await first.harness.close(CTX);

    const second = await open(fake, file, []);
    await second.harness.waitForIdle(CTX);
    expect(await toolResults(second.conversation)).toEqual([renderPassages([HANDBOOK])]);
    // The replay asked for the same thing, for the same conversation.
    const [before, after] = fake.calls();
    expect(after).toEqual(before);
    expect(after?.lookup.conversationId).toBe(second.conversation.id);
    await second.harness.close(CTX);
  });
});
