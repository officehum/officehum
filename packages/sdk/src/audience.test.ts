import { describe, expect, it } from "vitest";
import { type AskerCompany, askerOf, inAudience, type SenderPerson } from "./audience.js";

const person = (over: Partial<SenderPerson> = {}): SenderPerson => ({
  id: "noah-kim",
  owner: false,
  departments: ["front-office"],
  responsibilities: ["scheduling"],
  ...over,
});

describe("inAudience", () => {
  it("takes the owner into every audience but a record that is its person's own", () => {
    const owner = person({ owner: true, departments: [], responsibilities: [] });
    expect(inAudience("everyone", owner)).toBe(true);
    expect(inAudience({ departments: ["finance"] }, owner)).toBe(true);
    expect(inAudience({}, owner)).toBe(true);
    expect(inAudience("own", owner)).toBe(false);
  });

  it("takes nobody the office does not know, whatever the audience", () => {
    for (const audience of ["everyone", "own", { people: ["noah-kim"] }, {}] as const) {
      expect(inAudience(audience, undefined)).toBe(false);
    }
  });

  it("takes a colleague by a department, a responsibility or their name, each enough alone", () => {
    expect(inAudience("everyone", person())).toBe(true);
    expect(inAudience({ departments: ["finance", "front-office"] }, person())).toBe(true);
    expect(inAudience({ responsibilities: ["scheduling"] }, person())).toBe(true);
    expect(inAudience({ people: ["noah-kim"] }, person())).toBe(true);
    expect(
      inAudience(
        { departments: ["finance"], responsibilities: ["billing"], people: ["eileen-hart"] },
        person(),
      ),
    ).toBe(false);
    expect(inAudience({}, person())).toBe(false);
  });
});

describe("askerOf", () => {
  const company: AskerCompany = {
    people: [
      { id: "dana-whitfield", name: "Dana Whitfield", title: "Managing Director" },
      {
        id: "eileen-hart",
        name: "Eileen Hart",
        title: "Finance and Billing",
        email: "eileen@northwind.example",
        departments: ["finance"],
      },
    ],
  };

  it("is the person the host verified, also on a channel whose text is outside data", () => {
    const known = person();
    expect(askerOf({ origin: "internal", channel: "gateway", contact: "x", person: known })).toBe(
      known,
    );
    expect(askerOf({ origin: "external", channel: "teams", contact: "x", person: known })).toBe(
      known,
    );
  });

  it("is the colleague on the company record for a host that keeps no people records", () => {
    const from = (contact: string) =>
      askerOf({ origin: "internal", channel: "chat", contact }, company);
    expect(from("eileen@northwind.example")).toEqual({
      id: "eileen-hart",
      owner: false,
      departments: ["finance"],
      responsibilities: ["billing"],
    });
    expect(from("dana-whitfield")).toMatchObject({ owner: true, departments: [] });
    expect(from("nobody")).toBeUndefined();
  });

  it("is nobody for an outside address, even a colleague's own, and for no sender", () => {
    expect(
      askerOf(
        { origin: "external", channel: "email", contact: "eileen@northwind.example" },
        company,
      ),
    ).toBeUndefined();
    expect(askerOf(undefined, company)).toBeUndefined();
    expect(
      askerOf({ origin: "internal", channel: "chat", contact: "eileen-hart" }),
    ).toBeUndefined();
  });
});
