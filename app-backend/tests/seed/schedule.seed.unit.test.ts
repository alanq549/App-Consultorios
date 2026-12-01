import { beforeEach, describe, expect, it, vi } from "vitest";

const prismaMock = vi.hoisted(() => ({
  userFindUnique: vi.fn(),
  scheduleFindUnique: vi.fn(),
  scheduleCreate: vi.fn(),
}));

vi.mock("../../src/shared/database/prisma", () => ({
  default: {
    user: { findUnique: prismaMock.userFindUnique },
    schedule: {
      findUnique: prismaMock.scheduleFindUnique,
      create: prismaMock.scheduleCreate,
    },
  },
}));

import { seedSchedules } from "../../src/seed/schedule.seed";

describe("seedSchedules", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    prismaMock.userFindUnique.mockImplementation(({ where }: { where: { email: string } }) =>
      Promise.resolve({
        professionalProfile: {
          id: where.email === "juan.cardiologo@test.com" ? 11 : 22,
        },
      }),
    );
    prismaMock.scheduleFindUnique.mockResolvedValue(null);
    prismaMock.scheduleCreate.mockResolvedValue({});
  });

  it("resuelve los perfiles por usuario en vez de asumir IDs fijos", async () => {
    await seedSchedules();

    expect(prismaMock.scheduleCreate).toHaveBeenCalledTimes(4);
    expect(prismaMock.scheduleCreate.mock.calls.map(([call]) => call.data.profileId)).toEqual([
      11, 11, 11, 22,
    ]);
  });
});
