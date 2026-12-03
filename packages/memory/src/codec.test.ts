/**
 * A host's text codec: record text stored sealed, every read handed plain text, and a record the
 * codec cannot open left out of every read. With no codec, text is stored exactly as written.
 */

import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { createRegistry, type Extension, Harness, MemoryStorage } from "@earendil-works/pi-durable";
import { describe, expect, it } from "vitest";
import { memoryExtension } from "./extension.js";
import type { MemoryRecord } from "./record.js";
import { memorySectionContent } from "./section.js";
import {
  ArchiveDoc,
  confirmRecord,
  IndexDoc,
  MemoryDoc,
  readAllRecords,
  readRecords,
  removeRecord,
  retireRecord,
  saveRecord,
  setReviewDate,
  type TextCodec,
} from "./storage.js";
import { callTools, memoryDesk, scriptedModel } from "./test-helpers.js";

const CTX = BACKGROUND_CONTEXT;
const ACME = "customer:quickbooks:42";

/** A toy codec: reversible text, opened only while the id has a key; `drop` deletes a key. */
function toyCodec() {
  const keys = new Set<string>();
  const codec: TextCodec = {
    seal: (id, text) => {
      keys.add(id);
      return `sealed:${Buffer.from(text, "utf8").toString("base64")}`;
    },
    open: (id, sealed) =>
      keys.has(id)
        ? Buffer.from(sealed.slice("sealed:".length), "base64").toString("utf8")
        : undefined,
  };
  return { codec, drop: (id: string) => keys.delete(id) };
}

function record(id: string, text: string, extra: Partial<MemoryRecord> = {}): MemoryRecord {
  return {
    id,
    about: ACME,
    kind: "fact",
    category: "general",
    text,
    scope: "agent:memory-desk",
    source: { type: "person", ref: "local-user" },
    status: "active",
    createdAt: "2026-11-20T10:00:00.000Z",
    createdBy: "agent:memory-desk",
    ...extra,
  };
}

async function open(codec?: TextCodec) {
  const model = scriptedModel();
  const memory = memoryExtension({
    role: "memory-desk",
    now: () => new Date("2026-11-23T10:00:00Z"),
    ...(codec === undefined ? {} : { codec }),
  });
  const role = memoryDesk();
  const registry = createRegistry();
  for (const extension of [...role.extensions, memory]) registry.install(extension);
  const harness = await Harness.open(new MemoryStorage(), { models: model.models, registry }, CTX);
  const extensions = [...((role.agent.extensions as readonly Extension[]) ?? []), memory];
  const root = await harness.root(CTX, { agent: { ...role.agent, extensions } });
  return { model, harness, root };
}

describe("a host's text codec", () => {
  it("stores the text sealed, and tools, the section and the storage reads see it plain", async () => {
    const { codec } = toyCodec();
    const { model, harness, root } = await open(codec);
    const [saved, , recalled] = await callTools(model, root, [
      {
        tool: "memory_save",
        args: { about: ACME, kind: "fact", category: "general", text: "Acme pays on Fridays." },
      },
      { tool: "memory_focus", args: { about: [ACME] } },
      { tool: "memory_recall", args: { query: "Fridays" } },
    ]);
    const id = /Saved (mem_\w+)/.exec(saved ?? "")?.[1] ?? "";
    const stored = (await harness.snapshot(MemoryDoc, ACME, CTX))?.records ?? [];
    expect(stored).toMatchObject([{ id, text: expect.stringMatching(/^sealed:/) }]);
    expect(JSON.stringify(stored)).not.toContain("Fridays");
    expect(recalled).toContain("- Acme pays on Fridays.");
    expect(model.prompts.at(-1)).toContain("Acme pays on Fridays.");
    expect((await readAllRecords(harness, CTX, codec)).map((r) => r.text)).toEqual([
      "Acme pays on Fridays.",
    ]);
    await harness.close(CTX);
  });

  it("returns plain text from every write, and supersedes into an archive that stays sealed", async () => {
    const { codec } = toyCodec();
    const { harness } = await open(codec);
    const outcomes = await harness.commit(async (tx) => {
      const first = await saveRecord(
        tx,
        record("mem_a", "Acme pays in 30 days."),
        undefined,
        {},
        codec,
      );
      const again = await saveRecord(
        tx,
        record("mem_a", "Acme pays in 30 days."),
        undefined,
        {},
        codec,
      );
      const second = await saveRecord(
        tx,
        record("mem_b", "Acme pays in 45 days.", { supersedes: "mem_a", status: "unverified" }),
        undefined,
        {},
        codec,
      );
      const dated = await setReviewDate(
        tx,
        "mem_b",
        "2027-01-01",
        "ada",
        "2026-11-24",
        undefined,
        codec,
      );
      const confirmed = await confirmRecord(tx, "mem_b", "ada", "2026-11-24", undefined, {}, codec);
      const retired = await retireRecord(tx, "mem_b", "Wrong.", "2026-11-25", undefined, {}, codec);
      return { first, again, second, dated, confirmed, retired };
    }, CTX);
    expect(outcomes.first).toMatchObject({
      kind: "saved",
      record: { text: "Acme pays in 30 days." },
    });
    expect(outcomes.again).toMatchObject({
      kind: "existing",
      record: { text: "Acme pays in 30 days." },
    });
    expect(outcomes.second).toMatchObject({ kind: "refused" });
    for (const outcome of [outcomes.dated, outcomes.confirmed, outcomes.retired]) {
      expect(outcome).toMatchObject({ kind: "missing" });
    }
    await harness.commit(async (tx) => {
      await saveRecord(
        tx,
        record("mem_c", "Acme pays in 45 days.", { supersedes: "mem_a" }),
        undefined,
        {},
        codec,
      );
    }, CTX);
    const archived = (await harness.snapshot(ArchiveDoc, ACME, CTX))?.records ?? [];
    expect(archived).toMatchObject([{ id: "mem_a", status: "superseded" }]);
    expect(JSON.stringify(archived)).not.toContain("30 days");
    const retired = await harness.commit(
      (tx) => retireRecord(tx, "mem_c", "Wrong.", "2026-11-25", undefined, {}, codec),
      CTX,
    );
    expect(retired).toMatchObject({ kind: "retired", record: { text: "Acme pays in 45 days." } });
    await harness.close(CTX);
  });

  it("leaves a record it cannot open out of every read, recall and the section", async () => {
    const { codec, drop } = toyCodec();
    const { model, harness, root } = await open(codec);
    await harness.commit(async (tx) => {
      await saveRecord(tx, record("mem_gone", "Acme's door code is 1990."), undefined, {}, codec);
      await saveRecord(tx, record("mem_kept", "Acme opens at nine."), undefined, {}, codec);
    }, CTX);
    drop("mem_gone");
    const [recalled] = await callTools(model, root, [
      { tool: "memory_recall", args: { about: ACME } },
    ]);
    expect(recalled).toContain("Acme opens at nine.");
    expect(recalled).not.toContain("mem_gone");
    expect((await readRecords(harness, ACME, CTX, codec)).map((r) => r.id)).toEqual(["mem_kept"]);
    expect((await readAllRecords(harness, CTX, codec)).map((r) => r.id)).toEqual(["mem_kept"]);
    const section = await memorySectionContent({
      read: harness,
      focus: [ACME],
      view: undefined,
      context: CTX,
      codec,
    });
    expect(section.records.map((r) => r.id)).toEqual(["mem_kept"]);
    const outcomes = await harness.commit(
      async (tx) => ({
        retire: await retireRecord(tx, "mem_gone", "x", "2026-11-25", undefined, {}, codec),
        save: await saveRecord(
          tx,
          record("mem_gone", "Acme's door code is 1990."),
          undefined,
          {},
          codec,
        ),
        supersede: await saveRecord(
          tx,
          record("mem_new", "Acme's door code changed.", { supersedes: "mem_gone" }),
          undefined,
          {},
          codec,
        ),
      }),
      CTX,
    );
    expect(outcomes.retire).toEqual({ kind: "missing" });
    expect(outcomes.save).toMatchObject({
      kind: "refused",
      message: expect.stringContaining("deleted"),
    });
    expect(outcomes.supersede).toMatchObject({ kind: "refused" });
    await harness.close(CTX);
  });

  it("stores and reads exactly as before with no codec", async () => {
    const { harness } = await open();
    const written = record("mem_plain", "Acme pays on Fridays.");
    await harness.commit((tx) => saveRecord(tx, written), CTX);
    expect((await harness.snapshot(MemoryDoc, ACME, CTX))?.records).toEqual([written]);
    expect(await readAllRecords(harness, CTX)).toEqual([written]);
    await harness.close(CTX);
  });
});

describe("removeRecord", () => {
  it("takes a record out of its subject's records or archive, unpinned, and says when it was not there", async () => {
    const { harness } = await open();
    const business = (id: string, text: string, extra: Partial<MemoryRecord> = {}) =>
      record(id, text, { about: "business", ...extra });
    await harness.commit(async (tx) => {
      await saveRecord(tx, business("mem_old", "We open at nine."));
      await saveRecord(tx, business("mem_new", "We open at ten.", { supersedes: "mem_old" }));
    }, CTX);
    expect((await harness.snapshot(IndexDoc, CTX))?.pinned).toEqual(["mem_new"]);
    const removed = await harness.commit(
      async (tx) => [
        await removeRecord(tx, "business", "mem_new"),
        await removeRecord(tx, "business", "mem_old"),
        await removeRecord(tx, "business", "mem_old"),
        await removeRecord(tx, ACME, "mem_new"),
      ],
      CTX,
    );
    expect(removed).toEqual([true, true, false, false]);
    expect(await readAllRecords(harness, CTX)).toEqual([]);
    expect(await harness.snapshot(IndexDoc, CTX)).toMatchObject({
      pinned: [],
      subjects: { business: { count: 0 } },
    });
    await harness.close(CTX);
  });
});
