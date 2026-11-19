/// ARCHIVO: tests/scheduling/schedule-management.http.test.ts
/// Pruebas de integración HTTP/DB real del CRUD de horarios del titular (Fase 6, Misión 3).
///
/// Propósito: demostrar que Create/Update/Deactivate
/// 1. Validan el rango (inicio < fin, dentro del día, múltiplos de 15) y el día ISO → 400.
/// 2. Rechazan solapamientos con otro bloque activo del mismo día → 409.
/// 3. Aplican ownership uniforme: un bloque ajeno o inexistente responde 404.
/// 4. Bloquean el cambio que dejaría una cita activa futura (`PENDING`/`CONFIRMED`) fuera de la
///    agenda resultante → 409, sin escritura parcial ni cancelación implícita.
/// 5. Permiten cambios aditivos y cambios sobre bloques cuyas citas ya están canceladas.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import request from "supertest";
import prisma from "@/shared/database/prisma";
import app from "@/app";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";
import { buildUTCDate } from "@/shared/time/appointment-datetime";

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

const tokenService = new JwtAccessTokenService();

/// Fecha civil UTC (medianoche) del próximo día con ese ISO weekday (>= mañana), para que la cita
/// resulte futura respecto de `now`.
function nextCivilDateFor(dayOfWeek: number): Date {
  const base = new Date();
  base.setUTCHours(0, 0, 0, 0);

  for (let offset = 1; offset <= 14; offset++) {
    const candidate = new Date(base.getTime() + offset * 86_400_000);
    const jsDay = candidate.getUTCDay();
    const iso = jsDay === 0 ? 7 : jsDay;
    if (iso === dayOfWeek) return candidate;
  }

  throw new Error(`No se encontró un día ISO ${dayOfWeek} en las próximas dos semanas`);
}

describe("Gestión de horarios — contrato HTTP del titular (DB real)", () => {
  let tenant: number;
  let specialtyId: number;
  let profileA: number;
  let profileB: number;
  let serviceA: number;
  let participantGuestId: number;
  let tokenA: string;

  const userIds: number[] = [];
  const profileIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];

  /// Siembra un profesional con su perfil, membresía y afiliación ACTIVE al tenant.
  async function seedProfessional(label: string): Promise<{
    userId: number;
    profileId: number;
    token: string;
  }> {
    const user = await prisma.user.create({
      data: {
        email: `sched-mgmt-${label}-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userIds.push(user.id);

    const profile = await prisma.professionalProfile.create({
      data: {
        userId: user.id,
        name: `Profesional ${label}`,
        description: "Biografía de prueba",
        verificationStatus: "APPROVED",
        // D0-1: UTC evita transiciones DST y hace determinista la cobertura.
        timeZone: "UTC",
      },
      select: { id: true },
    });
    profileIds.push(profile.id);

    const affiliation = await prisma.professionalTenantAffiliation.create({
      data: {
        professionalProfileId: profile.id,
        tenantId: tenant,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    affiliationIds.push(affiliation.id);

    return {
      userId: user.id,
      profileId: profile.id,
      token: tokenService.sign({ id: user.id, role: "PROFESSIONAL" }),
    };
  }

  /// Crea un bloque activo propiedad del perfil indicado y devuelve su id.
  async function createBlock(
    profileId: number,
    dayOfWeek: number,
    startMin: number,
    endMin: number,
    isActive = true,
  ): Promise<number> {
    const schedule = await prisma.schedule.create({
      data: { profileId, dayOfWeek, startMin, endMin, isActive },
      select: { id: true },
    });
    return schedule.id;
  }

  /// Crea una cita del perfil A con instantes autoritativos en UTC (agenda global).
  async function createAppointment(
    dayOfWeek: number,
    startMin: number,
    endMin: number,
    status: "PENDING" | "CONFIRMED" | "CANCELLED" = "PENDING",
  ): Promise<number> {
    const date = nextCivilDateFor(dayOfWeek);
    const appointment = await prisma.appointment.create({
      data: {
        guestId: participantGuestId,
        professionalProfileId: profileA,
        serviceId: serviceA,
        date,
        startMin,
        endMin,
        timeZone: "UTC",
        startsAt: buildUTCDate(date, startMin),
        endsAt: buildUTCDate(date, endMin),
        status,
      },
      select: { id: true },
    });
    return appointment.id;
  }

  /// Crea una cita **legacy** (sin instantes autoritativos) del perfil A con la fecha civil indicada.
  /// `startsAt`/`endsAt`/`timeZone` quedan nulos, como en las filas históricas no reconciliadas.
  async function createLegacyAppointment(
    date: Date,
    startMin: number,
    endMin: number,
    status: "PENDING" | "CONFIRMED" = "PENDING",
  ): Promise<number> {
    const appointment = await prisma.appointment.create({
      data: {
        guestId: participantGuestId,
        professionalProfileId: profileA,
        serviceId: serviceA,
        date,
        startMin,
        endMin,
        status,
      },
      select: { id: true },
    });
    return appointment.id;
  }

  beforeAll(async () => {
    tenant = (
      await prisma.tenant.create({
        data: { name: `Gestión horarios ${suffix}`, slug: `sched-mgmt-${suffix}` },
        select: { id: true },
      })
    ).id;

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `Especialidad gestión ${suffix}`, isActive: true },
        select: { id: true },
      })
    ).id;
    participantGuestId = (await prisma.guestClient.create({
      data: { name: `Schedule fixture ${suffix}`, email: `schedule-fixture-${suffix}@test.invalid` },
      select: { id: true },
    })).id;

    const professionalA = await seedProfessional("a");
    profileA = professionalA.profileId;
    tokenA = professionalA.token;

    const professionalB = await seedProfessional("b");
    profileB = professionalB.profileId;

    const affiliationA = await prisma.professionalTenantAffiliation.findFirst({
      where: { professionalProfileId: profileA, tenantId: tenant },
      select: { id: true },
    });

    serviceA = (
      await prisma.service.create({
        data: {
          name: `Servicio gestión ${suffix}`,
          description: "Oferta para prueba de gestión de horarios",
          durationMin: 30,
          price: "250.00",
          profileId: profileA,
          affiliationId: affiliationA!.id,
          specialtyId,
        },
        select: { id: true },
      })
    ).id;
    serviceIds.push(serviceA);
  });

  afterAll(async () => {
    await prisma.appointment.deleteMany({
      where: { professionalProfileId: { in: profileIds } },
    });
    if (participantGuestId) await prisma.guestClient.deleteMany({ where: { id: participantGuestId } });
    await prisma.schedule.deleteMany({
      where: { profileId: { in: profileIds } },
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
      await prisma.professionalProfile.deleteMany({
        where: { id: { in: profileIds } },
      });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await prisma.specialty.deleteMany({ where: { id: specialtyId } });
    await prisma.tenant.deleteMany({ where: { id: tenant } });
  });

  beforeEach(async () => {
    // Estado limpio por prueba: la agenda y las citas del perfil A no se arrastran.
    await prisma.appointment.deleteMany({
      where: { professionalProfileId: profileA },
    });
    await prisma.schedule.deleteMany({
      where: { profileId: { in: [profileA, profileB] } },
    });
  });

  it("crea un bloque válido del titular autenticado", async () => {
    const response = await request(app)
      .post("/api/schedules")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ dayOfWeek: 1, startMin: 540, endMin: 720 });

    expect(response.status).toBe(201);
    expect(response.body.profileId).toBe(profileA);
    expect(response.body.dayOfWeek).toBe(1);
  });

  it("rechaza un día fuera de la convención ISO 1–7", async () => {
    const response = await request(app)
      .post("/api/schedules")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ dayOfWeek: 8, startMin: 540, endMin: 600 });

    expect(response.status).toBe(400);
  });

  it("rechaza un fin menor o igual al inicio", async () => {
    const response = await request(app)
      .post("/api/schedules")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ dayOfWeek: 1, startMin: 600, endMin: 600 });

    expect(response.status).toBe(400);
  });

  it("rechaza límites que no son múltiplos de 15", async () => {
    const response = await request(app)
      .post("/api/schedules")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ dayOfWeek: 1, startMin: 541, endMin: 600 });

    expect(response.status).toBe(400);
  });

  it("rechaza un bloque que solapa otro bloque activo del mismo día", async () => {
    await createBlock(profileA, 1, 540, 600);

    const response = await request(app)
      .post("/api/schedules")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ dayOfWeek: 1, startMin: 570, endMin: 630 });

    expect(response.status).toBe(409);
  });

  it("permite un bloque adyacente (intervalos semiabiertos)", async () => {
    await createBlock(profileA, 1, 540, 600);

    const response = await request(app)
      .post("/api/schedules")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ dayOfWeek: 1, startMin: 600, endMin: 660 });

    expect(response.status).toBe(201);
  });

  it("actualiza un bloque propio", async () => {
    const blockId = await createBlock(profileA, 2, 540, 600);

    const response = await request(app)
      .put(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ startMin: 555, endMin: 615 });

    expect(response.status).toBe(200);
    expect(response.body.startMin).toBe(555);
    expect(response.body.endMin).toBe(615);
  });

  it("rechaza una actualización con rango inválido", async () => {
    const blockId = await createBlock(profileA, 2, 540, 600);

    const response = await request(app)
      .put(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ endMin: 540 });

    expect(response.status).toBe(400);
  });

  it("rechaza una actualización que solapa otro bloque activo", async () => {
    const blockId = await createBlock(profileA, 2, 540, 600);
    await createBlock(profileA, 2, 660, 720);

    const response = await request(app)
      .put(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ endMin: 690 });

    expect(response.status).toBe(409);
  });

  it("responde 404 al actualizar el bloque de otro profesional", async () => {
    const foreignBlock = await createBlock(profileB, 2, 540, 600);

    const response = await request(app)
      .put(`/api/schedules/${foreignBlock}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ startMin: 555 });

    expect(response.status).toBe(404);
  });

  it("responde 404 al actualizar un bloque inexistente", async () => {
    const response = await request(app)
      .put("/api/schedules/2147483647")
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ startMin: 555 });

    expect(response.status).toBe(404);
  });

  it("permite una actualización aditiva que mantiene cubierta una cita futura", async () => {
    const blockId = await createBlock(profileA, 3, 480, 600);
    await createAppointment(3, 540, 570);

    const response = await request(app)
      .put(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ endMin: 720 });

    expect(response.status).toBe(200);
    expect(response.body.endMin).toBe(720);
  });

  it("bloquea la actualización que dejaría una cita futura fuera de la agenda", async () => {
    const blockId = await createBlock(profileA, 3, 480, 660);
    const appointmentId = await createAppointment(3, 540, 570);

    const response = await request(app)
      .put(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`)
      .send({ endMin: 540 });

    expect(response.status).toBe(409);

    // Sin escritura parcial ni cancelación implícita: el bloque y la cita siguen intactos.
    const block = await prisma.schedule.findUnique({ where: { id: blockId } });
    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
    });
    expect(block?.endMin).toBe(660);
    expect(appointment?.status).toBe("PENDING");
  });

  it("desactiva un bloque propio sin citas activas", async () => {
    const blockId = await createBlock(profileA, 4, 540, 600);

    const response = await request(app)
      .delete(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`);

    expect(response.status).toBe(204);

    const block = await prisma.schedule.findUnique({ where: { id: blockId } });
    expect(block?.isActive).toBe(false);
  });

  it("responde 404 al desactivar el bloque de otro profesional", async () => {
    const foreignBlock = await createBlock(profileB, 4, 540, 600);

    const response = await request(app)
      .delete(`/api/schedules/${foreignBlock}`)
      .set("Authorization", `Bearer ${tokenA}`);

    expect(response.status).toBe(404);

    const block = await prisma.schedule.findUnique({ where: { id: foreignBlock } });
    expect(block?.isActive).toBe(true);
  });

  it("bloquea la desactivación que dejaría una cita futura fuera de la agenda", async () => {
    const blockId = await createBlock(profileA, 5, 480, 660);
    const appointmentId = await createAppointment(5, 540, 570);

    const response = await request(app)
      .delete(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`);

    expect(response.status).toBe(409);

    const block = await prisma.schedule.findUnique({ where: { id: blockId } });
    const appointment = await prisma.appointment.findUnique({
      where: { id: appointmentId },
    });
    expect(block?.isActive).toBe(true);
    expect(appointment?.status).toBe("PENDING");
  });

  it("permite desactivar un bloque cuyas citas ya están canceladas", async () => {
    const blockId = await createBlock(profileA, 6, 480, 660);
    await createAppointment(6, 540, 570, "CANCELLED");

    const response = await request(app)
      .delete(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`);

    expect(response.status).toBe(204);
  });

  it("no bloquea la desactivación por una cita legacy canónica ya pasada", async () => {
    const blockId = await createBlock(profileA, 2, 480, 660);

    // Cita legacy canónica (medianoche UTC, sin instantes) cuyo fin derivado (`date + endMin`) ya
    // pasó: no cuenta como futura y no debe impedir el cambio (P2).
    const pastDate = new Date(Date.now() - 5 * 86_400_000);
    pastDate.setUTCHours(0, 0, 0, 0);
    await createLegacyAppointment(pastDate, 540, 570);

    const response = await request(app)
      .delete(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`);

    expect(response.status).toBe(204);

    const block = await prisma.schedule.findUnique({ where: { id: blockId } });
    expect(block?.isActive).toBe(false);
  });

  it("bloquea el cambio por una cita activa irresoluble (fecha no canónica)", async () => {
    const blockId = await createBlock(profileA, 2, 480, 660);

    // Fila irresoluble: sin instantes y con fecha no canónica. No puede datarse, por lo que la
    // cobertura debe fallar de forma cerrada (fail-closed).
    const nonCanonical = new Date(Date.now() + 3 * 86_400_000);
    nonCanonical.setUTCHours(12, 30, 0, 0);
    await createLegacyAppointment(nonCanonical, 540, 570);

    const response = await request(app)
      .delete(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`);

    expect(response.status).toBe(409);

    const block = await prisma.schedule.findUnique({ where: { id: blockId } });
    expect(block?.isActive).toBe(true);
  });

  it("bloquea el cambio por una cita activa irresoluble con instantes mixtos y fin pasado", async () => {
    const blockId = await createBlock(profileA, 2, 480, 660);

    // Fila mixta: `startsAt` ausente y `endsAt` presente pero **pasado**. No puede datarse, así que
    // no debe descartarse por el filtro de "futuras": la cobertura debe fallar de forma cerrada (P2).
    const canonicalDate = new Date(Date.now() + 3 * 86_400_000);
    canonicalDate.setUTCHours(0, 0, 0, 0);
    await prisma.appointment.create({
      data: {
        guestId: participantGuestId,
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: canonicalDate,
        startMin: 540,
        endMin: 570,
        endsAt: new Date(Date.now() - 86_400_000),
        status: "PENDING",
      },
    });

    const response = await request(app)
      .delete(`/api/schedules/${blockId}`)
      .set("Authorization", `Bearer ${tokenA}`);

    expect(response.status).toBe(409);

    const block = await prisma.schedule.findUnique({ where: { id: blockId } });
    expect(block?.isActive).toBe(true);
  });
});
