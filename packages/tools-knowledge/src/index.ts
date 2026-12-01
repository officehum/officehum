/**
 * @officehum/tools-knowledge — the portable company knowledge search pack.
 *
 * One tool, `knowledge_search`, that finds passages in the business's own documents through a search
 * the host supplies (`KnowledgeSearch`), and frames each as a company document with its citation. The
 * host decides who may see what; the pack never does. It depends on Pi Durable, pi-ai and pi-schema
 * (peers) and the SDK, never on a host, so the same pack runs in a bare Pi Durable harness. See
 * README.md.
 */

export {
  type FakeKnowledgeSearch,
  type FakeKnowledgeSearchOptions,
  fakeKnowledgeSearch,
} from "./fake.js";
export {
  KNOWLEDGE_PACK_ID,
  KNOWLEDGE_SEARCH,
  type KnowledgePack,
  type KnowledgePackOptions,
  knowledgePack,
  NOTHING_FOUND,
  renderPassages,
} from "./pack.js";
export {
  checkRequest,
  type KnowledgeLookup,
  type KnowledgePassage,
  type KnowledgeRequest,
  type KnowledgeSearch,
  MAX_QUERY_LENGTH,
  MAX_RESULTS,
  type RequestProblem,
} from "./search.js";
