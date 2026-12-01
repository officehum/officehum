/**
 * What the pack asks of its host: a search over the business's own documents that already knows who
 * is asking. The pack never decides who may see a document. The host works out the person behind
 * the call from the call's conversation and task (never from a tool argument) and returns only the
 * passages that person may see.
 */

import { DEPARTMENTS } from "@officehum/sdk";

/** One passage the host found, with where it is. */
export interface KnowledgePassage {
  /** The file's name and the passage's marker, e.g. `handbook.pdf, p. 4`. */
  readonly citation: string;
  readonly fileName: string;
  /** Where in the file: `p. 4`, `s. 2` or `sheet: Prices`. */
  readonly marker: string;
  /** The section the passage sits under, when the file has headings. */
  readonly heading?: string;
  /** The department whose documents it belongs to, one of the SDK's `DEPARTMENTS`. */
  readonly department: string;
  /** Whether the file came from outside the business (an email attachment, say). */
  readonly provenance: "internal" | "external";
  readonly text: string;
  /** Where a person opens the document, as the host links it, e.g. `#knowledge/<file id>`. */
  readonly link?: string;
}

/** What one `knowledge_search` call asks for, checked by the pack before the host sees it. */
export interface KnowledgeRequest {
  readonly query: string;
  /** Only this department's documents. */
  readonly department?: (typeof DEPARTMENTS)[number];
  /** How many passages, 1 to `MAX_RESULTS`; the host's default when omitted. */
  readonly limit?: number;
}

/**
 * Which call is asking: the conversation and task from the tool's own Pi Durable context, passed as
 * the harness gives them so the host can hand them to its sender resolver unchanged.
 */
export interface KnowledgeLookup {
  readonly conversationId: unknown;
  readonly taskId: unknown;
}

/** The host's search. It returns only what the person behind `lookup` may see, best first. */
export interface KnowledgeSearch {
  search(lookup: KnowledgeLookup, request: KnowledgeRequest): Promise<KnowledgePassage[]>;
}

/** The longest question, in characters. */
export const MAX_QUERY_LENGTH = 500;
/** The most passages one call asks for. */
export const MAX_RESULTS = 20;

/** A problem with a request, at the argument it is about. */
export interface RequestProblem {
  readonly path: string;
  readonly message: string;
}

/**
 * A call's arguments as a request, or every problem with them, each at its path. Checked here and
 * not only by the parameters' schema, so a model that gets several wrong is told about all of them.
 */
export function checkRequest(
  args: unknown,
): { readonly request: KnowledgeRequest } | { readonly problems: RequestProblem[] } {
  if (typeof args !== "object" || args === null || Array.isArray(args)) {
    return { problems: [{ path: "", message: "the arguments must be a JSON object" }] };
  }
  const { query, department, limit } = args as Record<string, unknown>;
  const problems: RequestProblem[] = [];
  if (typeof query !== "string" || query.trim() === "" || query.length > MAX_QUERY_LENGTH) {
    problems.push({
      path: "query",
      message: `must be a question of 1 to ${MAX_QUERY_LENGTH} characters`,
    });
  }
  if (
    department !== undefined &&
    !(DEPARTMENTS as readonly unknown[]).includes(department as unknown)
  ) {
    problems.push({ path: "department", message: `must be one of ${DEPARTMENTS.join(", ")}` });
  }
  if (
    limit !== undefined &&
    (typeof limit !== "number" || !Number.isInteger(limit) || limit < 1 || limit > MAX_RESULTS)
  ) {
    problems.push({ path: "limit", message: `must be a whole number from 1 to ${MAX_RESULTS}` });
  }
  if (problems.length > 0) return { problems };
  return {
    request: {
      query: query as string,
      ...(department === undefined
        ? {}
        : { department: department as (typeof DEPARTMENTS)[number] }),
      ...(limit === undefined ? {} : { limit: limit as number }),
    },
  };
}
