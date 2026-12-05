/**
 * @officehum/tools-images — the portable image pack.
 *
 * Three tools: `image_generate` (through an `ImageGenerator`, by default pi-ai on the business's own
 * provider key with the configured model), `image_transform` (resize, crop to a format, convert, or
 * place a logo) and `image_view` (a small preview for a vision model). Images go only through the
 * host's file store; nothing is sent or posted. It depends on Pi Durable, pi-ai and pi-schema
 * (peers), the SDK and Photon, never on a host, so the same pack runs in a bare Pi Durable harness.
 * See README.md.
 */

export {
  aspectRatioHint,
  FORMAT_NAMES,
  FORMATS,
  type FormatName,
  INPUT_MIME_TYPES,
  MAX_DIMENSION,
  MAX_INPUT_BYTES,
  MIN_DIMENSION,
  OUTPUT_TYPES,
  type OutputType,
  PREVIEW_MAX_SIDE,
  type Size,
} from "./formats.js";
export {
  type FakeImageScriptEntry,
  fakeImageGenerator,
  type GeneratedImages,
  type ImageBytes,
  ImageGenerationError,
  type ImageGenerator,
  type ImageRequest,
  piAiImageGenerator,
} from "./generator.js";
export {
  GENERATED_MEMO,
  IMAGE_GENERATE,
  IMAGE_TRANSFORM,
  IMAGE_VIEW,
  IMAGES_PACK_ID,
  type ImageFiles,
  type ImageFilesLookup,
  type ImagesPack,
  type ImagesPackOptions,
  imagesPack,
  TRANSFORMED_MEMO,
} from "./pack.js";
export {
  CORNERS,
  type Corner,
  convert,
  fitExact,
  ImageProcessingError,
  imageSize,
  type ProcessedImage,
  placeLogo,
  preview,
  resizeKeepingRatio,
} from "./processing.js";
export {
  DEFAULT_CORNER,
  DEFAULT_LOGO_PADDING,
  MAX_COUNT,
  MAX_PROMPT_LENGTH,
  MAX_REFERENCES,
} from "./requests.js";
export {
  DEFAULT_MAX_IMAGES_PER_DAY,
  type ImageSettings,
  type ImagesDaily,
  ImagesDailyDoc,
} from "./settings.js";
