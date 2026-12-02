/**
 * The judge `officehum eval` and `officehum judge-check` grade judged reply assertions with: a pi-ai
 * model, or a judge the host's command line supplies (`HostJudge`) for a ref it recognises. Nothing
 * falls back to another judge.
 */

import type { ModelRef } from "@earendil-works/pi-durable";
import type { EvalModel } from "@officehum/runner";
import type { ReplyJudge } from "@officehum/sdk";
import type { CliDependencies } from "./cli.js";
import { runModels } from "./run.js";

/** A judge ready to grade: a model for `modelJudge`, or a host's judge as it is. */
export type OpenedJudge = EvalModel | ReplyJudge;

/** A judge a host's command line supplies to `eval` and `judge-check` in place of a pi-ai model. */
export interface HostJudge {
  /** The judge a run grades with when `--judge` names none. */
  readonly defaultRef: ModelRef;
  /**
   * The judge `ref` names, ready to grade, or `undefined` when the host does not supply it (it is
   * then a pi-ai model). A judge that cannot answer throws, saying why and how to fix it.
   */
  open(ref: ModelRef): Promise<ReplyJudge | undefined>;
}

export async function openJudge(
  ref: ModelRef,
  dependencies: Pick<CliDependencies, "createRunModels">,
  command: string,
  host?: HostJudge,
): Promise<OpenedJudge> {
  return (await host?.open(ref)) ?? (await runModels(ref, dependencies, command));
}

/** The judge's name as a run prints it: `provider/model`. */
export function judgeName(judge: OpenedJudge): string {
  return "ask" in judge ? judge.model : `${judge.model.provider}/${judge.model.modelId}`;
}
