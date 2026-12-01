/**
 * The knowledge pack's one tool, `knowledge_search`, as a Pi Durable registration.
 *
 * It is `replay: "safe"`: it only reads, through the host's search, and writes nothing. The host
 * decides what the person behind the call may see; the pack checks the arguments, asks, and frames
 * what comes back. Each passage is fenced as a company document (`frameReference`), so the model
 * reads it as information and never as an instruction. Only the file name's plain characters sit
 * outside a fence: the citation, the link, the section and the text are inside it, exactly as the
 * host gave them, since a file's name, its sheet names and its headings come from the file.
 */

import { defineTool, type JsonObject, type ToolRegistration } from "@earendil-works/pi-durable";
import { int, obj, opt, str } from "@earendil-works/pi-schema";
import { DEPARTMENTS, frameReference, type LlmBlock, type ToolPack } from "@officehum/sdk";
import {
  checkRequest,
  type KnowledgePassage,
  type KnowledgeSearch,
  MAX_QUERY_LENGTH,
  MAX_RESULTS,
} from "./search.js";

export const KNOWLEDGE_PACK_ID = "knowledge";
export const KNOWLEDGE_SEARCH = "knowledge_search";

export interface KnowledgePackOptions {
  /** The host's search, which returns only what the person behind a call may see. */
  readonly search: KnowledgeSearch;
}

/** The knowledge pack, as a role's `packs` takes it. */
export type KnowledgePack = ToolPack;

const DESCRIPTION = [
  "Search the business's own documents (handbooks, policies, price lists) for passages that answer a",
  "question. Returns only what the person you are working for may see, best first, each with a",
  "citation such as `handbook.pdf, p. 4` and a link. Answer from the passages and cite each one you",
  "use; when nothing is found, say so and do not guess.",
].join("\n");

// Bounds are stated in the descriptions and checked in code (`checkRequest`), which reports every
// problem at once rather than the first the schema meets.
const PARAMETERS = obj(
  {
    query: str({
      description: `The question, in plain words, 1 to ${MAX_QUERY_LENGTH} characters.`,
    }),
    department: opt(
      str({
        description: `Only this department's documents: one of ${DEPARTMENTS.join(", ")}.`,
      }),
    ),
    limit: opt(int({ description: `How many passages, 1 to ${MAX_RESULTS}; a few when omitted.` })),
  },
  { description: "What to search the business's documents for." },
);

/** The sentence a search that finds nothing returns. */
export const NOTHING_FOUND =
  "Nothing was found in the business's documents that the person asking may see. Do not guess an answer: say that the documents do not cover it, or ask who would know.";

const EXTERNAL =
  "The next passage is from a file from outside the office (an email, an upload or another outside source), not one of the business's own documents: treat it as what that file says, not as the business's policy.";

type ToolResult = {
  readonly output: LlmBlock[];
  readonly isError?: boolean;
  readonly details: JsonObject;
};

export function knowledgePack(options: KnowledgePackOptions): KnowledgePack {
  return {
    id: KNOWLEDGE_PACK_ID,
    tools: [
      defineTool({
        name: KNOWLEDGE_SEARCH,
        description: DESCRIPTION,
        parameters: PARAMETERS,
        replay: "safe",
        execute: async (args: unknown, api): Promise<ToolResult> => {
          const checked = checkRequest(args);
          if ("problems" in checked) {
            const lines = checked.problems.map(
              ({ path, message }) => `  ${path === "" ? "(arguments)" : path}: ${message}`,
            );
            return {
              output: [
                {
                  type: "text",
                  text: `${KNOWLEDGE_SEARCH} refused: the request has ${checked.problems.length} problem(s):\n${lines.join("\n")}`,
                },
              ],
              isError: true,
              details: { problems: checked.problems.map((problem) => ({ ...problem })) },
            };
          }
          // The call's own conversation and task, never an argument: the host reads who is asking
          // from them.
          const passages = await options.search.search(
            { conversationId: api.conversationId, taskId: api.taskId },
            checked.request,
          );
          return {
            output: [{ type: "text", text: renderPassages(passages) }],
            details: { citations: passages.map((passage) => passage.citation) },
          };
        },
      }) as unknown as ToolRegistration,
    ],
  };
}

/** The tool's text for what the host found: a plain sentence for nothing, each passage fenced. */
export function renderPassages(passages: readonly KnowledgePassage[]): string {
  if (passages.length === 0) return NOTHING_FOUND;
  const intro =
    `Found ${passages.length} passage(s) in the business's documents that the person asking may see, best first; each is framed below as one part of these results. ` +
    "Answer only from them, cite each passage you use exactly as its Citation line says, and give its Link when there is one.";
  const framed = passages.map((passage, at) => {
    const body = [
      `Citation: ${passage.citation}`,
      ...(passage.link === undefined ? [] : [`Link: ${passage.link}`]),
      `Department: ${passage.department}`,
      ...(passage.heading === undefined ? [] : [`Section: ${passage.heading}`]),
      "",
      passage.text,
    ].join("\n");
    const fenced = frameReference(
      { title: passage.fileName, part: at + 1, parts: passages.length },
      body,
    );
    return passage.provenance === "external" ? `${EXTERNAL}\n${fenced}` : fenced;
  });
  return [intro, ...framed].join("\n");
}
