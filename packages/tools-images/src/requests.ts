/**
 * The tools' arguments, checked in code. Bounds are stated in the parameter descriptions and
 * enforced here, which reports every problem at once, each with its path, rather than the first the
 * schema meets. A format the settings do not allow is one of those problems, naming the setting.
 */

import {
  FORMAT_NAMES,
  FORMATS,
  type FormatName,
  MAX_DIMENSION,
  MIN_DIMENSION,
  OUTPUT_TYPES,
  type OutputType,
  type Size,
} from "./formats.js";
import { CORNERS, type Corner } from "./processing.js";

export const MAX_PROMPT_LENGTH = 4000;
export const MAX_COUNT = 4;
export const MAX_REFERENCES = 4;
export const MAX_NAME_LENGTH = 100;
export const DEFAULT_LOGO_PADDING = 24;
export const DEFAULT_CORNER: Corner = "bottom_right";

export interface Problem {
  readonly path: string;
  readonly message: string;
}

export interface GenerateRequest {
  readonly prompt: string;
  readonly format: FormatName;
  readonly size: Size;
  readonly count: number;
  readonly referenceFiles: readonly string[];
  readonly name: string | undefined;
}

export type Operation =
  | { readonly kind: "resize"; readonly target: { width: number } | { height: number } }
  | { readonly kind: "crop"; readonly format: FormatName; readonly size: Size }
  | { readonly kind: "convert"; readonly to: OutputType }
  | {
      readonly kind: "logo";
      readonly fileId: string;
      readonly corner: Corner;
      readonly padding: number;
    };

export interface TransformRequest {
  readonly fileId: string;
  readonly operation: Operation;
}

type Checked<T> = { readonly request: T } | { readonly problems: Problem[] };

const OPERATIONS = ["resize", "crop", "convert", "logo"] as const;

export function checkGenerate(
  args: unknown,
  allowedFormats: readonly FormatName[],
): Checked<GenerateRequest> {
  const problems: Problem[] = [];
  const input = record(args);
  const prompt = input.prompt;
  if (typeof prompt !== "string" || prompt.trim() === "" || prompt.length > MAX_PROMPT_LENGTH) {
    problems.push({ path: "prompt", message: `must be 1 to ${MAX_PROMPT_LENGTH} characters` });
  }
  const format = checkFormat(input, "", allowedFormats, problems);
  const count = input.count ?? 1;
  if (!whole(count, 1, MAX_COUNT)) {
    problems.push({ path: "count", message: `must be a whole number from 1 to ${MAX_COUNT}` });
  }
  const references = input.reference_files ?? [];
  if (
    !Array.isArray(references) ||
    references.length > MAX_REFERENCES ||
    references.some((id) => typeof id !== "string" || id === "")
  ) {
    problems.push({
      path: "reference_files",
      message: `must be a list of at most ${MAX_REFERENCES} file ids`,
    });
  }
  const name = input.name;
  if (name !== undefined && (typeof name !== "string" || fileBase(name) === "")) {
    problems.push({
      path: "name",
      message: `must be a file name with letters or digits, at most ${MAX_NAME_LENGTH} characters`,
    });
  }
  if (problems.length > 0 || format === undefined) return { problems };
  return {
    request: {
      prompt: prompt as string,
      format: format.format,
      size: format.size,
      count: count as number,
      referenceFiles: [...new Set(references as string[])],
      name: name === undefined ? undefined : fileBase(name as string),
    },
  };
}

export function checkTransform(
  args: unknown,
  allowedFormats: readonly FormatName[],
): Checked<TransformRequest> {
  const problems: Problem[] = [];
  const input = record(args);
  const fileId = input.file_id;
  if (typeof fileId !== "string" || fileId === "") {
    problems.push({ path: "file_id", message: "must be a file id" });
  }
  const given = OPERATIONS.filter((operation) => input[operation] !== undefined);
  if (given.length !== 1) {
    problems.push({
      path: "",
      message: `give exactly one of resize, crop, convert or logo (got ${given.length === 0 ? "none" : given.join(", ")})`,
    });
    return { problems };
  }
  const operation = checkOperation(
    given[0] as (typeof OPERATIONS)[number],
    input,
    allowedFormats,
    problems,
  );
  if (problems.length > 0 || operation === undefined) return { problems };
  return { request: { fileId: fileId as string, operation } };
}

export function checkView(args: unknown): Checked<{ readonly fileId: string }> {
  const fileId = record(args).file_id;
  if (typeof fileId !== "string" || fileId === "") {
    return { problems: [{ path: "file_id", message: "must be a file id" }] };
  }
  return { request: { fileId } };
}

function checkOperation(
  kind: (typeof OPERATIONS)[number],
  input: Record<string, unknown>,
  allowedFormats: readonly FormatName[],
  problems: Problem[],
): Operation | undefined {
  const value = input[kind];
  if (kind === "convert") {
    if (typeof value !== "string" || !Object.hasOwn(OUTPUT_TYPES, value)) {
      problems.push({ path: "convert", message: "must be png, jpeg or webp" });
      return undefined;
    }
    return { kind, to: value as OutputType };
  }
  const options = record(value);
  if (kind === "resize") {
    const { width, height } = options;
    if ((width === undefined) === (height === undefined)) {
      problems.push({
        path: "resize",
        message: "give width or height (not both): the other side keeps the aspect ratio",
      });
      return undefined;
    }
    const side = width === undefined ? "height" : "width";
    const pixels = width ?? height;
    if (!whole(pixels, MIN_DIMENSION, MAX_DIMENSION)) {
      problems.push({ path: `resize.${side}`, message: dimensionMessage() });
      return undefined;
    }
    return {
      kind,
      target: side === "width" ? { width: pixels as number } : { height: pixels as number },
    };
  }
  if (kind === "crop") {
    const format = checkFormat(options, "crop.", allowedFormats, problems);
    return format === undefined ? undefined : { kind, ...format };
  }
  const { file_id: logoId, corner = DEFAULT_CORNER, padding = DEFAULT_LOGO_PADDING } = options;
  const before = problems.length;
  if (typeof logoId !== "string" || logoId === "") {
    problems.push({ path: "logo.file_id", message: "must be the logo's file id" });
  }
  if (!CORNERS.includes(corner as Corner)) {
    problems.push({ path: "logo.corner", message: `must be one of ${CORNERS.join(", ")}` });
  }
  if (!whole(padding, 0, MAX_DIMENSION)) {
    problems.push({
      path: "logo.padding",
      message: `must be a whole number of pixels from 0 to ${MAX_DIMENSION}`,
    });
  }
  if (problems.length > before) return undefined;
  return { kind, fileId: logoId as string, corner: corner as Corner, padding: padding as number };
}

/** `format` (and for `custom`, `width` and `height`) at `prefix`, checked against the settings. */
function checkFormat(
  input: Record<string, unknown>,
  prefix: string,
  allowedFormats: readonly FormatName[],
  problems: Problem[],
): { format: FormatName; size: Size } | undefined {
  const { format, width, height } = input;
  if (typeof format !== "string" || !FORMAT_NAMES.includes(format as FormatName)) {
    problems.push({
      path: `${prefix}format`,
      message: `must be one of ${FORMAT_NAMES.join(", ")}`,
    });
    return undefined;
  }
  const name = format as FormatName;
  const before = problems.length;
  if (!allowedFormats.includes(name)) {
    problems.push({
      path: `${prefix}format`,
      message: `${name} is not allowed: the images setting \`allowedFormats\` allows ${allowedFormats.join(", ")}`,
    });
  }
  if (name === "custom") {
    if (!whole(width, MIN_DIMENSION, MAX_DIMENSION)) {
      problems.push({ path: `${prefix}width`, message: dimensionMessage() });
    }
    if (!whole(height, MIN_DIMENSION, MAX_DIMENSION)) {
      problems.push({ path: `${prefix}height`, message: dimensionMessage() });
    }
  } else if (width !== undefined || height !== undefined) {
    problems.push({
      path: `${prefix}${width === undefined ? "height" : "width"}`,
      message: `only goes with format custom; ${name} is ${FORMATS[name].width} by ${FORMATS[name].height}`,
    });
  }
  if (problems.length > before) return undefined;
  return {
    format: name,
    size: name === "custom" ? { width: width as number, height: height as number } : FORMATS[name],
  };
}

/** A file name's base: no extension, no path or control characters, at most `MAX_NAME_LENGTH`. */
export function fileBase(name: string): string {
  return name
    .replace(/\.[A-Za-z0-9]{1,5}$/u, "")
    .replace(/[/\\]/gu, "_")
    .replace(/\p{Cc}/gu, "")
    .trim()
    .slice(0, MAX_NAME_LENGTH)
    .replace(/^\.+/u, "");
}

/** The way every refusal for arguments reads. */
export function renderProblems(tool: string, problems: readonly Problem[]): string {
  const lines = problems.map(
    ({ path, message }) => `  ${path === "" ? "(arguments)" : path}: ${message}`,
  );
  return `${tool} refused: the request has ${problems.length} problem(s):\n${lines.join("\n")}`;
}

function dimensionMessage(): string {
  return `must be a whole number of pixels from ${MIN_DIMENSION} to ${MAX_DIMENSION}`;
}

function whole(value: unknown, min: number, max: number): boolean {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function record(value: unknown): Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}
