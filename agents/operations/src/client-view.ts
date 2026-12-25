/**
 * The desk as the person asking may see it. The tools, the approval facts and the schedule decision
 * guard all take their desk from `deskForSender`, so none of them can read past it.
 *
 * A client writing from outside the office reaches the jobs whose contact address is their own, and
 * nobody else's; anyone else outside reaches none. A job that is someone else's is refused in the same
 * words as one that does not exist. A colleague reaches every job.
 *
 * The crews' weeks (hours booked, overtime, days off) are for the people on their list
 * (`officehum.json`'s `crew_weeks`). A client and a colleague who is not on it are not shown them; a
 * colleague who leads a crew may still list that crew's. A crew can be put on a job and a job be moved
 * for either, but the answer never says how full the crew's week is or when it is away: a refusal that
 * would is reworded here, and a receipt leaves it out (`showsCrewWeeks`). The one figure left is the
 * overtime the job needs, because request_overtime has to be called with it.
 */

import {
  isTheirs,
  outsideContact,
  type RecordScope,
  type SenderCall,
  type SenderResolver,
} from "@officehum/sdk";
import { hoursText, type Job, type OperationsDesk, OperationsDeskError } from "./desk.js";

/** The desk one call works on, and whether what it says about a crew's week may be repeated. */
export interface SenderDesk {
  readonly desk: OperationsDesk;
  readonly showsCrewWeeks: boolean;
}

/**
 * The desk for one call: the client's own view for a sender from outside, the jobs without the crews'
 * weeks for a colleague who is not on their list (`scope`), and the whole schedule for everyone else and
 * with no resolver. A resolver that throws gives no desk.
 */
export async function deskForSender(
  desk: OperationsDesk,
  sender: SenderResolver | undefined,
  call: SenderCall,
  scope: RecordScope | undefined,
): Promise<SenderDesk> {
  const contact = await outsideContact(sender, call);
  if (contact !== undefined) return { desk: clientView(desk, contact), showsCrewWeeks: false };
  return scope === undefined || scope.open.includes("crew_weeks")
    ? { desk, showsCrewWeeks: true }
    : { desk: colleagueView(desk, scope), showsCrewWeeks: false };
}

/** Why an assignment needs a person, for a sender who may not know how full the crew's week is. */
export function overtimeNeededText(jobId: string, crewId: string, overtimeHours: number): string {
  const needed = hoursText(overtimeHours);
  return `Needs approval: ${crewId} can take ${jobId} only with ${needed} hours of overtime, which a person approves: call request_overtime with crewId ${crewId}, jobId ${jobId} and hours ${needed}. Nothing was assigned. Tell the sender it needs a person's approval, and nothing about the crew's hours.`;
}

/** Every job, and the week of no crew but one the person asking leads. */
function colleagueView(desk: OperationsDesk, scope: RecordScope): OperationsDesk {
  return withoutCrewWeeks(desk, {
    listJobs: (filter) => desk.listJobs(filter),
    checkJob: async (jobId) => {
      const wanted = jobId.trim().toLowerCase();
      if ((await desk.listJobs()).some((job) => job.id.toLowerCase() === wanted)) return;
      throw new OperationsDeskError(
        "not_found",
        `No job has the id ${JSON.stringify(jobId)}. Nothing was changed. Next: find it with list_jobs, by date, crew or client.`,
      );
    },
    listCrews: async (options) => {
      const led = (await desk.listCrews(options)).filter(({ leadPersonId }) =>
        isTheirs(scope, { personId: null, leadPersonId }),
      );
      if (led.length > 0) return led;
      throw new OperationsDeskError(
        "crews_private",
        "The person asking leads no crew, and crews' weeks are not open to them. Nothing was shown. Next: say so, and that the person the handbook names for scheduling can help. A crew they name can still be put on a job with assign_crew.",
      );
    },
  });
}

/** The desk narrowed to the jobs whose contact address is `contact`, whole and ignoring case. */
function clientView(desk: OperationsDesk, contact: string): OperationsDesk {
  const address = contact.trim().toLowerCase();
  const theirs = (job: Job): boolean =>
    address !== "" && job.contactEmail?.trim().toLowerCase() === address;

  /** The sender's own jobs. Throws when they have none, so no tool suggests another search. */
  const ownJobs = async (): Promise<readonly Job[]> => {
    const jobs = (await desk.listJobs()).filter(theirs);
    if (jobs.length === 0) {
      throw new OperationsDeskError(
        "not_found",
        "This message came from outside the office, and no job is on this sender's account: their address is no client's contact on the schedule. Nothing was read or recorded. Tell them nothing about any client, job or crew's week. Next: take down what they need and say who it is for.",
      );
    }
    return jobs;
  };

  /** Refuses a job that is not the sender's before the desk is asked for anything about it. */
  const checkOwn = async (jobId: string): Promise<void> => {
    const wanted = jobId.trim();
    if ((await ownJobs()).some((job) => job.id === wanted)) return;
    throw new OperationsDeskError(
      "not_found",
      `No job ${JSON.stringify(jobId)} is on this sender's account. Nothing was read or recorded. Next: find what is theirs with list_jobs, and say nothing about any other client.`,
    );
  };

  return withoutCrewWeeks(desk, {
    async listJobs(filter) {
      await ownJobs();
      return (await desk.listJobs(filter)).filter(theirs);
    },
    checkJob: checkOwn,
    async listCrews() {
      await ownJobs();
      throw new OperationsDeskError(
        "crews_private",
        "Crews' weeks are not shown outside the office, and this message came from outside it. Nothing was read. Next: if the sender named a crew for their own job, ask for it with assign_crew; otherwise hand it to the person the handbook names for scheduling. Tell the sender nothing about how busy any crew is or when it is away.",
      );
    },
  });
}

/** What a view of the desk may read, and `checkJob`, which refuses a job outside it. */
interface Reach extends Pick<OperationsDesk, "listJobs" | "listCrews"> {
  checkJob(jobId: string): Promise<void>;
}

/** The desk with nothing about a crew's week in what a write answers. */
function withoutCrewWeeks(desk: OperationsDesk, reach: Reach): OperationsDesk {
  const { listJobs, listCrews, checkJob } = reach;

  /**
   * Runs a write on a job in reach, and answers in `instead`'s words when the desk's refusal
   * would describe a crew's week. A day off and a full week share one code, so they read the same.
   */
  const hidingCrewWeek = async <T>(
    write: () => Promise<T>,
    instead: (refusal: OperationsDeskError) => OperationsDeskError | undefined,
  ): Promise<T> => {
    try {
      return await write();
    } catch (error) {
      if (!(error instanceof OperationsDeskError)) throw error;
      throw instead(error) ?? error;
    }
  };

  const closedDate =
    (input: { readonly jobId: string; readonly newDate: string }) =>
    ({ code }: OperationsDeskError): OperationsDeskError | undefined =>
      code === "time_off" || code === "over_cap_move"
        ? new OperationsDeskError(
            "crews_private",
            `${input.jobId.trim()} cannot move to ${input.newDate.trim()}: that date is not open for it. Nothing was moved. Next: ask the sender for another date, or hand it to the person the handbook names for scheduling.`,
          )
        : undefined;

  const crewUnavailable =
    (input: { readonly jobId: string; readonly crewId: string }) =>
    (refusal: OperationsDeskError): OperationsDeskError | undefined => {
      const { code, overtimeHoursNeeded: needed } = refusal;
      // The job is there (`checkJob`), so what was not found is the crew, and the desk lists them all.
      if (code === "not_found") {
        return new OperationsDeskError(
          code,
          `No crew has the id ${JSON.stringify(input.crewId)}. Nothing was assigned. Next: hand it to the person the handbook names for scheduling, and name no crew to the sender.`,
        );
      }
      if (code === "over_cap" && needed !== undefined) {
        const text = overtimeNeededText(input.jobId.trim(), input.crewId.trim(), needed);
        return new OperationsDeskError(code, text, needed);
      }
      if (code === "time_off" || code === "over_cap") {
        return new OperationsDeskError(
          "crews_private",
          `${input.crewId.trim()} cannot take ${input.jobId.trim()} on its date. Nothing was assigned. Next: hand it to the person the handbook names for scheduling, and do not tell the sender why.`,
        );
      }
      if (code === "changed") {
        return new OperationsDeskError(
          "crews_private",
          `This is not the overtime the person approved: ${input.jobId.trim()} or the crew changed after it was put to them. Nothing was recorded. Next: say it was not done, and hand it to the person the handbook names for scheduling.`,
        );
      }
      return undefined;
    };

  return {
    listJobs,
    listCrews,
    async assignCrew(input, options) {
      await checkJob(input.jobId);
      return hidingCrewWeek(() => desk.assignCrew(input, options), crewUnavailable(input));
    },
    async requestOvertime(input, options) {
      await checkJob(input.jobId);
      return hidingCrewWeek(() => desk.requestOvertime(input, options), crewUnavailable(input));
    },
    async rescheduleJob(input, options) {
      await checkJob(input.jobId);
      return hidingCrewWeek(() => desk.rescheduleJob(input, options), closedDate(input));
    },
    async requestContractReschedule(input, options) {
      await checkJob(input.jobId);
      return hidingCrewWeek(
        () => desk.requestContractReschedule(input, options),
        closedDate(input),
      );
    },
    async recordCallout(input, options) {
      await checkJob(input.jobId);
      return desk.recordCallout(input, options);
    },
  };
}
