/**
 * The `memory` prompt section: the pinned business-wide records (those a person saved or confirmed,
 * since this part reaches every conversation, customers' included), then the active and unverified
 * records about the conversation's focus subjects, each part newest first and capped, so memory never
 * crowds out the role's own instructions. Anything else is found with `memory_recall`. The section is
 * framed as information, not instructions, and is omitted when there is nothing to show.
 *
 * A record the host's view does not volunteer is counted, not shown: `memory_recall` finds it.
 *
 * It changes as records are saved, so it belongs after the role's stable sections: a host selects
 * the memory extension after the role's.
 *
 * `memorySectionContent` is the one place the content is built, for a focus and a view, so a host
 * showing a person what an agent's prompt would hold (Office Hum's `preview_memory_section`) shows
 * exactly what the section renders.
 */

import {
  type DocumentReader,
  type PromptSection,
  section,
  type ToolExecutionApi,
} from "@earendil-works/pi-durable";
import { tokensOf } from "@officehum/sdk";
import type { MemoryOptions } from "./extension.js";
import { framedRecords, newestFirst, recordLine } from "./format.js";
import type { MemoryRecord } from "./record.js";
import { readFocus, readIndex, readRecords, type TextCodec } from "./storage.js";
import { type MemoryView, visibleIn } from "./view.js";

type Context = Parameters<ToolExecutionApi["commit"]>[1];

/** About 600 tokens of business-wide records. */
export const BUSINESS_TOKENS = 600;
/** About 800 tokens of records about the focus subjects. */
export const FOCUS_TOKENS = 800;

export const MEMORY_SECTION_KEY = "memory";

const SHOWN = new Set<string>(["active", "unverified"]);

/** What the section holds: its text (undefined when there is nothing to show) and those records. */
export interface MemorySectionContent {
  readonly text: string | undefined;
  /** The records the text shows, in its order: business-wide first, then the focus subjects'. */
  readonly records: readonly MemoryRecord[];
}

/** The section, showing only what the host's `viewOf` lets this conversation see. */
export function memorySection(
  options: Pick<MemoryOptions, "viewOf" | "codec"> = {},
): PromptSection {
  return section(MEMORY_SECTION_KEY, async (input, context) => {
    const view = await options.viewOf?.({
      conversationId: input.conversationId,
      read: input.read,
      context,
    });
    const focus = await readFocus(input.read, input.conversationId, context);
    return (
      await memorySectionContent({
        read: input.read,
        focus,
        view,
        context,
        ...(options.codec === undefined ? {} : { codec: options.codec }),
      })
    ).text;
  });
}

/** The section's content for a conversation about `focus` that may see what `view` allows. */
export async function memorySectionContent(input: {
  readonly read: DocumentReader;
  /** The subjects the conversation is about. */
  readonly focus: readonly string[];
  /** What the conversation may see; undefined in a bare harness, which sees every record. */
  readonly view: MemoryView | undefined;
  readonly context: Context;
  /** How the host keeps record text at rest; omitted: as written. */
  readonly codec?: TextCodec;
}): Promise<MemorySectionContent> {
  const { read, view, context, codec } = input;
  const shown = (record: MemoryRecord) => SHOWN.has(record.status) && visibleIn(view, record);
  const volunteered = (record: MemoryRecord) => view?.volunteers?.(record) !== false;
  const index = await readIndex(read, context);
  const pinned = new Set(index.pinned);
  const business = (await readRecords(read, "business", context, codec)).filter(
    (record) => pinned.has(record.id) && shown(record),
  );
  const focus: MemoryRecord[] = [];
  for (const about of input.focus) {
    if (about === "business") continue;
    focus.push(...(await readRecords(read, about, context, codec)).filter(shown));
  }
  const parts = [
    capped("Business-wide:", business, BUSINESS_TOKENS, volunteered),
    capped("About this conversation's subjects:", focus, FOCUS_TOKENS, volunteered),
  ].filter((part) => part !== undefined);
  if (parts.length === 0) return { text: undefined, records: [] };
  return {
    text: framedRecords("the memory section", parts.map((part) => part.text).join("\n\n")),
    records: parts.flatMap((part) => part.records),
  };
}

/**
 * A heading and the newest volunteered records whose lines fit in `tokens`, then how many more there
 * are; undefined when there are none at all.
 */
function capped(
  heading: string,
  records: readonly MemoryRecord[],
  tokens: number,
  volunteered: (record: MemoryRecord) => boolean,
): { readonly text: string; readonly records: readonly MemoryRecord[] } | undefined {
  if (records.length === 0) return undefined;
  const lines: string[] = [];
  const kept: MemoryRecord[] = [];
  let used = 0;
  const shown = records.filter(volunteered);
  for (const record of [...shown].sort(newestFirst)) {
    const line = recordLine(record);
    used += tokensOf(line);
    if (used > tokens) break;
    lines.push(line);
    kept.push(record);
  }
  const older = shown.length - kept.length;
  if (older > 0) lines.push(`(${older} older not shown; find them with memory_recall.)`);
  const asked = records.length - shown.length;
  if (asked > 0) {
    lines.push(
      `(${asked} more not shown here; find ${asked === 1 ? "it" : "them"} with memory_recall.)`,
    );
  }
  return { text: [heading, ...lines].join("\n"), records: kept };
}
