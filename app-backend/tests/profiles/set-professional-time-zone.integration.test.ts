/// ARCHIVO: tests/profiles/set-professional-time-zone.integration.test.ts
/// Prueba de integración contra PostgreSQL del flujo de cambio de zona horaria (Fase 6, D0-9 / P2).
///
/// Verifica, sobre la implementación Prisma real, que la guarda de la transacción
/// `lock → consulta de citas → update` no aplique el fallback UTC a citas que no pueden datarse:
/// - una fila legacy **canónica** (medianoche UTC, sin instantes) con fin futuro bloquea el cambio
///   (`ProfessionalTimeZoneLockedError`);
/// - una fila **no canónica** sin instantes —que el fallback vería como pasada— bloquea el cambio
///   (`UnresolvedActiveAppointmentsError`) en lugar de permitirlo;
/// - una fila con **instantes mixtos** también lo bloquea;
/// - sin citas activas, el cambio se persiste.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import prisma from "@/shared/database/prisma";
import { PrismaProfessionalProfileRepository } from "@/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository";
import { SetProfessionalTimeZoneUseCase } from "@/modules/profiles/application/use-cases/set-professional-time-zone.use-case";
import {
  ProfessionalTimeZoneLockedError,
  UnresolvedActiveAppointmentsError,
} from "@/modules/profiles/domain/profile-errors";

const SUITE_TIMEOUT_MS = 30_000;

describe("SetProfessionalTimeZone — integridad temporal de citas activas (PostgreSQL)", () => {
  const useCase = new SetProfessionalTimeZoneUseCase(
    new PrismaProfessionalProfileRepository(),
  );

  const userIds: number[] = [];
  const tenantIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];
  const specialtyIds: number[] = [];
  let participantGuestId: number;

  let tenantId: number;
  let specialtyId: number;

  beforeAll(async () => {
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }

    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const specialty = await prisma.specialty.create({
      data: { name: `TZInteg ${unique}`, isActive: true },
      select: { id: true },
    });
    specialtyId = specialty.id;
    specialtyIds.push(specialty.id);

    const tenant = await prisma.tenant.create({
      data: { name: `Tenant TZ ${unique}`, slug: `tenant-tz-${unique}`, status: "ACTIVE" },
      select: { id: true },
    });
    tenantId = tenant.id;
    tenantIds.push(tenant.id);
    participantGuestId = (await prisma.guestClient.create({
      data: { name: `TZ fixture ${Date.now()}`, email: `tz-fixture-${Date.now()}@test.invalid` },
      select: { id: true },
    })).id;
  }, SUITE_TIMEOUT_MS);

  afterAll(async () => {
    if (serviceIds.length > 0) {
      await prisma.appointment
        .deleteMany({ where: { serviceId: { in: serviceIds } } })
        .catch(() => {});
      if (participantGuestId) await prisma.guestClient.deleteMany({ where: { id: participantGuestId } }).catch(() => {});
      await prisma.service
        .deleteMany({ where: { id: { in: serviceIds } } })
        .catch(() => {});
    }
    if (affiliationIds.length > 0) {
      await prisma.professionalTenantAffiliation
        .deleteMany({ where: { id: { in: affiliationIds } } })
        .catch(() => {});
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
    if (tenantIds.length > 0) {
      await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } }).catch(() => {});
    }
    if (specialtyIds.length > 0) {
      await prisma.specialty
        .deleteMany({ where: { id: { in: specialtyIds } } })
        .catch(() => {});
    }
  }, SUITE_TIMEOUT_MS);

  /// Profesional aprobado con `timeZone: "UTC"`, afiliado ACTIVE, con una oferta activa.
  async function createProfessional(): Promise<{
    userId: number;
    profileId: number;
    serviceId: number;
  }> {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const user = await prisma.user.create({
      data: { email: `tz-pro-${unique}@test.invalid`, password: "hash", role: "PROFESSIONAL" },
      select: { id: true },
    });
    userIds.push(user.id);

    const profile = await prisma.professionalProfile.create({
      data: {
        userId: user.id,
        name: `Dr. TZ ${unique}`,
        description: "Perfil para prueba de cambio de zona",
        verificationStatus: "APPROVED",
        timeZone: "UTC",
      },
      select: { id: true },
    });

    await prisma.tenantMembership.create({
      data: { userId: user.id, tenantId, role: "OWNER", status: "ACTIVE" },
    });

    const affiliation = await prisma.professionalTenantAffiliation.create({
      data: { professionalProfileId: profile.id, tenantId, status: "ACTIVE" },
      select: { id: true },
    });
    affiliationIds.push(affiliation.id);

    const service = await prisma.service.create({
      data: {
        name: `Servicio TZ ${unique}`,
        description: "Oferta para prueba de zona horaria",
        durationMin: 30,
        price: "100.00",
        profileId: profile.id,
        affiliationId: affiliation.id,
        specialtyId,
      },
      select: { id: true },
    });
    serviceIds.push(service.id);

    return { userId: user.id, profileId: profile.id, serviceId: service.id };
  }

  /// Cita activa (`PENDING`) con los campos temporales indicados; el resto queda por defecto.
  function createAppointment(
    profileId: number,
    serviceId: number,
    data: {
      date: Date;
      startMin: number;
      endMin: number;
      startsAt?: Date | null;
      endsAt?: Date | null;
    },
  ): Promise<{ id: number }> {
    return prisma.appointment.create({
      data: { guestId: participantGuestId, professionalProfileId: profileId, serviceId, status: "PENDING", ...data },
      select: { id: true },
    });
  }

  async function timeZoneOf(profileId: number): Promise<string | null> {
    const profile = await prisma.professionalProfile.findUnique({
      where: { id: profileId },
      select: { timeZone: true },
    });
    return profile?.timeZone ?? null;
  }

  it(
    "bloquea el cambio con una cita legacy canónica activa (fin futuro)",
    async () => {
      const { userId, profileId, serviceId } = await createProfessional();
      const future = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000);
      const futureMidnight = new Date(
        Date.UTC(future.getUTCFullYear(), future.getUTCMonth(), future.getUTCDate()),
      );

      const appointment = await createAppointment(profileId, serviceId, {
        date: futureMidnight,
        startMin: 540,
        endMin: 600,
      });

      try {
        await expect(
          useCase.execute(userId, { timeZone: "America/Mexico_City" }),
        ).rejects.toThrow(ProfessionalTimeZoneLockedError);
        expect(await timeZoneOf(profileId)).toBe("UTC");
      } finally {
        await prisma.appointment.delete({ where: { id: appointment.id } });
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "bloquea el cambio con una cita no canónica sin instantes (el fallback la vería pasada)",
    async () => {
      const { userId, profileId, serviceId } = await createProfessional();
      // Fecha no canónica (no medianoche UTC) en el pasado: el antiguo COALESCE habría interpretado
      // el fin como pasado y habría permitido el cambio. Al no poder datarse, debe bloquearse.
      const appointment = await createAppointment(profileId, serviceId, {
        date: new Date("2020-01-01T12:00:00.000Z"),
        startMin: 540,
        endMin: 600,
      });

      try {
        await expect(
          useCase.execute(userId, { timeZone: "America/Mexico_City" }),
        ).rejects.toThrow(UnresolvedActiveAppointmentsError);
        expect(await timeZoneOf(profileId)).toBe("UTC");
      } finally {
        await prisma.appointment.delete({ where: { id: appointment.id } });
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "bloquea el cambio con instantes mixtos (startsAt presente, endsAt ausente)",
    async () => {
      const { userId, profileId, serviceId } = await createProfessional();
      const appointment = await createAppointment(profileId, serviceId, {
        date: new Date("2020-01-01T00:00:00.000Z"),
        startMin: 540,
        endMin: 600,
        startsAt: new Date("2020-01-01T09:00:00.000Z"),
        endsAt: null,
      });

      try {
        await expect(
          useCase.execute(userId, { timeZone: "America/Mexico_City" }),
        ).rejects.toThrow(UnresolvedActiveAppointmentsError);
        expect(await timeZoneOf(profileId)).toBe("UTC");
      } finally {
        await prisma.appointment.delete({ where: { id: appointment.id } });
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "permite el cambio cuando no hay citas activas",
    async () => {
      const { userId, profileId } = await createProfessional();

      const result = await useCase.execute(userId, { timeZone: "America/Mexico_City" });

      expect(result).toEqual({ timeZone: "America/Mexico_City" });
      expect(await timeZoneOf(profileId)).toBe("America/Mexico_City");
    },
    SUITE_TIMEOUT_MS,
  );
});
