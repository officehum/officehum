import {
  getModelType,
  type ImageApi,
  type ImageModel,
  type ImagesInputContent,
  type ImagesOptions,
  type Models,
} from "@earendil-works/pi-ai";

/** An image's bytes and type, in the shape the SDK's file stores take. */
export interface ImageBytes {
  bytes: Uint8Array;
  mimeType: string;
}

export interface ImageRequest {
  prompt: string;
  /** Images the model should work from, for models whose input includes images. */
  references?: ImageBytes[];
  /**
   * The shape wanted, as width to height (`"16:9"`), passed to the provider as a hint: supported
   * values depend on the model, and a model may not honour it, so callers still size the result.
   */
  aspectRatio?: string;
}

export interface GeneratedImages {
  images: ImageBytes[];
  /** Any text the model returned beside the images. */
  text?: string;
  /** The model that answered, as `"<provider>/<id>"`. */
  model: string;
  /** What the request cost, in US dollars, when the provider or catalog reports it. */
  costUsd?: number;
  inputTokens?: number;
  outputTokens?: number;
}

/** What the image tools call. Tools never reach a provider any other way. */
export interface ImageGenerator {
  generate(request: ImageRequest, options?: { signal?: AbortSignal }): Promise<GeneratedImages>;
}

/** A generation that could not run or that the provider failed. Never carries the prompt. */
export class ImageGenerationError extends Error {
  override readonly name = "ImageGenerationError";

  constructor(
    message: string,
    /** The configured model reference, `"<provider>/<id>"`. */
    readonly model: string,
  ) {
    super(message);
  }
}

/**
 * Generates images through pi-ai's `Models`, which resolves the provider's credentials (for
 * OpenRouter, the business's own key); nothing here reads, stores, logs or returns a key.
 *
 * `model` always comes from configuration, written `"<provider>/<id>"`; the id may itself contain
 * slashes (`"openrouter/black-forest-labs/flux.2-flex"`). It is resolved once, here, so a wrong id
 * fails when the generator is made rather than on the first request.
 *
 * Inside a Pi Durable tool, pass the harness's catalog: `piAiImageGenerator({ models: api.models,
 * model })`, where `api` is the tool's `ToolExecutionApi`.
 */
export function piAiImageGenerator(options: { models: Models; model: string }): ImageGenerator {
  const ref = options.model;
  const model = resolveImageModel(options.models, ref);
  const takesImages = model.input.includes("image");

  return {
    async generate(request, callOptions = {}) {
      const references = request.references ?? [];
      if (references.length > 0 && !takesImages) {
        throw new ImageGenerationError(
          `Image model "${ref}" does not take reference images. Send the request without references, or configure an image model whose input includes images.`,
          ref,
        );
      }
      const input: ImagesInputContent[] = [
        { type: "text", text: request.prompt },
        ...references.map((image) => ({
          type: "image" as const,
          data: Buffer.from(image.bytes).toString("base64"),
          mimeType: image.mimeType,
        })),
      ];
      const requestOptions: ImagesOptions = {};
      if (callOptions.signal !== undefined) requestOptions.signal = callOptions.signal;
      if (request.aspectRatio !== undefined) requestOptions.aspectRatio = request.aspectRatio;

      // `generateImages` never rejects: failures come back as a result with a stop reason.
      const result = await options.models.generateImages(model, { input }, requestOptions);

      if (result.stopReason === "aborted") {
        throw new DOMException(`Image generation with "${ref}" was aborted.`, "AbortError");
      }
      if (result.stopReason === "error") {
        throw new ImageGenerationError(
          `Image generation with "${ref}" failed: ${result.errorMessage ?? "the provider gave no reason"}. Check the provider's account and the model's status, then try again.`,
          ref,
        );
      }

      const images: ImageBytes[] = [];
      const texts: string[] = [];
      for (const block of result.output) {
        if (block.type === "image") {
          images.push({
            bytes: Uint8Array.from(Buffer.from(block.data, "base64")),
            mimeType: block.mimeType,
          });
        } else if (block.text.length > 0) {
          texts.push(block.text);
        }
      }

      const generated: GeneratedImages = { images, model: ref };
      if (texts.length > 0) generated.text = texts.join("\n");
      if (result.usage !== undefined) {
        generated.costUsd = result.usage.cost.total;
        generated.inputTokens = result.usage.input;
        generated.outputTokens = result.usage.output;
      }
      return generated;
    },
  };
}

function resolveImageModel(models: Models, ref: string): ImageModel<ImageApi> {
  const slash = ref.indexOf("/");
  if (slash <= 0 || slash === ref.length - 1) {
    throw new ImageGenerationError(
      `Image model "${ref}" must be written as "<provider>/<id>", for example "openrouter/<model id>".`,
      ref,
    );
  }
  const provider = ref.slice(0, slash);
  const id = ref.slice(slash + 1);
  if (models.getProvider(provider) === undefined) {
    throw new ImageGenerationError(
      `Image model "${ref}" names no provider "${provider}" in this model catalog. Register the provider, or correct the provider part of the model id.`,
      ref,
    );
  }
  const model = models.getModelOfType("image", provider, id);
  if (model !== undefined) return model;
  const other = models.getAllModels(provider).find((candidate) => candidate.id === id);
  if (other !== undefined) {
    throw new ImageGenerationError(
      `"${ref}" is a ${getModelType(other)} model, not an image model. Configure one of the provider's image models instead.`,
      ref,
    );
  }
  throw new ImageGenerationError(
    `Provider "${provider}" has no image model "${id}". Check the id against the provider's image models.`,
    ref,
  );
}

export interface FakeImageScriptEntry {
  /** A substring of the prompt, or a pattern it must match. */
  prompt: string | RegExp;
  images: ImageBytes[];
  text?: string;
  costUsd?: number;
}

/**
 * A generator for tests: the first script entry whose prompt matches answers, and every request is
 * recorded in `calls`. It takes bytes rather than reading files so any package's tests can use it.
 */
export function fakeImageGenerator(
  script: readonly FakeImageScriptEntry[],
): ImageGenerator & { readonly calls: readonly ImageRequest[] } {
  const calls: ImageRequest[] = [];
  const model = "fake/images";
  return {
    calls,
    async generate(request) {
      calls.push(request);
      const entry = script.find((candidate) =>
        typeof candidate.prompt === "string"
          ? request.prompt.includes(candidate.prompt)
          : candidate.prompt.test(request.prompt),
      );
      if (entry === undefined) {
        throw new ImageGenerationError(
          `The fake image generator's script has no entry for this prompt. Add an entry whose prompt matches it.`,
          model,
        );
      }
      const generated: GeneratedImages = { images: entry.images, model };
      if (entry.text !== undefined) generated.text = entry.text;
      if (entry.costUsd !== undefined) generated.costUsd = entry.costUsd;
      return generated;
    },
  };
}
