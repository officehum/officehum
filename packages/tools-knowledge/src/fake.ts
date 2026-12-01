/**
 * A host's search for tests: fixed passages, filtered by the request's department and cut to its
 * limit, with every call recorded so a test can see which conversation asked and what for.
 */

import type {
  KnowledgeLookup,
  KnowledgePassage,
  KnowledgeRequest,
  KnowledgeSearch,
} from "./search.js";

export interface FakeKnowledgeSearch extends KnowledgeSearch {
  /** Every call, oldest first. */
  calls(): readonly { readonly lookup: KnowledgeLookup; readonly request: KnowledgeRequest }[];
}

export interface FakeKnowledgeSearchOptions {
  /** What the host would return for a call before the request's filters; default: `passages`. */
  readonly visible?: (lookup: KnowledgeLookup) => readonly KnowledgePassage[];
}

export function fakeKnowledgeSearch(
  passages: readonly KnowledgePassage[] = [],
  options: FakeKnowledgeSearchOptions = {},
): FakeKnowledgeSearch {
  const calls: { lookup: KnowledgeLookup; request: KnowledgeRequest }[] = [];
  return {
    calls: () => [...calls],
    search: async (lookup, request) => {
      calls.push({ lookup, request });
      const visible = options.visible?.(lookup) ?? passages;
      return visible
        .filter(
          (passage) =>
            request.department === undefined || passage.department === request.department,
        )
        .slice(0, request.limit ?? 5);
    },
  };
}
