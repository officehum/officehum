import { describe, expect, it } from "vitest";
import { dayOf, type ImagesDaily, release, reserve } from "./settings.js";

describe("the daily ledger", () => {
  it("counts a call's slots once, starts over on a new day, and gives back unfilled slots", () => {
    const daily: ImagesDaily = { day: "", slots: {} };
    const day = dayOf(Date.UTC(2026, 11, 4, 23, 59));
    expect(day).toBe("2026-12-04");

    expect(reserve(daily, { day, agent: "a", slots: ["c1#1", "c1#2"], limit: 3 })).toEqual({
      reserved: true,
    });
    // A replay of the same call holds the same slots.
    expect(reserve(daily, { day, agent: "a", slots: ["c1#1", "c1#2"], limit: 3 })).toEqual({
      reserved: true,
    });
    expect(reserve(daily, { day, agent: "a", slots: ["c2#1", "c2#2"], limit: 3 })).toEqual({
      reserved: false,
      left: 1,
    });
    // Another agent has its own count.
    expect(reserve(daily, { day, agent: "b", slots: ["c3#1"], limit: 3 }).reserved).toBe(true);

    release(daily, { day, agent: "a", slots: ["c1#2"] });
    expect(daily.slots.a).toEqual(["c1#1"]);

    const tomorrow = dayOf(Date.UTC(2026, 11, 5, 0, 1));
    expect(reserve(daily, { day: tomorrow, agent: "a", slots: ["c4#1"], limit: 1 })).toEqual({
      reserved: true,
    });
    expect(daily).toEqual({ day: "2026-12-05", slots: { a: ["c4#1"] } });
  });
});
