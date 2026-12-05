import { readFileSync } from "node:fs";
import type {
  AssistantImages,
  ImageModel,
  ImagesContext,
  ImagesOptions,
  Model,
} from "@earendil-works/pi-ai";
import { createModels, createProvider } from "@earendil-works/pi-ai/models";
import { describe, expect, it } from "vitest";
import { fakeImageGenerator, ImageGenerationError, piAiImageGenerator } from "./generator.js";

const fixture = (name: string): Uint8Array =>
  new Uint8Array(readFileSync(new URL(`../fixtures/${name}.png`, import.meta.url)));
const red = fixture("red");
const green = fixture("green");
const blue = fixture("blue");
const base64 = (bytes: Uint8Array): string => Buffer.from(bytes).toString("base64");

const cost = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

// The id has a slash inside, as OpenRouter's image models do.
const painter: ImageModel<"stub-images"> = {
  id: "pixel/painter-1",
  name: "Painter",
  api: "stub-images",
  provider: "stub",
  baseUrl: "https://images.invalid",
  type: "image",
  input: ["text", "image"],
  output: ["text", "image"],
  cost,
};
const textOnlyPainter: ImageModel<"stub-images"> = {
  ...painter,
  id: "pixel/text-only",
  name: "Text-only painter",
  input: ["text"],
};
const chat: Model<"openai-completions"> = {
  id: "chatter-1",
  name: "Chatter",
  api: "openai-completions",
  provider: "stub",
  baseUrl: "https://chat.invalid",
  reasoning: false,
  input: ["text"],
  cost,
  contextWindow: 8_192,
  maxTokens: 1_024,
};

type Call = {
  model: ImageModel<string>;
  context: ImagesContext;
  options: ImagesOptions | undefined;
};

function stubModels(answer: (call: Call) => Partial<AssistantImages>) {
  const calls: Call[] = [];
  const models = createModels();
  models.setProvider(
    createProvider({
      id: "stub",
      auth: {
        apiKey: {
          name: "Stub key",
          resolve: async () => ({ auth: { apiKey: "test-key-not-real" }, source: "test" }),
        },
      },
      models: [painter, textOnlyPainter, chat],
      images: {
        "stub-images": {
          generateImages: async (model, context, options) => {
            const call = { model, context, options };
            calls.push(call);
            return {
              api: model.api,
              provider: model.provider,
              model: model.id,
              output: [],
              stopReason: "stop",
              timestamp: 0,
              ...answer(call),
            };
          },
        },
      },
    }),
  );
  return { models, calls };
}

const usage = {
  input: 12,
  output: 1_290,
  cacheRead: 0,
  cacheWrite: 0,
  totalTokens: 1_302,
  cost: { input: 0.0001, output: 0.0387, cacheRead: 0, cacheWrite: 0, total: 0.0388 },
};

describe("piAiImageGenerator", () => {
  it("sends the prompt and references, and decodes the images with their cost and tokens", async () => {
    const { models, calls } = stubModels(() => ({
      output: [
        { type: "text", text: "Here is a red square." },
        { type: "image", data: base64(red), mimeType: "image/png" },
        { type: "image", data: base64(green), mimeType: "image/png" },
      ],
      usage,
    }));
    const generator = piAiImageGenerator({ models, model: "stub/pixel/painter-1" });
    const controller = new AbortController();

    const result = await generator.generate(
      { prompt: "a red square", references: [{ bytes: blue, mimeType: "image/png" }] },
      { signal: controller.signal },
    );

    expect(result).toEqual({
      images: [
        { bytes: red, mimeType: "image/png" },
        { bytes: green, mimeType: "image/png" },
      ],
      text: "Here is a red square.",
      model: "stub/pixel/painter-1",
      costUsd: 0.0388,
      inputTokens: 12,
      outputTokens: 1_290,
    });
    expect(result.images[0]?.bytes).toBeInstanceOf(Uint8Array);
    expect(calls).toHaveLength(1);
    expect(calls[0]?.model.id).toBe("pixel/painter-1");
    expect(calls[0]?.context.input).toEqual([
      { type: "text", text: "a red square" },
      { type: "image", data: base64(blue), mimeType: "image/png" },
    ]);
    expect(calls[0]?.options?.signal).toBe(controller.signal);
  });

  it("passes an aspect-ratio hint to the provider, and none when the request has none", async () => {
    const { models, calls } = stubModels(() => ({
      output: [{ type: "image", data: base64(blue), mimeType: "image/png" }],
    }));
    const generator = piAiImageGenerator({ models, model: "stub/pixel/painter-1" });

    await generator.generate({ prompt: "a wide banner", aspectRatio: "16:9" });
    await generator.generate({ prompt: "a blue square" });

    expect(calls[0]?.options?.aspectRatio).toBe("16:9");
    expect(calls[1]?.options).not.toHaveProperty("aspectRatio");
  });

  it("leaves cost and tokens out when the provider reports no usage", async () => {
    const { models } = stubModels(() => ({
      output: [{ type: "image", data: base64(blue), mimeType: "image/png" }],
    }));
    const generator = piAiImageGenerator({ models, model: "stub/pixel/painter-1" });

    const result = await generator.generate({ prompt: "a blue square" });

    expect(result).toEqual({
      images: [{ bytes: blue, mimeType: "image/png" }],
      model: "stub/pixel/painter-1",
    });
  });

  it("raises ImageGenerationError with the provider's message on an error result", async () => {
    const { models } = stubModels(() => ({
      stopReason: "error",
      errorMessage: "Insufficient credits on this account",
    }));
    const generator = piAiImageGenerator({ models, model: "stub/pixel/painter-1" });

    const failure = await generator.generate({ prompt: "a red square" }).catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(ImageGenerationError);
    expect((failure as ImageGenerationError).message).toContain(
      "Insufficient credits on this account",
    );
    expect((failure as ImageGenerationError).message).toContain("stub/pixel/painter-1");
    expect((failure as ImageGenerationError).message).not.toContain("a red square");
    expect((failure as ImageGenerationError).model).toBe("stub/pixel/painter-1");
  });

  it("reports an aborted result as an abort, not as success or a provider error", async () => {
    const controller = new AbortController();
    const { models } = stubModels(() => {
      controller.abort();
      return { stopReason: "aborted", errorMessage: "Request was aborted" };
    });
    const generator = piAiImageGenerator({ models, model: "stub/pixel/painter-1" });

    const failure = await generator
      .generate({ prompt: "a red square" }, { signal: controller.signal })
      .catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(DOMException);
    expect((failure as DOMException).name).toBe("AbortError");
    expect(failure).not.toBeInstanceOf(ImageGenerationError);
  });

  it("rejects a chat model id with a clear error, before any request", () => {
    const { models, calls } = stubModels(() => ({}));

    expect(() => piAiImageGenerator({ models, model: "stub/chatter-1" })).toThrow(
      ImageGenerationError,
    );
    expect(() => piAiImageGenerator({ models, model: "stub/chatter-1" })).toThrow(
      /"stub\/chatter-1" is a chat model, not an image model/u,
    );
    expect(calls).toHaveLength(0);
  });

  it("rejects an unknown id, an unknown provider and a reference without a provider", () => {
    const { models } = stubModels(() => ({}));

    expect(() => piAiImageGenerator({ models, model: "stub/pixel/missing" })).toThrow(
      /no image model "pixel\/missing"/u,
    );
    expect(() => piAiImageGenerator({ models, model: "nowhere/pixel/painter-1" })).toThrow(
      /no provider "nowhere"/u,
    );
    expect(() => piAiImageGenerator({ models, model: "painter-1" })).toThrow(/"<provider>\/<id>"/u);
  });

  it("rejects references for a model that cannot take image input, before any request", async () => {
    const { models, calls } = stubModels(() => ({}));
    const generator = piAiImageGenerator({ models, model: "stub/pixel/text-only" });

    const failure = await generator
      .generate({ prompt: "like this", references: [{ bytes: red, mimeType: "image/png" }] })
      .catch((e: unknown) => e);

    expect(failure).toBeInstanceOf(ImageGenerationError);
    expect((failure as Error).message).toMatch(/does not take reference images/u);
    expect(calls).toHaveLength(0);
  });
});

describe("fakeImageGenerator", () => {
  it("returns the scripted fixtures for the first matching prompt and records each call", async () => {
    const fake = fakeImageGenerator([
      { prompt: /logo/iu, images: [{ bytes: blue, mimeType: "image/png" }], costUsd: 0.04 },
      { prompt: "red", images: [{ bytes: red, mimeType: "image/png" }], text: "A red square." },
    ]);
    const references = [{ bytes: green, mimeType: "image/png" }];

    const logo = await fake.generate({ prompt: "A Logo in red", references });
    const square = await fake.generate({ prompt: "a red square" });

    expect(logo).toEqual({
      images: [{ bytes: blue, mimeType: "image/png" }],
      model: "fake/images",
      costUsd: 0.04,
    });
    expect(square).toEqual({
      images: [{ bytes: red, mimeType: "image/png" }],
      text: "A red square.",
      model: "fake/images",
    });
    expect(fake.calls).toEqual([
      { prompt: "A Logo in red", references },
      { prompt: "a red square" },
    ]);
  });

  it("throws ImageGenerationError for a prompt the script does not cover", async () => {
    const fake = fakeImageGenerator([{ prompt: "red", images: [] }]);

    await expect(fake.generate({ prompt: "a green square" })).rejects.toThrow(ImageGenerationError);
    expect(fake.calls).toHaveLength(1);
  });
});
