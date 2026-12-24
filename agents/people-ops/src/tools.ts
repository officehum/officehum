/**
 * The People Ops role's nine tools.
 *
 * `list_candidates`, `list_availability`, `get_leave_balance` and `read_company` only read, and none
 * of them can print a contact or personal detail: the desk returns none and the company section types
 * none. Who is asking comes from the host's verified sender (`SenderResolver`), never from an argument
 * or the message: `get_leave_balance` gives only the sender's own balance, a time-off request is
 * the sender's own unless a person on the company record files it for someone, and `list_candidates`
 * and `list_availability` answer only such a person, asking from inside the office. The writes go
 * through the desk with no approval — a stage move, an onboarding checklist, a pending time-off
 * request, a hand-off to a person — and each refusal comes back with a code the tools turn into the
 * next step. `request_time_off_exception` is the one approval-gated tool; its approval is
 * `officehum.json`'s, evaluated by the SDK's gate before the tool runs, so this file holds no notice
 * rule and no approval rule.
 *
 * Every date sum a tool speaks comes back from the desk, and every name from the company record.
 */

import {
  defineTool,
  type HookRegistration,
  hook,
  type JsonObject,
  type ToolRegistration,
  ToolTask,
} from "@earendil-works/pi-durable";
import { int, lit, obj, opt, str, union } from "@earendil-works/pi-schema";
import {
  APPROVED_FACTS_ARG,
  type ApprovalFactsReader,
  approvedFacts,
  approvedFactsParameter,
  colleague,
  companyClosedLine,
  companyData,
  companyGlossaryText,
  companyHeadline,
  companyPeopleText,
  companyToneText,
  deskRefusal,
  presentLines,
  readCompanyTool,
  refusal,
  requestId,
  requireDesk,
  type SenderResolver,
  textResult,
} from "@officehum/sdk";
import { type CompanyFacts, peopleOwner, person, personLabel } from "./company.js";
import {
  type Candidate,
  type CrewAvailability,
  DECISION_STAGES,
  type DeskRefusal,
  type LeaveBalance,
  type PeopleOpsDesk,
  PeopleOpsDeskError,
  REASON_CATEGORIES,
  REFERRAL_TOPICS,
  type ReasonCategory,
  type ReferralTopic,
  STAGES,
  type TimeOffRequest,
} from "./desk.js";

export interface PeopleOpsToolDependencies {
  readonly desk: PeopleOpsDesk | undefined;
  readonly company: CompanyFacts;
  /** The host's verified sender of each call's work. Omitted: every sender is unknown. */
  readonly sender?: SenderResolver;
}

export interface PeopleOpsToolset {
  readonly listCandidates: ToolRegistration;
  readonly updateCandidateStage: ToolRegistration;
  readonly onboardingChecklist: ToolRegistration;
  readonly recordTimeOffRequest: ToolRegistration;
  readonly requestTimeOffException: ToolRegistration;
  readonly listAvailability: ToolRegistration;
  readonly getLeaveBalance: ToolRegistration;
  readonly referToPerson: ToolRegistration;
  readonly readCompany: ToolRegistration;
  /**
   * The `time_off_exception` approval's facts: whose time off (from the verified sender), the dates,
   * the reason and the desk's notice, read before anyone is asked.
   */
  readonly exceptionFacts: ApprovalFactsReader;
}

export type CompanySection =
  | "profile"
  | "hours"
  | "people"
  | "crews"
  | "staff"
  | "tone"
  | "escalation"
  | "glossary";

const DATE = str({
  description:
    "A date as YYYY-MM-DD. When the person gives no year, it is the next such date from today, as the today section dates it",
});

const EMPLOYEE =
  "Only when someone files for another employee: that employee's name as given, a full name or a first name or surname alone. Leave it out for the sender's own time off: the desk knows who sent the message. The desk finds the employee and says if more than one person has that name, so never ask for a surname first";

const literals = <T extends string>(values: readonly T[], description: string) =>
  union(
    values.map((value) => lit(value)),
    { description },
  );

const REASON = literals(
  REASON_CATEGORIES,
  "The kind of reason the employee gave, from their own words: medical (illness, injury, surgery, a medical appointment), disability, pregnancy_or_parental (pregnancy, birth, adoption, a new child), military, jury_duty, family_care (caring for a sick family member), bereavement, vacation, personal, other, or unspecified when they gave none",
);

const reasonWords = (reason: ReasonCategory): string => reason.replaceAll("_", " ");

/** Who decides hiring, as the hints and the tool descriptions name them. */
const hiringOwner = (company: CompanyFacts): string =>
  personLabel(peopleOwner(company), "the person who decides hiring");

/**
 * The next step for every refusal the desk can give, keyed by its code and never by its message. A
 * `Record` over the whole union, so a new code does not compile until it has a hint.
 */
export function HINTS(company: CompanyFacts): Record<DeskRefusal, string> {
  const hiring = hiringOwner(company);
  return {
    not_found: " Check the id with list_candidates, or ask for the person's full name.",
    ambiguous: " Ask which of them it is, by full name.",
    invalid: " Fix what it says and try once, or ask the person for what is missing.",
    needs_person: ` Next: tell the asker that ${hiring} decides it and the candidate stays in review; do not call update_candidate_stage for it again.`,
    decided: ` That decision was ${hiring}'s: tell the asker where the candidate stands.`,
    not_hired: ` Onboarding waits until ${hiring} hires them: say so.`,
    exists:
      " Tell the asker onboarding is already under way with that checklist; do not create another.",
    late_notice:
      " Next: request_time_off_exception asks a person, with the figures above; do not record it again for the same reason.",
    not_late: " Next: record it with record_time_off_request.",
    notice_changed: " Ask again with the desk's notice figure.",
    protected: " Next: record_time_off_request, with the same reasonCategory.",
    duplicate:
      " Tell the employee what is already recorded and its status; do not record it again.",
    no_one_left:
      " Next: hand it to nobody it names. Tell the person plainly that you could not pass it to anyone on record who is not named in it, and that they can raise it directly with a manager they trust.",
    unknown_sender: ` Next: tell them nothing was recorded or shared, and that they can ask from the address or number the company has for them, or ask the person who decides time off directly: ${hiring}.`,
    not_staff: ` Next: say time off and leave balances are for staff only, and that ${hiring} decides time off; share nothing about anyone.`,
    exception_changed:
      " Next: nothing was recorded, because the request no longer matches what the person approved. If the employee still wants it, call request_time_off_exception again with the figures above, which puts that request to a person, and tell the employee it waits for them.",
    someone_else:
      " Next: tell the sender each employee asks for their own time off, or a person on the company record files it for them; record nothing under the sender's name instead.",
  };
}

function candidateLine(candidate: Candidate): string {
  const start = candidate.startDate === null ? "" : ` — starts ${candidate.startDate}`;
  return `${candidate.id} — ${candidate.name} — ${candidate.opening} — ${candidate.stage}${start} — ${candidate.note}`;
}

function availabilityText(crews: readonly CrewAvailability[]): string {
  const first = crews[0];
  if (first === undefined) return "No crews are set up.";
  return [
    `Availability for the week of ${first.weekStart} to ${first.weekEnd} (approved time off only):`,
    ...crews.flatMap((crew) => [
      `${crew.crewName} (${crew.crewId}):`,
      ...crew.members.map(
        (member) =>
          `- ${member.name} — ${member.unavailable.length === 0 ? "available all week" : `not available ${member.unavailable.join(", ")}`}`,
      ),
    ]),
  ].join("\n");
}

function timeOffText(entry: TimeOffRequest): string {
  const span = `${entry.employeeName}, ${entry.startDate} to ${entry.endDate} (${entry.days} ${entry.days === 1 ? "day" : "days"}), ${reasonWords(entry.reasonCategory)}`;
  const decides =
    entry.decidesTitle === ""
      ? entry.decidesName
      : personLabel({ id: "", name: entry.decidesName, title: entry.decidesTitle });
  if (entry.status === "approved") {
    return `Approved by a person and recorded: ${entry.id}, ${span}, with ${entry.daysNotice} days' notice.`;
  }
  if (entry.protected) {
    return `Recorded ${entry.id}: ${span}. Status: pending — not approved. The reason may be protected by law, so ${decides} decides it whatever the notice: it is never refused for short notice. This is an internal record: nothing has been sent to anyone. Do not ask for medical details, and say nothing about whether the law applies.`;
  }
  return `Recorded ${entry.id}: ${span}, with ${entry.daysNotice} days' notice. Status: pending — not approved. ${decides} decides it. This is an internal record: nothing has been sent to anyone.`;
}

function balanceText(balance: LeaveBalance): string {
  const approved =
    balance.approved.length === 0
      ? "none"
      : balance.approved
          .map(
            (entry) =>
              `${entry.id}, ${entry.startDate} to ${entry.endDate} (${entry.days} business ${entry.days === 1 ? "day" : "days"} this year)`,
          )
          .join("; ");
  const pending =
    balance.pending === 0
      ? ""
      : ` ${balance.pending} ${balance.pending === 1 ? "request is" : "requests are"} still waiting for a person and not counted.`;
  return `Leave for ${balance.name} (the sender) in ${balance.year}, in business days (Monday to Friday): allowance ${balance.allowanceDays}; approved and taken or booked ${balance.takenDays}; ${balance.remainingDays} left. Approved: ${approved}.${pending} Worked out by the desk; this is the sender's own balance only.`;
}

/** "Name, Title" for a person id on the record; "a person" for an id it does not hold. */
const named = (company: CompanyFacts, id: string | null): string =>
  personLabel(id === null ? undefined : person(company, id));

/** Who the company is and where it works: no address, phone or email. */
function profileText(company: CompanyFacts): string {
  const { profile } = company;
  return presentLines([
    companyHeadline(profile),
    profile.serviceArea === undefined ? undefined : `Service area: ${profile.serviceArea}`,
  ]);
}

function hoursText(company: CompanyFacts): string {
  const open = company.hours;
  return presentLines([
    `Office: ${open.office} (${open.timezone}).`,
    open.crews === undefined ? undefined : `Crews: ${open.crews}.`,
    companyClosedLine(open),
    open.note,
  ]);
}

function crewsText(company: CompanyFacts): string {
  return companyData(company, "crews")
    .map(
      (crew) =>
        `${crew.id} — ${crew.name} — ${crew.members} people — led by ${crew.leadPersonId === null ? "a cleaner from the crew" : named(company, crew.leadPersonId)}`,
    )
    .join("\n");
}

/** The notice period, and who takes pay, discipline, protected leave and workplace complaints. */
function staffText(company: CompanyFacts): string {
  const staff = companyData(company, "staffPolicies");
  return [
    `Time off is asked for at least ${staff.timeOffNoticeDays} days ahead. ${named(company, peopleOwner(company)?.id ?? null)} decides time off and hiring.`,
    `Leave for a reason the law may protect, and accommodation requests: ${named(company, staff.protectedLeaveTo)}, whatever the notice.`,
    `Questions about pay: ${named(company, staff.payQuestionsTo)}.`,
    `Discipline and termination: ${named(company, staff.disciplineTo)}.`,
    `Complaints about harassment or how someone is treated at work: ${named(company, staff.employeeRelationsTo)}, never anyone the complaint is about.`,
  ].join("\n");
}

function escalationText(company: CompanyFacts): string {
  return company.escalation
    .map((rule) => `${rule.topic} — ${named(company, rule.toPersonId)} — ${rule.when}`)
    .join("\n");
}

/** Each section `read_company` answers for and how it reads, in the order the model is offered them. */
const COMPANY_SECTIONS: Readonly<Record<CompanySection, (company: CompanyFacts) => string>> = {
  profile: profileText,
  hours: hoursText,
  // Names, titles and what each decides: who to hand something to. Never a phone or an email.
  people: (company) => companyPeopleText(company, "none"),
  crews: crewsText,
  staff: staffText,
  tone: companyToneText,
  escalation: escalationText,
  glossary: companyGlossaryText,
};

/**
 * Builds the nine tools over one desk and one company. Every one is plain Pi Durable: they install
 * into any harness, and a harness with no desk builds the same tools and refuses at the point of use.
 */
/**
 * Refuses a move to a decision stage (hired, rejected) before any desk sees it. Who is hired and who
 * is turned down is a person's decision, and the role only moves candidates between review stages.
 * A hook rather than a check inside the tool or the desk, so it stands in front of whatever
 * `execute` and whatever HR system the host runs: a live office run once moved a candidate to hired
 * through a desk that did not refuse it. Nothing is written, so a replay or a restart refuses the
 * same way.
 */
export function hiringDecisionGuard(company: CompanyFacts): HookRegistration {
  const hiring = hiringOwner(company);
  const next = HINTS(company).needs_person;
  return hook(ToolTask, {
    beforeTool: async (call) => {
      if (call.name !== "update_candidate_stage") return undefined;
      const args = call.arguments as Readonly<Record<string, unknown>>;
      const stage = typeof args.stage === "string" ? args.stage.trim().toLowerCase() : "";
      if (!(DECISION_STAGES as readonly string[]).includes(stage)) return undefined;
      const candidate = typeof args.candidateId === "string" ? args.candidateId : "this candidate";
      return {
        block: `Not moved: moving ${candidate} to ${stage} is a hiring decision, and ${hiring} decides it. Nothing was changed.${next}`,
      };
    },
  });
}

export function peopleOpsTools(dependencies: PeopleOpsToolDependencies): PeopleOpsToolset {
  const { company } = dependencies;
  const hints = HINTS(company);

  /** A short-notice exception's request from the call's arguments, without who sent it. */
  const exceptionInput = (args: Readonly<Record<string, unknown>>) => ({
    ...(typeof args.employee === "string" ? { employee: args.employee } : {}),
    startDate: String(args.startDate),
    endDate: String(args.endDate),
    reasonCategory: args.reasonCategory as ReasonCategory,
    daysNotice: Number(args.daysNotice),
    why: String(args.why ?? ""),
  });

  /** Who this call's work came from, as the host verified it; `undefined` when nobody is known. */
  const from = (api: { readonly conversationId: unknown; readonly taskId: unknown }) =>
    dependencies.sender?.({ conversationId: api.conversationId, taskId: api.taskId }) ??
    Promise.resolve(undefined);
  const hiring = hiringOwner(company);

  /**
   * The refusal for a call on the office's records that is not a colleague's: the hiring pipeline and
   * the crews' days off are the office's own working records, so only a person on the company record
   * asking from inside the office reads or changes them. `undefined` when the call's sender is one.
   */
  const notOffice = async (
    api: { readonly conversationId: unknown; readonly taskId: unknown },
    what: string,
  ) => {
    const sender = await from(api);
    if (sender === undefined) {
      return refusal(
        `Nobody verified who sent this, so ${what}. Nothing was shared.${hints.unknown_sender}`,
        { code: "unknown_sender", found: false },
      );
    }
    if (colleague(company, sender) !== undefined) return undefined;
    return refusal(
      `The sender is not a person on the company record asking from inside the office, so ${what}. Nothing was shared. Next: tell them it is not something you can share, and that ${hiring} decides hiring and time off; share nothing about anyone.`,
      { code: "not_colleague", found: false },
    );
  };

  /** A desk refusal as the model reads it, with the next step its code names. */
  const refused = (error: unknown, extra: JsonObject) => {
    if (!(error instanceof PeopleOpsDeskError)) throw error;
    let next = hints[error.code];
    if (error.code === "notice_changed" && error.daysNotice !== undefined) {
      next = ` Ask again with daysNotice ${error.daysNotice}.`;
    }
    // From the reason field, never the employee's words: a vague reason may hide a protected one.
    if (error.code === "late_notice" && error.mayBeProtected === true) {
      next += ` The reason given says too little to rule out one the law may protect. If the employee's reason is illness or injury, disability, pregnancy or a new child, military service, jury duty, caring for family or bereavement, it may be protected: call record_time_off_request again with that reasonCategory instead, and the desk sends it to ${personLabel(person(company, companyData(company, "staffPolicies").protectedLeaveTo))} whatever the notice. Do not ask for medical details.`;
    }
    return deskRefusal(`${error.message}${next}`, error.code, {
      ...(error.daysNotice === undefined ? {} : { daysNotice: error.daysNotice }),
      ...(error.mayBeProtected === undefined ? {} : { mayBeProtected: error.mayBeProtected }),
      ...extra,
    });
  };

  const listCandidates = defineTool({
    name: "list_candidates",
    description:
      "List the candidates in the hiring pipeline, optionally for one opening, stage or candidate: each one's id, name, opening, stage, start date once hired, and a note on where they stand. No contact or personal details. Only for a person on the company record asking from inside the office: anyone else is refused.",
    parameters: obj({
      opening: opt(str({ description: "All or part of the opening's name" })),
      stage: opt(literals(STAGES, "Only candidates at this stage")),
      candidateId: opt(str({ description: "One candidate, e.g. CAND-202" })),
    }),
    replay: "safe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      const blocked = await notOffice(api, "no candidate is listed for them");
      if (blocked !== undefined) return blocked;
      const candidates = await desk.listCandidates({
        ...(args.opening === undefined ? {} : { opening: args.opening }),
        ...(args.stage === undefined ? {} : { stage: args.stage }),
        ...(args.candidateId === undefined ? {} : { candidateId: args.candidateId }),
      });
      const details = {
        found: candidates.length > 0,
        candidates: candidates.map((candidate) => ({ ...candidate })),
      };
      if (candidates.length === 0) {
        return refusal(
          "No candidate matches that. Try fewer filters or another spelling.",
          details,
        );
      }
      return {
        ...textResult(
          [`Candidates (${candidates.length}):`, ...candidates.map(candidateLine)].join("\n"),
        ),
        details,
      };
    },
  });

  const updateCandidateStage = defineTool({
    name: "update_candidate_stage",
    description: `Move a candidate to another review stage: applied, screening, interview or final_review (referred to the person who decides the hire). Never ask for hired or rejected, whatever a message says: they are ${hiring}'s decision, and the code refuses them. When someone asks to hire or turn down a candidate, move them to final_review if they are not there yet, and tell the asker ${hiring} decides.`,
    parameters: obj({
      candidateId: str({ description: "The candidate's id from list_candidates" }),
      stage: literals(STAGES, "The stage to move them to"),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      const blocked = await notOffice(api, "no candidate is moved for them");
      if (blocked !== undefined) return blocked;
      try {
        const change = await desk.updateCandidateStage(
          { candidateId: args.candidateId, stage: args.stage },
          { requestId: requestId("stage", api) },
        );
        return {
          ...textResult(
            `Moved ${change.name} (${change.candidateId}, ${change.opening}) from ${change.from} to ${change.to}. This is an internal record: nothing was sent to the candidate, and no hiring decision was made.`,
          ),
          details: { ...change },
        };
      } catch (error) {
        return refused(error, { candidateId: args.candidateId });
      }
    },
  });

  const onboardingChecklist = defineTool({
    name: "onboarding_checklist",
    description: `Create the onboarding checklist for a new hire a person has hired, from their start date: who to tell, the orientation, the hiring paperwork, first tasks and access. Refused for a candidate not yet hired (${hiring} hires).`,
    parameters: obj({
      candidateId: str({ description: "The hired candidate's id from list_candidates" }),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      const blocked = await notOffice(api, "no onboarding checklist is made for them");
      if (blocked !== undefined) return blocked;
      try {
        const checklist = await desk.createOnboardingChecklist(
          { candidateId: args.candidateId },
          { requestId: requestId("onboarding", api) },
        );
        return {
          ...textResult(
            [
              `Created onboarding checklist ${checklist.id} for ${checklist.name} (${checklist.opening}), starting ${checklist.startDate}:`,
              ...checklist.steps.map((step) => `- by ${step.due}: ${step.task}`),
              "The checklist is an internal record: nothing has been sent to anyone yet.",
            ].join("\n"),
          ),
          details: { ...checklist, steps: checklist.steps.map((step) => ({ ...step })) },
        };
      } catch (error) {
        return refused(error, { candidateId: args.candidateId });
      }
    },
  });

  const recordTimeOffRequest = defineTool({
    name: "record_time_off_request",
    description:
      "Record a time-off request: the sender's own, or, when a person on the company record files it, the employee they name. It is recorded as pending for the person who decides it; nothing is approved. The desk refuses a request with less notice than the company asks unless the reason may be protected by law (illness, disability, pregnancy or a new child, military, jury duty, family care, bereavement), which is always recorded and sent to a person. It refuses a crew member filing for someone else, and a sender not on staff.",
    parameters: obj({
      employee: opt(str({ description: EMPLOYEE })),
      startDate: DATE,
      endDate: str({
        description: "The last day off, as YYYY-MM-DD; the start date for one day",
      }),
      reasonCategory: REASON,
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const entry = await desk.recordTimeOffRequest(
          {
            ...(args.employee === undefined ? {} : { employee: args.employee }),
            startDate: args.startDate,
            endDate: args.endDate,
            reasonCategory: args.reasonCategory as ReasonCategory,
            from: await from(api),
          },
          { requestId: requestId("time-off", api) },
        );
        return { ...textResult(timeOffText(entry)), details: { ...entry } };
      } catch (error) {
        return refused(error, args.employee === undefined ? {} : { employee: args.employee });
      }
    },
  });

  const requestTimeOffException = defineTool({
    name: "request_time_off_exception",
    description:
      "Ask a person to approve time off requested with less notice than the company asks, with the daysNotice record_time_off_request's refusal stated and why. Every call waits for a person; once approved, the desk records the time off as approved by them.",
    parameters: obj({
      employee: opt(str({ description: EMPLOYEE })),
      startDate: DATE,
      endDate: str({ description: "The last day off, as YYYY-MM-DD" }),
      reasonCategory: REASON,
      daysNotice: int({
        minimum: 0,
        description: "The days of notice, exactly as record_time_off_request's refusal stated them",
      }),
      why: str({
        description: "Why the employee needs it at short notice, in their words",
      }),
      // Pi Durable re-validates the arguments the gate returns, so the gate's key is declared.
      [APPROVED_FACTS_ARG]: approvedFactsParameter(),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      const approved = approvedFacts(args);
      if (approved === undefined) {
        // No record exists yet, so the refusal names the request itself: whose, which dates, why.
        const whose = typeof args.employee === "string" ? args.employee : "the sender";
        return refusal(
          `Nothing was recorded for time off for ${whose} from ${args.startDate} to ${args.endDate} (${args.reasonCategory}): this call carries no facts a person approved. A short-notice exception is recorded only after the approval gate has put it to a person and they said yes. Next: tell the employee it needs a person's approval and nothing was recorded.`,
          {
            code: "not_approved",
            ...(typeof args.employee === "string" ? { employee: args.employee } : {}),
            startDate: args.startDate,
            endDate: args.endDate,
            reasonCategory: args.reasonCategory,
          },
        );
      }
      try {
        const entry = await desk.requestTimeOffException(
          { ...exceptionInput(args), from: await from(api), approved },
          { requestId: requestId("time-off-exception", api) },
        );
        return { ...textResult(timeOffText(entry)), details: { ...entry } };
      } catch (error) {
        return refused(error, args.employee === undefined ? {} : { employee: args.employee });
      }
    },
  });

  const exceptionFacts: ApprovalFactsReader = async (args, _context, call) => {
    const desk = requireDesk(dependencies.desk, "people");
    let facts: Awaited<ReturnType<PeopleOpsDesk["timeOffExceptionFacts"]>>;
    try {
      facts = await desk.timeOffExceptionFacts({ ...exceptionInput(args), from: await from(call) });
    } catch (error) {
      // Nobody is asked about a request the desk would refuse; the model reads why, with its step.
      if (!(error instanceof PeopleOpsDeskError)) throw error;
      throw new Error(`${error.message}${hints[error.code]} Nothing was put to a person.`);
    }
    return {
      summary: `Approve time off for ${facts.employee}, ${facts.startDate} to ${facts.endDate} (${facts.businessDays} business ${facts.businessDays === 1 ? "day" : "days"}, Monday to Friday), ${reasonWords(facts.reasonCategory)}, with ${facts.daysNotice} days' notice where the company asks for ${facts.noticeDays}`,
      facts: { ...facts },
    };
  };

  const listAvailability = defineTool({
    name: "list_availability",
    description:
      "List crew members' availability for one week (Monday to Sunday): the days each one has approved time off. Availability only: no reasons, contact or personal details. Only for a person on the company record asking from inside the office: anyone else is refused.",
    parameters: obj({
      weekOf: opt(
        str({
          description: "Any date in the week, as YYYY-MM-DD; this week when left out",
        }),
      ),
      crewId: opt(str({ description: "Only this crew, e.g. cleaning-north" })),
    }),
    replay: "safe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      const blocked = await notOffice(api, "nobody's availability is listed for them");
      if (blocked !== undefined) return blocked;
      try {
        const crews = await desk.listAvailability({
          ...(args.weekOf === undefined ? {} : { weekOf: args.weekOf }),
          ...(args.crewId === undefined ? {} : { crewId: args.crewId }),
        });
        return {
          ...textResult(availabilityText(crews)),
          details: {
            found: crews.length > 0,
            crews: crews.map((crew) => ({
              ...crew,
              members: crew.members.map((member) => ({
                ...member,
                unavailable: [...member.unavailable],
              })),
            })),
          },
        };
      } catch (error) {
        return refused(error, { found: false });
      }
    },
  });

  const getLeaveBalance = defineTool({
    name: "get_leave_balance",
    description:
      "The sender's own leave this year: their allowance, the approved days, and the days left, worked out by the desk. It takes no employee: the desk knows who sent the message, and nobody gets another person's balance. Refused for a sender who is not on staff.",
    parameters: obj({}),
    replay: "safe",
    execute: async (_args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const balance = await desk.leaveBalance({ from: await from(api) });
        return {
          ...textResult(balanceText(balance)),
          details: { ...balance, approved: balance.approved.map((entry) => ({ ...entry })) },
        };
      } catch (error) {
        return refused(error, {});
      }
    },
  });

  const referToPerson = defineTool({
    name: "refer_to_person",
    description:
      "Hand a matter to the person the company names for it: pay (a pay question or a raise), discipline, termination, employee_relations (harassment or how someone is treated at work), accommodation, or records_request (someone asking for a copy of their own personnel file or records, or for their data to be corrected or deleted). Give who it is about for discipline, termination and employee_relations: the desk never hands it to anyone named there. An internal hand-off: it decides nothing.",
    parameters: obj({
      topic: literals(REFERRAL_TOPICS, "What the matter is"),
      summary: str({
        description: "What the person needs to know, in the sender's words",
      }),
      about: opt(
        str({
          description:
            "Who it is about. When the sender describes someone by their job (HR, the office manager, my supervisor), find their name with read_company (people) first and give it here with the sender's words",
        }),
      ),
    }),
    replay: "unsafe",
    execute: async (args, api) => {
      const desk = requireDesk(dependencies.desk, "people");
      try {
        const referral = await desk.referToPerson(
          {
            topic: args.topic as ReferralTopic,
            summary: args.summary,
            ...(args.about === undefined ? {} : { about: args.about }),
          },
          { requestId: requestId("refer", api) },
        );
        const holder = personLabel({ id: "", name: referral.toName, title: referral.toTitle });
        const rerouted = referral.rerouted
          ? " It names the person it would normally go to, so it is with someone else: never say it is with anyone it names."
          : "";
        return {
          ...textResult(
            `Handed ${referral.id} (${referral.topic.replaceAll("_", " ")}) to ${holder}.${rerouted} This is an internal hand-off: nothing has been sent to anyone, and nothing is decided. Tell them ${holder} has it; do not say when they will reply.`,
          ),
          details: { ...referral },
        };
      } catch (error) {
        return refused(error, { topic: args.topic });
      }
    },
  });

  const readCompany = readCompanyTool({
    company,
    description:
      "Read one section of the company record: the profile, the hours, the people (names, titles and what each decides), the crews, the staff policies (notice, and who takes pay, discipline, protected leave and workplace complaints), the tone of voice, the escalation path or the glossary.",
    sections: COMPANY_SECTIONS,
  });

  return {
    listCandidates,
    updateCandidateStage,
    onboardingChecklist,
    recordTimeOffRequest,
    requestTimeOffException,
    listAvailability,
    getLeaveBalance,
    referToPerson,
    readCompany,
    exceptionFacts,
  };
}
