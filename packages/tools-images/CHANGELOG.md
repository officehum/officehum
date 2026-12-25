# @officehum/tools-images

## 0.1.0

### Minor Changes

- 2910830: Pi Durable, pi-ai, pi-schema, pi-mcp and chord 1.9.0. Peer ranges move from `1.7.x` to `1.9.x`, so
  a harness that installs these packages needs the 1.9 line; generated roles get the same range.
  Package READMEs name 1.9.0. Pi Durable 1.8.0 changes how saved data is stored: a SQLite store moves
  to schema version 3 the first time 1.8.0 or later opens it, and Pi Durable 1.7 cannot open it after
  that. `@officehum/runner` copies the store beside it before Pi migrates it.
- b134477: `@officehum/tools-images` is the image pack: `imagesPack({ agent, filesFor, generator?, settings? })`
  with three replay-safe tools that make files and send nothing. `image_generate(prompt, format, …)`
  makes 1 to 4 images at an exact size (`square`, `portrait`, `landscape`, `story`, `banner`, or
  `custom` up to 4096 pixels), optionally from reference files, saved as PNG labelled
  `source: "generated"` with `aiGenerated: { model, prompt }`; finished images are memoized so a
  restart never generates them again. `image_transform` resizes, crops to a format, converts to PNG,
  JPEG or WebP, or places a logo in a corner, as a new derived file. `image_view` returns a preview
  for a vision model, framing outside files as untrusted. Previews are at most 512 pixels and 100 KB.
  The `images` settings are `model` (no default: generation is refused without it, naming the
  setting), `maxImagesPerDay` per agent (20) and `allowedFormats`, all enforced in code. Images are
  processed with Photon (WebAssembly), which Pi Durable already installs.
  
  The image generator underneath is one `ImageGenerator` interface, `piAiImageGenerator({ models,
  model })` over pi-ai's image models, and `fakeImageGenerator(script)` for tests. A request may carry
  an `aspectRatio` hint, which is passed to the provider. The model is configured as
  `"<provider>/<id>"` with no default and resolved once; a malformed id, an unknown provider or id, or a
  chat model is refused with how to fix it. pi-ai resolves the provider's credentials, so the package
  never touches a key. Images come back decoded to bytes with their MIME type, any text, and the cost
  and token counts when reported. References go only to models that take image input; a provider
  failure raises `ImageGenerationError` with its message, and a cancelled request raises an
  `AbortError`.

### Patch Changes

- Updated dependencies [f9e578d]
- Updated dependencies [f9e578d]
- Updated dependencies [2a9447b]
- Updated dependencies [e3a133b]
- Updated dependencies [b57e545]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [8a73768]
- Updated dependencies [f9e578d]
- Updated dependencies [5aeb389]
- Updated dependencies [50a703a]
- Updated dependencies [2910830]
- Updated dependencies [f9e578d]
- Updated dependencies [f9e578d]
- Updated dependencies [c26a97d]
- Updated dependencies [f9e578d]
- Updated dependencies [295770d]
- Updated dependencies [8a73768]
  - @officehum/sdk@0.1.0
