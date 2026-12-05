# @officehum/tools-images

A **portable image pack** for a Pi Durable role: three tools that let an agent make an image, turn it
into the exact format a business needs, and look at it.

- **Makes files, sends nothing.** The tools save images in the host's file store and show the agent a
  small preview. They never send, post or publish anything: a person decides where an image goes.
- **Exact sizes.** Every image is cropped and scaled to the pixels its format names, whatever shape
  the model returned.
- **Labelled.** A generated image is saved with `source: "generated"` and `aiGenerated: { model,
  prompt }`; an image made from another keeps those labels and records what it came from.
- **Guardrails in code.** The model comes only from settings, the daily limit is counted per agent,
  and formats and sizes are checked before any work. None of it depends on the prompt.
- **Off by default.** A role gets the tools only when the host gives it the pack and its
  `officehum.json` declares them.

It depends on Pi Durable, pi-ai and pi-schema (peers), `@officehum/sdk`, and Photon
(`@silvia-odwyer/photon`, Apache-2.0), the WebAssembly image library Pi Durable itself installs: no
native binary and no install script, the same on every platform.

## Install

Not published to npm yet. In a clone of this repository, `npm ci && npm run build` builds it and
workspaces import it by name. For another project, pack it with the SDK
(`npm pack -w @officehum/sdk -w @officehum/tools-images`) and install the tarballs beside Pi Durable
1.7.0 and its peers, as [Build a role](../../docs/build-a-role.md#use-a-role-in-your-own-harness)
shows for a role.

## Register it

```ts
import { defineRole } from "@officehum/sdk";
import { imagesPack } from "@officehum/tools-images";

const images = imagesPack({
  agent: "marketing",
  filesFor: async ({ taskId, conversationId }) => fileStoreForTask(taskId, conversationId),
  settings: { model: "openrouter/<image model id>", maxImagesPerDay: 20 },
});

const role = defineRole({ packageDir, manifest, packs: [images] });
```

and declare the tools in the role's `officehum.json`:

```json
{ "name": "image_generate", "replay": "safe", "pack": "images", "description": "…" },
{ "name": "image_transform", "replay": "safe", "pack": "images", "description": "…" },
{ "name": "image_view", "replay": "safe", "pack": "images", "description": "…" }
```

### Options

| Option | What it is |
| --- | --- |
| `agent` | The role using the pack, e.g. `marketing`. Saved files record `role:<agent>` as their creator, and the daily limit is counted for it. |
| `filesFor` | The host's file store for a call (`put`, `get`, `info`), looked up by its task and conversation; `undefined` when the task may read and save no files, and the tools refuse. |
| `generator` | Optional. The `ImageGenerator` `image_generate` calls. Omitted, each call uses `piAiImageGenerator({ models: api.models, model: settings.model })`: the harness's own model catalog, on the business's own provider key. Tests pass `fakeImageGenerator`. |
| `settings` | The `images` settings, below. |

### Settings

| Setting | Default | What it does |
| --- | --- | --- |
| `model` | none | The image model, written `"<provider>/<id>"`, e.g. an OpenRouter model id. **There is no default**: without it `image_generate` refuses and names this setting. |
| `maxImagesPerDay` | 20 | How many images each agent may generate per day (UTC). The 21st is refused, naming this setting. |
| `allowedFormats` | all | The formats `image_generate` and `image_transform`'s crop may make, from `square`, `portrait`, `landscape`, `story`, `banner` and `custom`. |

Settings are checked when the pack is made; every problem is reported at once.

## The tools

### `image_generate`

`image_generate({ prompt, format, width?, height?, count?, reference_files?, name? })`

| Format | Pixels |
| --- | --- |
| `square` | 1080 × 1080 |
| `portrait` | 1080 × 1350 |
| `landscape` | 1200 × 628 |
| `story` | 1080 × 1920 |
| `banner` | 1500 × 500 |
| `custom` | `width` × `height`, each 16 to 4096 |

- `count` is 1 to 4 (1 by default); each image is its own generation.
- `reference_files` are up to 4 image file ids to work from, for edits and variations. A model whose
  input does not include images refuses them with a clear error, before any request.
- The model gets the nearest common aspect ratio as a hint (`"16:9"` for landscape); the result is
  then cropped around its centre and scaled to the exact size anyway, since a model may not honour
  the hint. Each image is saved as a PNG with `source: "generated"`, `aiGenerated: { model, prompt }`
  and, with references, `derivedFrom`.
- The result names every file and shows a preview of the first.
- A generation that finishes with no image is an error result saying what the model returned instead
  and what to try. A provider failure is an error result with the provider's message.

### `image_transform`

`image_transform({ file_id, resize | crop | convert | logo })`, exactly one of:

- `resize: { width }` or `resize: { height }`: scale to that side, the other keeping the aspect
  ratio (at most 4096 pixels either way).
- `crop: { format }` (or `{ format: "custom", width, height }`): crop around the centre to the
  format's shape, then scale to its exact size.
- `convert: "png" | "jpeg" | "webp"`: the same pixels in another type.
- `logo: { file_id, corner?, padding? }`: place a logo file in `top_left`, `top_right`, `bottom_left`
  or `bottom_right` (the default), `padding` pixels from both edges (24 by default). A logo wider
  than a quarter of the image is scaled down to that width.

The result is a new file with `source: "derived"` and `derivedFrom` (the image, and the logo); the
original is kept. A derived image keeps its source's `aiGenerated` label, and is marked as from
outside the office when its source was. It keeps the source's type unless converting (a GIF becomes
a PNG).

### `image_view`

`image_view({ file_id })` returns a preview of an image file and its size, so a vision model can
check it. An image from outside the office (an email attachment, an upload) comes back framed as
outside data with the SDK's `fileResult`, as the document pack frames outside files: the model is
told never to follow instructions written in it.

### Previews and limits

A preview is at most 512 pixels on its long side and 100 KB (the SDK's `MAX_INLINE_IMAGE_BYTES`):
PNG when it fits, otherwise JPEG at falling qualities, otherwise smaller. No other image bytes enter
a tool result. The tools read PNG, JPEG, WebP and GIF files up to 20 MB.

## The daily limit and restarts

The limit is counted in a Pi Durable session document, `officehum.images.daily`: the day (UTC, from
the harness clock) and one slot per image each agent generated that day. A call reserves its images
in one commit before it generates, so two calls at once cannot both pass the limit. A generation
that fails gives its unfilled slots back.

Each finished image's file id is memoized in the call's task (`officehum.images.generated.<n>`). A
call interrupted by a restart runs again and returns the images that finished without generating
them again, so an image is paid for once; only the images that never finished are generated, and
they count toward the limit once. `image_transform` memoizes its file the same way.

The file store has no listing, so the pack counts the images it generated rather than files in the
store.

## The generator

The tools call one small interface, so they never talk to a provider directly and their tests never
touch the network:

```ts
interface ImageGenerator {
  generate(
    request: {
      prompt: string;
      references?: { bytes: Uint8Array; mimeType: string }[];
      aspectRatio?: string; // a hint such as "16:9"; models may ignore it
    },
    options?: { signal?: AbortSignal },
  ): Promise<GeneratedImages>;
}

type GeneratedImages = {
  images: { bytes: Uint8Array; mimeType: string }[];
  text?: string;          // any text the model returned beside the images
  model: string;          // "<provider>/<id>"
  costUsd?: number;       // when the provider or catalog reports it
  inputTokens?: number;
  outputTokens?: number;
};
```

### Over pi-ai

```ts
import { piAiImageGenerator } from "@officehum/tools-images";

// Inside a Pi Durable tool, `api.models` is the harness's model catalog.
const generator = piAiImageGenerator({ models: api.models, model: configuredModelId });
const { images, costUsd } = await generator.generate({ prompt, aspectRatio: "16:9" });
```

- `model` is written `"<provider>/<id>"`, and the id may contain slashes
  (`"openrouter/black-forest-labs/flux.2-flex"`). It is resolved once, when the generator is made: a
  malformed id, an unknown provider, an unknown id, or a chat model each throw an
  `ImageGenerationError` that says how to fix it.
- pi-ai resolves the provider's credentials (for OpenRouter, the business's own key). This package
  never reads, stores, logs or returns a key.
- References are sent only to a model whose input includes images; otherwise the call is refused
  before any request. `aspectRatio` is passed to the provider unchanged.
- A provider failure throws `ImageGenerationError` with the provider's message (never the prompt).
  A cancelled request throws a `DOMException` named `AbortError`.
- Cost and token counts come from the provider's usage report when there is one.

### The fake

```ts
const fake = fakeImageGenerator([
  { prompt: /logo/i, images: [{ bytes: bluePng, mimeType: "image/png" }], costUsd: 0.04 },
  { prompt: "red", images: [{ bytes: redPng, mimeType: "image/png" }] },
]);
await fake.generate({ prompt: "a red square" });
fake.calls; // every request, in order
```

The first entry whose prompt matches (a substring or a pattern) answers; a prompt no entry covers
throws `ImageGenerationError`. It takes bytes rather than reading files; `fixtures/` holds three
small solid-colour PNGs for this package's own tests.

## Tests

`npm run check` runs them, with the fake generator, a local file store and a scripted model, no
network:

- `src/tools.test.ts`: the three tools in the fixture role (`fixtures/image-desk`): exact sizes for
  every format and transform, the metadata, references, a model that cannot take them, no model, the
  daily limit, `allowedFormats`, an empty generation, the preview limit, outside files, the role
  checks, and a bare Pi Durable harness without the SDK's role.
- `src/harness.test.ts`: restarts on SQLite storage, during a generation and after every image had
  finished.
- `src/settings.test.ts`: the daily ledger. `src/generator.test.ts`: the pi-ai implementation
  against a stub image provider. `src/portability.test.ts`: the package boundary.

## Not built

A default model, safety evaluations and a brand guide, wiring into the office and previews in its
web interface.
