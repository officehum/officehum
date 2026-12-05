/**
 * The sizes and file types the image tools make, and their limits. Every size is exact: a format's
 * pixels are what the business's channel asks for, whatever the model returned.
 */

/** The named sizes, in pixels, width by height. */
export const FORMATS = {
  square: { width: 1080, height: 1080 },
  portrait: { width: 1080, height: 1350 },
  landscape: { width: 1200, height: 628 },
  story: { width: 1080, height: 1920 },
  banner: { width: 1500, height: 500 },
} as const;

/** A named size, or `custom` with its own width and height. */
export type FormatName = keyof typeof FORMATS | "custom";

export const FORMAT_NAMES: readonly FormatName[] = [
  ...(Object.keys(FORMATS) as (keyof typeof FORMATS)[]),
  "custom",
];

/** The largest width or height any tool makes. */
export const MAX_DIMENSION = 4096;
/** The smallest width or height any tool makes. */
export const MIN_DIMENSION = 16;

/** The file types the tools write. */
export const OUTPUT_TYPES = {
  png: { mimeType: "image/png", extension: "png" },
  jpeg: { mimeType: "image/jpeg", extension: "jpg" },
  webp: { mimeType: "image/webp", extension: "webp" },
} as const;

export type OutputType = keyof typeof OUTPUT_TYPES;

/** The image types the tools read: what they write, and GIF. */
export const INPUT_MIME_TYPES: readonly string[] = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
];

/** The largest image file the tools read, in bytes. */
export const MAX_INPUT_BYTES = 20_000_000;

/** The largest a preview is on its long side. */
export const PREVIEW_MAX_SIDE = 512;

export interface Size {
  readonly width: number;
  readonly height: number;
}

/**
 * The aspect ratios image models commonly take, as width:height. A request's hint is the nearest one,
 * so a model gets a value it is likely to know; the result is cropped to the exact size anyway.
 */
const COMMON_RATIOS = ["1:1", "2:3", "3:2", "3:4", "4:3", "4:5", "5:4", "9:16", "16:9", "21:9"];

/** The common aspect ratio nearest to `size`, e.g. `"16:9"` for 1200 by 628. */
export function aspectRatioHint(size: Size): string {
  const wanted = Math.log(size.width / size.height);
  let best = "1:1";
  let distance = Number.POSITIVE_INFINITY;
  for (const ratio of COMMON_RATIOS) {
    const [width = 1, height = 1] = ratio.split(":").map(Number);
    const gap = Math.abs(Math.log(width / height) - wanted);
    if (gap < distance) {
      best = ratio;
      distance = gap;
    }
  }
  return best;
}
