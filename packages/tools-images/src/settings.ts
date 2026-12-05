/**
 * The pack's settings and the daily limit, both enforced in code.
 *
 * The limit is kept in a session document, `ImagesDailyDoc`: the day (UTC, from the harness clock)
 * and, for each agent, one slot per image it generates that day. `FileStore` cannot list files, so
 * the pack counts the images it made rather than the files in the store. A call reserves its images
 * before generating, so two calls at once cannot both pass the limit; a slot is named for the call
 * and the image's place in it, so a replay finds its own slots and counts nothing twice.
 */

import { defineDoc } from "@earendil-works/pi-durable";
import { FORMAT_NAMES, type FormatName } from "./formats.js";

export const DEFAULT_MAX_IMAGES_PER_DAY = 20;

/** The `images` settings a host gives the pack. */
export interface ImageSettings {
  /** The image model, `"<provider>/<id>"`, e.g. an OpenRouter model. No default: generation needs it. */
  readonly model?: string;
  /** How many images each agent may generate per day (UTC); 20 when omitted. */
  readonly maxImagesPerDay?: number;
  /** The formats `image_generate` and `image_transform` may make; all of them when omitted. */
  readonly allowedFormats?: readonly FormatName[];
}

/** The settings with their defaults applied. */
export interface ResolvedImageSettings {
  readonly model: string | undefined;
  readonly maxImagesPerDay: number;
  readonly allowedFormats: readonly FormatName[];
}

/** The settings, checked; throws naming every problem, each with its setting. */
export function resolveSettings(settings: ImageSettings = {}): ResolvedImageSettings {
  const problems: string[] = [];
  const { model, maxImagesPerDay, allowedFormats } = settings;
  if (model !== undefined && (typeof model !== "string" || !/^[^/\s]+\/\S+$/u.test(model))) {
    problems.push('model: must be written "<provider>/<id>", for example "openrouter/<model id>"');
  }
  if (
    maxImagesPerDay !== undefined &&
    !(Number.isInteger(maxImagesPerDay) && maxImagesPerDay >= 0)
  ) {
    problems.push("maxImagesPerDay: must be a whole number, 0 or more");
  }
  if (allowedFormats !== undefined) {
    if (!Array.isArray(allowedFormats)) {
      problems.push(`allowedFormats: must be a list of ${FORMAT_NAMES.join(", ")}`);
    } else {
      allowedFormats.forEach((format, at) => {
        if (!FORMAT_NAMES.includes(format)) {
          problems.push(`allowedFormats[${at}]: must be one of ${FORMAT_NAMES.join(", ")}`);
        }
      });
    }
  }
  if (problems.length > 0) {
    throw new Error(
      `The images settings have ${problems.length} problem(s):\n${problems.map((p) => `  ${p}`).join("\n")}`,
    );
  }
  return {
    model,
    maxImagesPerDay: maxImagesPerDay ?? DEFAULT_MAX_IMAGES_PER_DAY,
    allowedFormats: allowedFormats ?? FORMAT_NAMES,
  };
}

export type ImagesDaily = {
  /** The UTC day the slots are for, `YYYY-MM-DD`. */
  day: string;
  /** Agent → the slots it used that day, each `<call id>#<image number>`. */
  slots: Record<string, string[]>;
};

/** Images generated today, per agent, across every conversation in the session. */
export const ImagesDailyDoc = defineDoc<ImagesDaily>({
  kind: "officehum.images.daily",
  version: 1,
  checkpointWhen: () => false,
  scope: "session",
  initial: () => ({ day: "", slots: {} }),
});

/** The UTC day of a harness time, `YYYY-MM-DD`. */
export function dayOf(time: number): string {
  return new Date(time).toISOString().slice(0, 10);
}

/**
 * Reserves `slots` for `agent` on `day` in `daily`, unless that would take the agent past `limit`.
 * Slots it already holds count once. Returns how many images the agent may still make when refused.
 */
export function reserve(
  daily: ImagesDaily,
  request: {
    readonly day: string;
    readonly agent: string;
    readonly slots: readonly string[];
    readonly limit: number;
  },
): { readonly reserved: true } | { readonly reserved: false; readonly left: number } {
  if (daily.day !== request.day) {
    daily.day = request.day;
    daily.slots = {};
  }
  const held = daily.slots[request.agent] ?? [];
  const added = request.slots.filter((slot) => !held.includes(slot));
  if (held.length + added.length > request.limit) {
    return { reserved: false, left: Math.max(0, request.limit - held.length) };
  }
  daily.slots[request.agent] = [...held, ...added];
  return { reserved: true };
}

/** Gives back `slots` the agent reserved on `day` and did not fill. */
export function release(
  daily: ImagesDaily,
  request: { readonly day: string; readonly agent: string; readonly slots: readonly string[] },
): void {
  if (daily.day !== request.day) return;
  const held = daily.slots[request.agent];
  if (held === undefined) return;
  daily.slots[request.agent] = held.filter((slot) => !request.slots.includes(slot));
}
