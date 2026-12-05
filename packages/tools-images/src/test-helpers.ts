/**
 * Test helpers: a scripted model beside a stub image provider, a local file store and the fixture
 * role. Kept out of the build (see `tsconfig.json`), typechecked by `tsconfig.test.json`.
 */

import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { ImageModel } from "@earendil-works/pi-ai";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from "@earendil-works/pi-ai/providers/faux";
import type { Conversation, JsonObject } from "@earendil-works/pi-durable";
import {
  type AgentManifest,
  type DefinedRole,
  defineRole,
  type FileStore,
  localFileStore,
} from "@officehum/sdk";
import { afterEach } from "vitest";
import { type ImagesPack, type ImagesPackOptions, imagesPack } from "./pack.js";

export const CTX = BACKGROUND_CONTEXT;
const FIXTURES = new URL("../fixtures/", import.meta.url);
export const FIXTURE_DIR = fileURLToPath(new URL("image-desk", FIXTURES));
export const MANIFEST = JSON.parse(
  readFileSync(new URL("image-desk/officehum.json", FIXTURES), "utf8"),
) as AgentManifest;

/** One of the 8 by 8 solid-colour PNG fixtures. */
export function fixturePng(name: "red" | "green" | "blue"): Uint8Array {
  return new Uint8Array(readFileSync(new URL(`${name}.png`, FIXTURES)));
}

const temps: string[] = [];
afterEach(() => {
  for (const dir of temps.splice(0)) rmSync(dir, { recursive: true, force: true });
});

/** A fresh temporary directory, removed after the test. */
export function tempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  temps.push(dir);
  return dir;
}

/** A local file store in a temporary directory. */
export function tempFiles(): FileStore {
  return localFileStore(tempDir("images-files-"));
}

const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

/** An image model on the stub provider that takes text only, so it cannot take reference images. */
const textOnlyPainter: ImageModel<"stub-images"> = {
  id: "pixel/text-only",
  name: "Text-only painter",
  api: "stub-images",
  provider: "stub",
  baseUrl: "https://images.invalid",
  type: "image",
  input: ["text"],
  output: ["text", "image"],
  cost,
};

/**
 * A scripted chat model (each request takes the next turn, and answers "Done." when there is none)
 * and a stub image provider, `stub/pixel/text-only`, that answers every request with the red fixture.
 */
export function scriptedModels(turns: { tool: string; args: JsonObject }[]) {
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
  const imageCalls: unknown[] = [];
  const models = createModels();
  models.setProvider(faux.provider);
  models.setProvider(
    createProvider({
      id: "stub",
      auth: {
        apiKey: {
          name: "Stub key",
          resolve: async () => ({ auth: { apiKey: "test-key-not-real" }, source: "test" }),
        },
      },
      models: [textOnlyPainter],
      images: {
        "stub-images": {
          generateImages: async (model, context) => {
            imageCalls.push(context);
            return {
              api: model.api,
              provider: model.provider,
              model: model.id,
              output: [
                {
                  type: "image",
                  data: Buffer.from(fixturePng("red")).toString("base64"),
                  mimeType: "image/png",
                },
              ],
              stopReason: "stop",
              timestamp: 0,
            };
          },
        },
      },
    }),
  );
  return { models, imageCalls };
}

/** The pack over `files`, for the fixture role's agent. */
export function deskPack(
  files: FileStore,
  options: Partial<Omit<ImagesPackOptions, "filesFor">> = {},
): ImagesPack {
  return imagesPack({ agent: "image-desk", filesFor: async () => files, ...options });
}

/**
 * The fixture role with the pack. Each test file opens its own harness on it: only test files may
 * open one (`packages/runner/src/adapter/imports.test.ts`).
 */
export function deskRole(pack: ImagesPack): DefinedRole {
  return defineRole({ packageDir: FIXTURE_DIR, manifest: MANIFEST, packs: [pack] });
}

/** Submits `text` as the person's message and waits for the run to finish. */
export async function say(conversation: Conversation, text: string): Promise<void> {
  const submission = await conversation.submit({ type: "input", content: text }, CTX);
  await submission.wait(CTX);
}

export interface SeenResult {
  readonly tool: string;
  readonly isError: boolean;
  readonly text: string;
  readonly images: { readonly bytes: Uint8Array; readonly mimeType: string }[];
  readonly details: JsonObject;
}

/** Each tool result, oldest first: its text, its images decoded, and its details. */
export async function toolResults(conversation: Conversation): Promise<SeenResult[]> {
  return (await conversation.context(CTX)).messages
    .filter((message) => message.role === "toolResult")
    .map((message) => {
      const blocks = message.content as {
        type: string;
        text?: string;
        data?: string;
        mimeType?: string;
      }[];
      return {
        tool: (message as { toolName: string }).toolName,
        isError: (message as { isError?: boolean }).isError === true,
        text: blocks.map((block) => block.text ?? "").join(""),
        images: blocks
          .filter((block) => block.type === "image")
          .map((block) => ({
            bytes: new Uint8Array(Buffer.from(block.data ?? "", "base64")),
            mimeType: block.mimeType ?? "",
          })),
        details: ((message as { details?: JsonObject }).details ?? {}) as JsonObject,
      };
    });
}

/** The file ids a result names. */
export function fileIdsOf(result: SeenResult | undefined): string[] {
  return ((result?.details.files ?? []) as string[]).slice();
}

export async function until(check: () => boolean, what: string): Promise<void> {
  for (let tries = 0; tries < 500; tries++) {
    if (check()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error(`timed out waiting for ${what}`);
}
