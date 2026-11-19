/// ARCHIVO: tests/scheduling/availability.http.test.ts
/// Pruebas de integración HTTP del cálculo de disponibilidad (Fase 6, Misión 4 — D0-4/D0-7/D0-8).
///
/// `GET /api/appointments/availability` es una superficie pública: no exige autenticación, pero sí
/// el selector `X-Tenant-ID`. Sobre base de datos real se fija:
/// 1. Incremento/alineación de 15 min desde el inicio del bloque y duración completa de la oferta.
/// 2. Distintas duraciones producen distintos conjuntos de inicios.
/// 3. Los estados distintos de `CANCELLED` ocupan la agenda; al cancelar, el slot se libera (D0-7).
/// 4. Para "hoy" no se ofrecen inicios ya transcurridos.
/// 5. Un slot mostrado puede dejar de estar libre y la reserva revalida atómicamente.
///
/// El aislamiento por tenant de esta misma superficie se cubre en
/// `tests/appointments/appointments-tenancy.http.test.ts`; las transiciones DST en
/// `tests/appointments/appointment-dst.http.test.ts` y `availability-dst.unit.test.ts`.
///
/// Cada prueba con citas usa su propia fecha civil (separadas ≥3 días) para que la ventana de
/// ocupación de ±1 día no interfiera entre ellas.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "crypto";
import request from "supertest";
import prisma from "@/shared/database/prisma";
import app from "@/app";

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/// Encabezado de transporte del selector de tenant.
const TENANT_HEADER = "X-Tenant-ID";
const newIdempotencyKey = () => crypto.randomBytes(32).toString("base64url");
const MS_PER_DAY = 86_400_000;

/// Bloque de agenda del escenario: todos los días 09:00–11:00 locales (`UTC`).
const BLOCK_START_MIN = 540;
const BLOCK_END_MIN = 660;
const DURATION_30 = 30;
const DURATION_60 = 60;

/// Inicios esperados de un bloque 09:00–11:00 con la duración dada y sin citas ocupantes.
function expectedStarts(durationMin: number): number[] {
  const starts: number[] = [];
  for (
    let minute = BLOCK_START_MIN;
    minute + durationMin <= BLOCK_END_MIN;
    minute += 15
  ) {
    starts.push(minute);
  }
  return starts;
}

/// Fecha civil `days` días después de `base`, en `YYYY-MM-DD`.
function futureDate(base: Date, days: number): string {
  return new Date(base.getTime() + days * MS_PER_DAY).toISOString().slice(0, 10);
}

describe("Disponibilidad — contrato HTTP público (Misión 4)", () => {
  let tenantId: number;
  let specialtyId: number;
  let profileId: number;
  let service30: number;
  let service60: number;
  let participantGuestId: number;

  /// Fechas civiles separadas para aislar la ocupación de cada prueba.
  let dateBase: string;
  let datePending: string;
  let dateRevalidate: string;
  let dateOffGrid: string;

  const userIds: number[] = [];
  const profileIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];
  const guestEmails: string[] = [];

  /// Consulta la disponibilidad de una oferta en una fecha, con el selector de tenant.
  function fetchAvailability(date: string, serviceId: number) {
    return request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileId, serviceId, date })
      .set(TENANT_HEADER, String(tenantId));
  }

  beforeAll(async () => {
    const now = new Date();
    dateBase = futureDate(now, 7);
    datePending = futureDate(now, 11);
    dateRevalidate = futureDate(now, 15);
    dateOffGrid = futureDate(now, 19);

    tenantId = (
      await prisma.tenant.create({
        data: { name: `Disp Tenant ${suffix}`, slug: `disp-${suffix}` },
        select: { id: true },
      })
    ).id;

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `Especialidad disponibilidad ${suffix}` },
        select: { id: true },
      })
    ).id;

    const user = await prisma.user.create({
      data: {
        email: `disp-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userIds.push(user.id);

    /// D0-1: la agenda se interpreta en la zona del profesional. `UTC` evita transiciones DST para
    /// que el bloque 09:00–11:00 coincida con los minutos locales del escenario.
    const profile = await prisma.professionalProfile.create({
      data: {
        userId: user.id,
        name: "Profesional disponibilidad",
        description: "Biografía de prueba",
        timeZone: "UTC",
      },
      select: { id: true },
    });
    profileId = profile.id;
    profileIds.push(profile.id);

    const participantGuest = await prisma.guestClient.create({
      data: { name: `Availability fixture ${suffix}`, email: `availability-fixture-${suffix}@test.invalid` },
      select: { id: true, email: true },
    });
    participantGuestId = participantGuest.id;
    guestEmails.push(participantGuest.email!);

    const affiliation = await prisma.professionalTenantAffiliation.create({
      data: { professionalProfileId: profile.id, tenantId, status: "ACTIVE" },
      select: { id: true },
    });
    affiliationIds.push(affiliation.id);

    // Agenda de todos los días de la semana, 09:00–11:00 locales.
    await prisma.schedule.createMany({
      data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        profileId: profile.id,
        dayOfWeek,
        startMin: BLOCK_START_MIN,
        endMin: BLOCK_END_MIN,
      })),
    });

    const createService = async (name: string, durationMin: number) =>
      (
        await prisma.service.create({
          data: {
            name,
            description: "Servicio de prueba",
            durationMin,
            price: 200,
            profileId: profile.id,
            affiliationId: affiliation.id,
            specialtyId,
          },
          select: { id: true },
        })
      ).id;

    service30 = await createService(`Servicio 30 ${suffix}`, DURATION_30);
    service60 = await createService(`Servicio 60 ${suffix}`, DURATION_60);
    serviceIds.push(service30, service60);
  });

  afterAll(async () => {
    await prisma.appointment.deleteMany({
      where: { professionalProfileId: { in: profileIds } },
    });
    if (guestEmails.length > 0) {
      await prisma.guestRetention.deleteMany({ where: { guest: { email: { in: guestEmails } } } });
      await prisma.guestClient.deleteMany({
        where: { email: { in: guestEmails } },
      });
    }
    if (serviceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: serviceIds } } });
    }
    if (affiliationIds.length > 0) {
      await prisma.professionalTenantAffiliation.deleteMany({
        where: { id: { in: affiliationIds } },
      });
    }
    if (profileIds.length > 0) {
      await prisma.schedule.deleteMany({
        where: { profileId: { in: profileIds } },
      });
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

  it("alinea los inicios al incremento de 15 min con la duración completa de la oferta", async () => {
    const response = await fetchAvailability(dateBase, service30);

    expect(response.status).toBe(200);
    const slots = response.body as { startMin: number; endMin: number }[];
    const expected = expectedStarts(DURATION_30);

    expect(slots.map((slot) => slot.startMin)).toEqual(expected);
    expect(slots.map((slot) => slot.endMin)).toEqual(
      expected.map((minute) => minute + DURATION_30),
    );
  });

  it("una duración mayor reduce el número de inicios ofrecidos", async () => {
    const response = await fetchAvailability(dateBase, service60);

    expect(response.status).toBe(200);
    const slots = response.body as { startMin: number }[];

    expect(slots.map((slot) => slot.startMin)).toEqual(expectedStarts(DURATION_60));
  });

  it("una cita activa ocupa la agenda y al cancelarla el slot se libera (D0-7)", async () => {
    const startMin = 570; // 09:30 local
    const endMin = 600; // 10:00 local

    const appointment = await prisma.appointment.create({
      data: {
        guestId: participantGuestId,
        professionalProfileId: profileId,
        serviceId: service30,
        date: new Date(`${datePending}T00:00:00.000Z`),
        startMin,
        endMin,
        startsAt: new Date(`${datePending}T09:30:00.000Z`),
        endsAt: new Date(`${datePending}T10:00:00.000Z`),
        timeZone: "UTC",
        status: "PENDING",
      },
      select: { id: true },
    });

    const occupied = await fetchAvailability(datePending, service30);
    expect(occupied.status).toBe(200);
    const occupiedStarts = (occupied.body as { startMin: number }[]).map(
      (slot) => slot.startMin,
    );
    // 570 es la propia cita; 555 y 585 se solapan con ella → no se ofrecen.
    expect(occupiedStarts).toEqual([540, 600, 615, 630]);

    // Una cita `CANCELLED` no ocupa: al cancelarla, todos los inicios vuelven a ofrecerse.
    await prisma.appointment.update({
      where: { id: appointment.id },
      data: { status: "CANCELLED" },
    });

    const freed = await fetchAvailability(datePending, service30);
    expect(freed.status).toBe(200);
    expect(
      (freed.body as { startMin: number }[]).map((slot) => slot.startMin),
    ).toEqual(expectedStarts(DURATION_30));
  });

  it("para hoy no ofrece inicios ya transcurridos", async () => {
    const today = new Date();
    const nowMinute = today.getUTCHours() * 60 + today.getUTCMinutes();
    const todayDate = today.toISOString().slice(0, 10);

    const response = await fetchAvailability(todayDate, service30);

    expect(response.status).toBe(200);
    const starts = (response.body as { startMin: number }[]).map(
      (slot) => slot.startMin,
    );

    // Ningún inicio ofrecido es igual o anterior a la hora actual (comparación estricta).
    expect(starts.every((minute) => minute > nowMinute)).toBe(true);
    // Y todos pertenecen al conjunto de inicios válidos del bloque.
    const valid = expectedStarts(DURATION_30);
    expect(starts.every((minute) => valid.includes(minute))).toBe(true);
  });

  it("un slot mostrado puede dejar de estar libre y la reserva revalida atómicamente", async () => {
    const startMin = 570;
    const guestEmail = `disp-guest-${suffix}@test.invalid`;
    const guestEmail2 = `disp-guest2-${suffix}@test.invalid`;
    guestEmails.push(guestEmail, guestEmail2);

    const before = await fetchAvailability(dateRevalidate, service30);
    expect(before.status).toBe(200);
    expect(
      (before.body as { startMin: number }[]).map((slot) => slot.startMin),
    ).toContain(startMin);

    const created = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantId))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileId,
        serviceId: service30,
        date: dateRevalidate,
        startMin,
        guestName: "Invitado disponibilidad",
        guestEmail,
      });
    expect(created.status).toBe(201);

    // El slot ya no se ofrece: la proyección refleja la nueva ocupación.
    const after = await fetchAvailability(dateRevalidate, service30);
    expect(after.status).toBe(200);
    expect(
      (after.body as { startMin: number }[]).map((slot) => slot.startMin),
    ).not.toContain(startMin);

    // La reserva revalida la política en su transacción: el mismo inicio se rechaza (409).
    const conflicting = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantId))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileId,
        serviceId: service30,
        date: dateRevalidate,
        startMin,
        guestName: "Invitado duplicado",
        guestEmail: guestEmail2,
      });
    expect(conflicting.status).toBe(409);

    const persisted = await prisma.appointment.count({
      where: {
        professionalProfileId: profileId,
        date: new Date(`${dateRevalidate}T00:00:00.000Z`),
        startMin,
        status: { not: "CANCELLED" },
      },
    });
    expect(persisted).toBe(1);
  });

  it("rechaza un inicio de invitado no alineado al slot de la agenda (aunque quepa en el bloque)", async () => {
    // 09:30 local: inicio ofrecido por la disponibilidad (bloque 09:00–11:00, paso de 15).
    const alignedStart = 570;
    // 09:31 local: cae dentro del bloque y cabría con la duración, pero NO es un inicio ofrecido.
    // El DTO de invitado no alinea los slots, así que la validación de dominio debe rechazarlo.
    const offGridStart = 571;

    const alignedEmail = `disp-guest-aligned-${suffix}@test.invalid`;
    const offGridEmail = `disp-guest-offgrid-${suffix}@test.invalid`;
    guestEmails.push(alignedEmail, offGridEmail);

    // Control positivo: un inicio alineado de la misma fecha sí se reserva.
    const aligned = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantId))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileId,
        serviceId: service30,
        date: dateOffGrid,
        startMin: alignedStart,
        guestName: "Invitado alineado",
        guestEmail: alignedEmail,
      });
    expect(aligned.status).toBe(201);

    const offGrid = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantId))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileId,
        serviceId: service30,
        date: dateOffGrid,
        startMin: offGridStart,
        guestName: "Invitado fuera de slot",
        guestEmail: offGridEmail,
      });
    expect(offGrid.status).toBe(409);

    const persisted = await prisma.appointment.count({
      where: {
        professionalProfileId: profileId,
        date: new Date(`${dateOffGrid}T00:00:00.000Z`),
        startMin: offGridStart,
      },
    });
    expect(persisted).toBe(0);
  });

  it("rechaza un inicio de invitado no entero (contrato de entrada)", async () => {
    const response = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantId))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileId,
        serviceId: service30,
        date: dateOffGrid,
        startMin: 570.5,
        guestName: "Invitado fraccionario",
        guestEmail: `disp-guest-frac-${suffix}@test.invalid`,
      });

    expect(response.status).toBe(400);
  });
});
