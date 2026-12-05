/**
 * Deterministic image processing on Photon (Rust compiled to WebAssembly, Apache-2.0), the image
 * library Pi Durable itself installs. No native binary, no install script, the same on every
 * platform. Every function takes bytes and returns new bytes; nothing touches a file.
 *
 * Photon's images live in WebAssembly memory, which is freed only by `free()`, so every image made
 * here is freed before its function returns.
 */

import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { MAX_INLINE_IMAGE_BYTES } from "@officehum/sdk";
import {
  crop,
  initSync,
  PhotonImage,
  resize,
  SamplingFilter,
  watermark,
} from "@silvia-odwyer/photon/photon_rs.js";
import { OUTPUT_TYPES, type OutputType, PREVIEW_MAX_SIDE, type Size } from "./formats.js";

/** An image the tools made: its bytes, type and size. */
export interface ProcessedImage {
  readonly bytes: Uint8Array;
  readonly mimeType: string;
  readonly width: number;
  readonly height: number;
}

/** An image that could not be read: damaged, or of a kind Photon does not decode. */
export class ImageProcessingError extends Error {
  override readonly name = "ImageProcessingError";
}

export type Corner = "top_left" | "top_right" | "bottom_left" | "bottom_right";

export const CORNERS: readonly Corner[] = ["top_left", "top_right", "bottom_left", "bottom_right"];

/** A logo is scaled down to at most this share of the image's width. */
const LOGO_MAX_SHARE = 0.25;

let loaded = false;

/** Loads Photon's WebAssembly once per process; Pi Durable's own image code shares the instance. */
function ensurePhoton(): void {
  if (loaded) return;
  const wasm = createRequire(import.meta.url).resolve("@silvia-odwyer/photon/photon_rs_bg.wasm");
  initSync({ module: readFileSync(wasm) });
  loaded = true;
}

/** Runs `use` on the decoded image and frees it, whatever happens. */
function withImage<T>(bytes: Uint8Array, use: (image: PhotonImage) => T): T {
  ensurePhoton();
  let image: PhotonImage;
  try {
    image = PhotonImage.new_from_byteslice(bytes);
  } catch {
    throw new ImageProcessingError(
      "The image could not be read: it is damaged, or not a PNG, JPEG, WebP or GIF.",
    );
  }
  try {
    return use(image);
  } finally {
    image.free();
  }
}

/** Runs `use` on an image made from another and frees the new one. */
function owned<T>(image: PhotonImage, use: (image: PhotonImage) => T): T {
  try {
    return use(image);
  } finally {
    image.free();
  }
}

function encode(image: PhotonImage, type: OutputType): ProcessedImage {
  const bytes =
    type === "png"
      ? image.get_bytes()
      : type === "jpeg"
        ? image.get_bytes_jpeg(90)
        : image.get_bytes_webp();
  return {
    bytes,
    mimeType: OUTPUT_TYPES[type].mimeType,
    width: image.get_width(),
    height: image.get_height(),
  };
}

/** An image's width and height. */
export function imageSize(bytes: Uint8Array): Size {
  return withImage(bytes, (image) => ({ width: image.get_width(), height: image.get_height() }));
}

/**
 * The image cropped around its centre to `size`'s aspect ratio, then scaled to exactly `size`, so a
 * model's 1024-square answer becomes, say, a 1200 by 628 banner without stretching.
 */
export function fitExact(bytes: Uint8Array, size: Size, type: OutputType): ProcessedImage {
  return withImage(bytes, (image) => {
    const width = image.get_width();
    const height = image.get_height();
    const wanted = size.width / size.height;
    const cropWidth = width / height > wanted ? Math.round(height * wanted) : width;
    const cropHeight = width / height > wanted ? height : Math.round(width / wanted);
    const left = Math.floor((width - cropWidth) / 2);
    const top = Math.floor((height - cropHeight) / 2);
    return owned(crop(image, left, top, left + cropWidth, top + cropHeight), (cropped) =>
      owned(resize(cropped, size.width, size.height, SamplingFilter.Lanczos3), (sized) =>
        encode(sized, type),
      ),
    );
  });
}

/** The image scaled to `width` or `height`, the other side keeping its aspect ratio. */
export function resizeKeepingRatio(
  bytes: Uint8Array,
  target: { readonly width: number } | { readonly height: number },
  type: OutputType,
): ProcessedImage {
  return withImage(bytes, (image) => {
    const size = scaledSize({ width: image.get_width(), height: image.get_height() }, target);
    return owned(resize(image, size.width, size.height, SamplingFilter.Lanczos3), (sized) =>
      encode(sized, type),
    );
  });
}

/** The size `size` scales to with `width` or `height` given, never below one pixel. */
export function scaledSize(
  size: Size,
  target: { readonly width: number } | { readonly height: number },
): Size {
  return "width" in target
    ? {
        width: target.width,
        height: Math.max(1, Math.round((size.height * target.width) / size.width)),
      }
    : {
        width: Math.max(1, Math.round((size.width * target.height) / size.height)),
        height: target.height,
      };
}

/** The same pixels in another file type. */
export function convert(bytes: Uint8Array, type: OutputType): ProcessedImage {
  return withImage(bytes, (image) => encode(image, type));
}

/**
 * The image with `logo` placed in a corner, `padding` pixels from both edges. A logo wider than a
 * quarter of the image is scaled down to that, keeping its aspect ratio; one that still does not fit
 * inside the padding is refused.
 */
export function placeLogo(
  bytes: Uint8Array,
  logoBytes: Uint8Array,
  placement: { readonly corner: Corner; readonly padding: number },
  type: OutputType,
): ProcessedImage {
  return withImage(bytes, (image) =>
    withImage(logoBytes, (logo) => {
      const width = image.get_width();
      const height = image.get_height();
      const logoSize = { width: logo.get_width(), height: logo.get_height() };
      const maxWidth = Math.max(1, Math.floor(width * LOGO_MAX_SHARE));
      const place = (fitted: PhotonImage): ProcessedImage => {
        const logoWidth = fitted.get_width();
        const logoHeight = fitted.get_height();
        const { padding, corner } = placement;
        if (logoWidth + 2 * padding > width || logoHeight + 2 * padding > height) {
          throw new ImageProcessingError(
            `The logo (${logoWidth} by ${logoHeight} pixels) does not fit in a ${width} by ${height} image with ${padding} pixels of padding. Use less padding or a smaller logo.`,
          );
        }
        const x = corner.endsWith("left") ? padding : width - logoWidth - padding;
        const y = corner.startsWith("top") ? padding : height - logoHeight - padding;
        watermark(image, fitted, BigInt(x), BigInt(y));
        return encode(image, type);
      };
      if (logoSize.width <= maxWidth) return place(logo);
      const scaled = scaledSize(logoSize, { width: maxWidth });
      return owned(resize(logo, scaled.width, scaled.height, SamplingFilter.Lanczos3), place);
    }),
  );
}

/**
 * A small copy for a vision model to look at: at most `PREVIEW_MAX_SIDE` pixels on its long side
 * and `MAX_INLINE_IMAGE_BYTES`. PNG when it fits, else JPEG at falling qualities, else smaller.
 */
export function preview(bytes: Uint8Array): ProcessedImage {
  return withImage(bytes, (image) => {
    const original = { width: image.get_width(), height: image.get_height() };
    let side = Math.min(PREVIEW_MAX_SIDE, Math.max(original.width, original.height));
    for (;;) {
      const size =
        original.width >= original.height
          ? scaledSize(original, { width: side })
          : scaledSize(original, { height: side });
      const fitted = owned(
        resize(image, size.width, size.height, SamplingFilter.Lanczos3),
        (small): ProcessedImage | undefined => {
          const png = encode(small, "png");
          if (png.bytes.byteLength <= MAX_INLINE_IMAGE_BYTES) return png;
          for (const quality of [80, 60, 40]) {
            const jpeg = small.get_bytes_jpeg(quality);
            if (jpeg.byteLength <= MAX_INLINE_IMAGE_BYTES) {
              return { bytes: jpeg, mimeType: "image/jpeg", ...size };
            }
          }
          return undefined;
        },
      );
      if (fitted !== undefined) return fitted;
      if (side <= 16) {
        throw new ImageProcessingError("The image could not be made small enough to preview.");
      }
      side = Math.floor((side * 3) / 4);
    }
  });
}
