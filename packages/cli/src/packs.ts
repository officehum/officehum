/**
 * The tool packs an office gives its roles: tools a role declares in its manifest with
 * `"pack"` and the office supplies. There are two: the data pack (`@officehum/tools-data`), questions
 * over spreadsheets and exports answered by DuckDB, and charts; and the knowledge pack
 * (`@officehum/tools-knowledge`), passages of the business's own documents found through a search
 * the host supplies, which already knows who is asking.
 *
 * The data pack is an optional peer of the CLI: its engine is tens of megabytes, so it is imported
 * only when an office file or an eval asks for it, and then only its light entry, which defines the
 * tools and loads the engine at a tool's first call. An eval's pack tools are stubs, so its engine
 * never loads at all.
 *
 * The knowledge pack is light (one tool, no engine), so it is an ordinary dependency, as is the web
 * research pack (`@officehum/tools-web`): searching the public web and reading pages safely.
 */
import {
  type AgentManifest,
  outsideContact,
  type SenderResolver,
  type ToolPack,
  type VersionedFileStore,
} from "@officehum/sdk";
import { type KnowledgeSearch, knowledgePack } from "@officehum/tools-knowledge";
import { fakeSearch, type Transport, webPack } from "@officehum/tools-web";

/** The packs `officehum eval --pack` and an office file can give a role, by id. */
export const OFFICE_PACKS = ["data", "knowledge", "web"] as const;

type DataPackModule = typeof import("@officehum/tools-data/pack");

/** The data pack's light entry, or an error saying how to install it. */
export async function importDataPack(): Promise<DataPackModule> {
  try {
    return await import("@officehum/tools-data/pack");
  } catch (error) {
    throw new Error(
      `The data pack (@officehum/tools-data) could not be loaded: ${error instanceof Error ? error.message : String(error)}. Install it beside @officehum/cli (npm install @officehum/tools-data), or remove "data" from the office file.`,
      { cause: error },
    );
  }
}

/** Whether a role's manifest declares a tool from the data pack. */
export function declaresDataTools(data: DataPackModule, manifest: AgentManifest): boolean {
  return manifest.tools.some((tool) => tool.pack === data.DATA_PACK_ID);
}

/** The host's files as one call may use them; a pack names its conversation in text. */
export type FilesFor = (call: {
  readonly taskId: string;
  readonly conversationId: string;
}) => Promise<VersionedFileStore>;

/**
 * The data pack for one role, over the office's files, recording the role as the author of each file
 * it saves. `filesFor` is undefined in an eval: the tools are stubs there and read nothing.
 *
 * The office's files are the whole office's, so work the host's `sender` says came from outside the
 * office is given none of them.
 */
export function dataPackFor(
  data: DataPackModule,
  manifest: AgentManifest,
  filesFor: FilesFor | undefined,
  sender?: SenderResolver,
): ToolPack {
  return data.dataPack({
    // The pack names a conversation in text; a sender resolver knows it by its number.
    filesFor: async ({ taskId, conversationId }) =>
      (await outsideContact(sender, { taskId, conversationId: Number(conversationId) })) ===
      undefined
        ? filesFor?.({ taskId, conversationId })
        : undefined,
    createdBy: `role:${manifest.id}`,
  });
}

/** A search that finds nothing: an eval's, whose pack tools are stubs and never search. */
const NO_SEARCH: KnowledgeSearch = { search: async () => [] };

/**
 * The knowledge pack over the host's search, which returns only what the person behind a call may
 * see. Omitted in an eval: the tools are stubs there and search nothing.
 */
export function knowledgePackFor(search: KnowledgeSearch = NO_SEARCH): ToolPack {
  return knowledgePack({ search });
}

/** A transport that answers nothing: an eval's web pack never reaches the web. */
const NO_WEB: Transport = async () => {
  throw new Error("An eval reads no web page: its web tools are stubs.");
};

/**
 * The web research pack for one role in an eval: over a search engine that finds nothing and a
 * transport that answers nothing, auditing nowhere. The tools are stubs there, so neither is reached;
 * they keep a slip from ever reaching the network.
 */
export function evalWebPack(manifest: AgentManifest): ToolPack {
  return webPack({
    search: fakeSearch([]),
    agent: manifest.id,
    audit: () => undefined,
    fetch: { transport: NO_WEB, resolve: async () => [] },
  });
}
