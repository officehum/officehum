/**
 * How a role should write and when it should stop, for models that need telling. Ultramarine writes
 * well but at length: a prompt that suits other models makes it list everything a tool returned and
 * add work nobody asked for. Its maker recommends a separate set of instructions for it
 * (https://docs.paperinstruments.com/docs/ultramarine/prompt-tuning), so they live here once, shown
 * only while the role runs on that model, rather than in every role's own files.
 *
 * This is style, never a guardrail: approvals, limits and provenance stay in code.
 */

import type { ModelRef } from "@earendil-works/pi-durable";

/** The key of the section that carries the guidance. */
export const WRITING_SECTION_KEY = "writing";

/** An Ultramarine model, from Paper itself or by a reseller's `vendor/model` id. */
const ULTRAMARINE = /(?:^|\/)ultramarine-/;

const ULTRAMARINE_WRITING = [
  "How to write replies, messages and documents. Your role's own instructions, the company's rules and what the person asks for come first where they differ.",
  "",
  "- Open with the answer. Give what was asked and what the reader needs to act on it, then stop.",
  "- Being brief means no repetition and nothing off the question. It never means leaving out a requested item, a figure, a source, a condition, a name to contact, or what is still waiting on a person.",
  "- When a tool returns more than was asked, give the total and the few items that explain it, and say the rest is available. List everything only when asked to.",
  "- Say each thing once. Leave out background nobody asked for, an account of how you worked, and a closing list of other things you could do. One next step is enough, and only when there is one.",
  '- Write plain, complete sentences. Use no em dashes: write "The day is full, so I can offer Tuesday", not "The day is full — I can offer Tuesday". Do not put a spaced hyphen or a semicolon in their place.',
  "- Use a table or a list only for items the reader will compare or act on one by one, and bold rarely.",
  "",
  "When to stop working: once the request is met and the tools have confirmed it, reply. Do not repeat a check that passed or look up what the answer does not need.",
].join("\n");

/** The writing guidance for a model, or undefined when it needs none. */
export function writingGuidance(model: ModelRef): string | undefined {
  return ULTRAMARINE.test(model.modelId) ? ULTRAMARINE_WRITING : undefined;
}
