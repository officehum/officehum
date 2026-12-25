/**
 * Who may see a kind of record, or a company document (docs/design/who-may-see-what.md): one rule in
 * code for both, so no caller can widen it.
 *
 * A person is known by what the host verified (`VerifiedSender.person`), never by a name in a message
 * or a tool argument. An owner is in every audience except `"own"`, which nobody is in: such a record
 * is shown to the person it is about, and to nobody else.
 */

import { type CompanyPerson, colleague, type VerifiedSender } from "./company.js";
import {
  RESPONSIBILITY_IDS,
  type ResponsibilitySource,
  type ResponsiblePerson,
  responsible,
} from "./responsibilities.js";

/** A person inside the office, as the rule needs them. */
export interface SenderPerson {
  readonly id: string;
  /** Whether they own the office. */
  readonly owner: boolean;
  /** The departments they work in, from the manifest's `DEPARTMENTS`. */
  readonly departments: readonly string[];
  /** The responsibilities they hold on the company record. */
  readonly responsibilities: readonly string[];
}

/**
 * Who may see something: everyone in the office, only the person it is about, or whoever works in one
 * of these departments, holds one of these responsibilities or is named.
 */
export type Audience =
  | "everyone"
  | "own"
  | {
      readonly departments?: readonly string[];
      readonly responsibilities?: readonly string[];
      readonly people?: readonly string[];
    };

/** Whether `person` is in the audience. Nobody (`undefined`) is in none. */
export function inAudience(audience: Audience, person: SenderPerson | undefined): boolean {
  if (person === undefined || audience === "own") return false;
  if (person.owner || audience === "everyone") return true;
  const shares = (some: readonly string[] | undefined, held: readonly string[]) =>
    some?.some((entry) => held.includes(entry)) === true;
  return (
    shares(audience.departments, person.departments) ||
    shares(audience.responsibilities, person.responsibilities) ||
    audience.people?.includes(person.id) === true
  );
}

/** What `askerOf` reads of a company record: its people, and who holds what. */
export type AskerCompany = ResponsibilitySource<
  CompanyPerson &
    ResponsiblePerson & {
      readonly email?: string;
      readonly phone?: string;
      readonly departments?: readonly string[];
    }
>;

/**
 * The person inside the office a verified sender is. A host that keeps people records says so itself
 * (`sender.person`), on any channel that proves who wrote. For a host that does not, the colleague on
 * the company record: whoever holds `head` owns the office. `undefined` for anyone else.
 */
export function askerOf(
  sender: VerifiedSender | undefined,
  company?: AskerCompany,
): SenderPerson | undefined {
  if (sender?.person !== undefined) return sender.person;
  if (company === undefined) return undefined;
  const person = colleague(company, sender);
  if (person === undefined) return undefined;
  const responsibilities = RESPONSIBILITY_IDS.filter(
    (id) => responsible(company, id)?.id === person.id,
  );
  return {
    id: person.id,
    owner: responsibilities.includes("head"),
    departments: person.departments ?? [],
    responsibilities,
  };
}
