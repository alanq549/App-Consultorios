/// ARCHIVO: tests/appointments/appointment-dst.http.test.ts
/// Pruebas de integración HTTP de la semántica DST en reserva y disponibilidad (P1, D0-8).
///
/// Reproducen el defecto P1 de extremo a extremo: una reserva cuya duración cruza el cambio a
/// horario de verano de `America/New_York` debe registrar su fin real (`endsAt`/`endMin`), no la
/// suma nominal de minutos locales, y debe impedir que otra cita con instantes solapados se ofrezca
/// en disponibilidad o se acepte al reservar.
///
/// La fecha objetivo se calcula dinámicamente (segundo domingo de marzo, ≥40 días en el futuro)
/// para que la prueba no dependa del reloj de la máquina.
///
/// Las pruebas 2 y 3 dependen de la cita creada en la prueba 1 (Vitest ejecuta en orden dentro del
/// archivo y comparten el `beforeAll`).

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "crypto";
import request from "supertest";
import prisma from "@/shared/database/prisma";
import app from "@/app";

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/// Encabezado de transporte del selector de tenant.
const TENANT_HEADER = "X-Tenant-ID";
const newIdempotencyKey = () => crypto.randomBytes(32).toString("base64url");

/// Segundo domingo de marzo (inicio de DST en EE. UU.) con más de 40 días de margen respecto de
/// `from`.
function nextDstStartDate(from: Date): string {
  for (let year = from.getUTCFullYear(); ; year += 1) {
    const march1 = new Date(Date.UTC(year, 2, 1));
    const firstSunday = 1 + ((7 - march1.getUTCDay()) % 7);
    const secondSunday = firstSunday + 7;
    const candidate = new Date(Date.UTC(year, 2, secondSunday));
    if (candidate.getTime() > from.getTime() + 40 * 24 * 60 * 60 * 1000) {
      return candidate.toISOString().slice(0, 10);
    }
  }
}

describe("Semántica DST — reserva y disponibilidad", () => {
  let tenantId: number;
  let specialtyId: number;
  let profileId: number;
  let serviceId: number;
  /// Domingo de cambio a horario de verano en `America/New_York`.
  let dstDate: string;

  const userIds: number[] = [];
  const profileIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];

  beforeAll(async () => {
    dstDate = nextDstStartDate(new Date());

    tenantId = (
      await prisma.tenant.create({
        data: { name: `DST Tenant ${suffix}`, slug: `dst-${suffix}` },
        select: { id: true },
      })
    ).id;

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `Especialidad DST ${suffix}` },
        select: { id: true },
      })
    ).id;

    const user = await prisma.user.create({
      data: {
        email: `dst-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userIds.push(user.id);

    const profile = await prisma.professionalProfile.create({
      data: {
        userId: user.id,
        name: "Profesional DST",
        description: "Biografía de prueba",
        timeZone: "America/New_York",
      },
      select: { id: true },
    });
    profileId = profile.id;
    profileIds.push(profile.id);

    const affiliation = await prisma.professionalTenantAffiliation.create({
      data: { professionalProfileId: profile.id, tenantId, status: "ACTIVE" },
      select: { id: true },
    });
    affiliationIds.push(affiliation.id);

    /// Agenda del domingo (día ISO 7) de 00:00 a 08:00 locales: cubre la transición DST.
    await prisma.schedule.create({
      data: { profileId: profile.id, dayOfWeek: 7, startMin: 0, endMin: 480 },
    });

    const service = await prisma.service.create({
      data: {
        name: `Servicio DST ${suffix}`,
        description: "Servicio de prueba",
        durationMin: 60,
        price: 100,
        profileId: profile.id,
        affiliationId: affiliation.id,
        specialtyId,
      },
      select: { id: true },
    });
    serviceId = service.id;
    serviceIds.push(service.id);
  });

  afterAll(async () => {
    await prisma.appointment.deleteMany({
      where: { professionalProfileId: { in: profileIds } },
    });
    if (serviceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: serviceIds } } });
    }
    if (affiliationIds.length > 0) {
      await prisma.professionalTenantAffiliation.deleteMany({
        where: { id: { in: affiliationIds } },
      });
    }
    if (profileIds.length > 0) {
      await prisma.schedule.deleteMany({ where: { profileId: { in: profileIds } } });
      await prisma.professionalProfile.deleteMany({
        where: { id: { in: profileIds } },
      });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.specialty.deleteMany({ where: { id: specialtyId } });
    await prisma.tenant.deleteMany({ where: { id: tenantId } });
  });

  it("registra el fin real (no nominal) cuando la duración cruza el cambio DST", async () => {
    const response = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantId))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileId,
        serviceId,
        date: dstDate,
        startMin: 90, // 01:30 local (EST)
        guestName: "Invitado DST",
        guestEmail: `dst-guest-${suffix}@test.invalid`,
      });

    expect(response.status).toBe(201);
    expect(response.body.startMin).toBe(90);
    // P1: el fin es 03:30 local (210); antes se persistía la suma nominal 01:30+60 = 02:30 (150).
    expect(response.body.endMin).toBe(210);

    const row = await prisma.appointment.findUnique({
      where: { id: response.body.id },
      select: { startsAt: true, endsAt: true, timeZone: true },
    });
    expect(row?.timeZone).toBe("America/New_York");
    // 01:30 EST (UTC-5) → 06:30Z; +60 min de tiempo transcurrido → 07:30Z (03:30 EDT, UTC-4).
    expect(row?.startsAt?.toISOString()).toBe(`${dstDate}T06:30:00.000Z`);
    expect(row?.endsAt?.toISOString()).toBe(`${dstDate}T07:30:00.000Z`);
  });

  it("no ofrece en disponibilidad un inicio con instantes solapados", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileId, serviceId, date: dstDate })
      .set(TENANT_HEADER, String(tenantId));

    expect(response.status).toBe(200);
    const starts = (response.body as { startMin: number }[]).map(
      (slot) => slot.startMin,
    );

    // 03:00 (180) se solapa 30 min con la cita 01:30–03:30 reales → no debe ofrecerse.
    expect(starts).not.toContain(180);
    // 01:30 (90) es la propia cita → ocupada.
    expect(starts).not.toContain(90);
    // 03:30 (210) arranca justo al terminar → disponible.
    expect(starts).toContain(210);
  });

  it("rechaza reservar un inicio cuyos instantes se solapan con la cita existente", async () => {
    const response = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantId))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileId,
        serviceId,
        date: dstDate,
        startMin: 180, // 03:00 local
        guestName: "Invitado Solapado",
        guestEmail: `dst-overlap-${suffix}@test.invalid`,
      });

    // El conflicto de horario es un rechazo controlado (409), no un error interno (500).
    expect(response.status).toBe(409);

    const persisted = await prisma.appointment.count({
      where: { professionalProfileId: profileId, startMin: 180 },
    });
    expect(persisted).toBe(0);
  });
});
