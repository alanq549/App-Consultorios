import { describe, expect, it } from "vitest";
import { buildAppointmentSeedLookup } from "@/seed/appointment-seed-identity";

describe("appointment seed identity", () => {
  it("does not reuse a same-hour appointment from a different civil date", () => {
    const lookup = buildAppointmentSeedLookup({
      clientProfileId: 11,
      professionalProfileId: 22,
      serviceId: 33,
      startMin: 600,
      civilDate: new Date("2026-12-03T00:00:00.000Z"),
    });
    const range = lookup.date as { gte: Date; lt: Date };
    const existingOnSeedDate = new Date("2026-12-03T00:00:00.000Z");
    const sameHourAnotherDay = new Date("2026-12-04T00:00:00.000Z");
    const isInSeedDay = (date: Date) => date >= range.gte && date < range.lt;

    expect(isInSeedDay(existingOnSeedDate)).toBe(true);
    expect(isInSeedDay(sameHourAnotherDay)).toBe(false);
    expect(lookup).toMatchObject({
      clientProfileId: 11,
      professionalProfileId: 22,
      serviceId: 33,
      startMin: 600,
      status: { not: "CANCELLED" },
    });
  });
});
