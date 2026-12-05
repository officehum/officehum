/**
 * Restarts: an `image_generate` interrupted while it runs is replayed by the next harness on the same
 * storage. Images that finished before the interruption are returned from the task's memo, never
 * generated (and paid for) again, and the daily limit counts each image once.
 */

import { join } from "node:path";
import { createRegistry, Harness, type JsonObject, type Storage } from "@earendil-works/pi-durable";
import { openNodeSqliteStorage } from "@earendil-works/pi-durable/storage/sqlite/node";
import type { FileStore } from "@officehum/sdk";
import { describe, expect, it } from "vitest";
import { fakeImageGenerator, type ImageGenerator } from "./generator.js";
import type { ImagesPack } from "./pack.js";
import { ImagesDailyDoc } from "./settings.js";
import {
  CTX,
  deskPack,
  deskRole,
  fileIdsOf,
  fixturePng,
  scriptedModels,
  tempDir,
  tempFiles,
  toolResults,
  until,
} from "./test-helpers.js";

/** The fixture role in a harness on `options.storage`, its model scripted with `turns`. */
async function openDesk(
  pack: ImagesPack,
  turns: { tool: string; args: JsonObject }[],
  options: { storage: Storage },
) {
  const desk = deskRole(pack);
  const registry = createRegistry();
  for (const extension of desk.extensions) registry.install(extension);
  const { models } = scriptedModels(turns);
  const harness = await Harness.open(options.storage, { models, registry }, CTX);
  const conversation = await harness.root(CTX, { agent: desk.agent });
  return { harness, conversation };
}

const red = { bytes: fixturePng("red"), mimeType: "image/png" };
const settings = { model: "fake/images" };
const generate = {
  tool: "image_generate",
  args: { prompt: "a red tile", format: "custom", width: 64, height: 64, count: 2 },
};

const pause = () => new Promise((resolve) => setTimeout(resolve, 200));

/** A generator whose calls after the first `answered` are slow enough for the harness to close. */
function slowAfter(answered: number): ImageGenerator & { calls: number } {
  const fake = fakeImageGenerator([{ prompt: /.*/u, images: [red] }]);
  const generator = {
    calls: 0,
    async generate(request: Parameters<ImageGenerator["generate"]>[0]) {
      generator.calls += 1;
      if (generator.calls > answered) await pause();
      return fake.generate(request);
    },
  };
  return generator;
}

describe("a restart while image_generate runs", () => {
  it("keeps the images that finished and generates only the rest", async () => {
    const file = join(tempDir("images-harness-"), "harness.sqlite");
    const files = tempFiles();
    const first = slowAfter(1);
    const before = await openDesk(deskPack(files, { generator: first, settings }), [generate], {
      storage: await openNodeSqliteStorage(file),
    });
    void before.conversation.submit({ type: "input", content: "Go." }, CTX).catch(() => undefined);
    await until(() => first.calls === 2, "the second generation to start");
    await before.harness.close(CTX);

    const second = fakeImageGenerator([{ prompt: /.*/u, images: [red] }]);
    const after = await openDesk(deskPack(files, { generator: second, settings }), [], {
      storage: await openNodeSqliteStorage(file),
    });
    await after.harness.waitForIdle(CTX);
    const [made] = await toolResults(after.conversation);

    expect(made?.isError).toBe(false);
    const ids = fileIdsOf(made);
    expect(ids).toHaveLength(2);
    expect(second.calls).toHaveLength(1);
    const daily = await after.harness.snapshot(ImagesDailyDoc, CTX);
    expect(daily?.slots["image-desk"]).toHaveLength(2);
    await after.harness.close(CTX);
  });

  it("returns the same files without calling the generator when every image had finished", async () => {
    const file = join(tempDir("images-harness-"), "harness.sqlite");
    const files = tempFiles();
    let stalled = false;
    // Reading the first image back for the preview, the last step, is slow enough to close.
    const stallingFiles: FileStore = {
      put: (input) => files.put(input),
      info: (id) => files.info(id),
      get: async (id) => {
        stalled = true;
        await pause();
        return files.get(id);
      },
    };
    const first = fakeImageGenerator([{ prompt: /.*/u, images: [red] }]);
    const before = await openDesk(
      deskPack(stallingFiles, { generator: first, settings }),
      [generate],
      { storage: await openNodeSqliteStorage(file) },
    );
    void before.conversation.submit({ type: "input", content: "Go." }, CTX).catch(() => undefined);
    await until(() => stalled, "the preview to start");
    await before.harness.close(CTX);
    expect(first.calls).toHaveLength(2);

    const second = fakeImageGenerator([{ prompt: /.*/u, images: [red] }]);
    let reads = 0;
    const counting: FileStore = {
      ...files,
      get: (id) => {
        reads += 1;
        return files.get(id);
      },
    };
    const after = await openDesk(deskPack(counting, { generator: second, settings }), [], {
      storage: await openNodeSqliteStorage(file),
    });
    await after.harness.waitForIdle(CTX);
    const [made] = await toolResults(after.conversation);

    expect(made?.isError).toBe(false);
    // The call ran again (it read the image back for the preview) but generated nothing.
    expect(reads).toBeGreaterThan(0);
    expect(second.calls).toHaveLength(0);
    const ids = fileIdsOf(made);
    expect(ids).toHaveLength(2);
    for (const id of ids) expect(await files.info(id)).toBeDefined();
    await after.harness.close(CTX);
  });
});
