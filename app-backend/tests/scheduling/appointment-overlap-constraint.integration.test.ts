/// ARCHIVO: tests/scheduling/appointment-overlap-constraint.integration.test.ts
/// Pruebas de integración contra PostgreSQL de la garantía de no solapamiento de reservas (Fase 6,
/// Misión 5 / D0-5).
///
/// La autoridad final es la constraint `Appointment_no_overlap_per_professional`
/// (`EXCLUDE USING gist` sobre `(professionalProfileId WITH =, tstzrange(startsAt, endsAt, '[)') WITH
/// &&)`, parcial para `status <> 'CANCELLED'`). Se fija:
/// 1. La constraint rechaza escrituras solapadas del mismo profesional **aunque sea otra oferta**
///    (distinto `serviceId`), y permite intervalos adyacentes `[start, end)`.
/// 2. La unicidad legacy por mismo inicio fue retirada: una cita `CANCELLED` no bloquea su inicio.
/// 3. Reservas concurrentes (registradas y guest) entre ofertas distintas: exactamente una gana.
/// 4. Inserción directa concurrente (sin pasar por el código de aplicación): la garantía es de la
///    base de datos y no depende del lock ni del servicio.
/// 5. La violación de exclusión se traduce a HTTP 409, no a un 500.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "crypto";
import request from "supertest";
import prisma from "@/shared/database/prisma";
import app from "@/app";
import { AppError } from "@/shared/errors/AppError";
import { PrismaAppointmentBookingAdapter } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-booking-adapter";
import { isAppointmentOverlapViolation } from "@/modules/appointments/appointment-overlap-error";
import { PrismaCatalogReader } from "@/modules/catalog/infrastructure/prisma/prisma-catalog-reader";
import { ValidateBookableSlotUseCase } from "@/modules/scheduling";
import { PrismaActiveAppointmentReader } from "@/modules/scheduling/infrastructure/prisma/prisma-active-appointment-reader";
import { PrismaScheduleReader } from "@/modules/scheduling/infrastructure/prisma/prisma-schedule-reader";
import { cleanupAppointmentsForProfessional, createAppointmentBookingUseCases } from "../support/appointment-booking-use-cases";

const SUITE_TIMEOUT_MS = 30_000;
const MS_PER_DAY = 86_400_000;
const TENANT_HEADER = "X-Tenant-ID";
const newIdempotencyKey = () => crypto.randomBytes(32).toString("base64url");

/// Oferta de 30 min; el profesional cubre todo el día (00:00–24:00) para no depender del día de la
/// semana. Instantes en UTC (`timeZone: "UTC"`) evitan transiciones DST.
const DURATION_MIN = 30;
const START_MIN = 600;
const OVERLAP_START_MIN = 615;
const ADJACENT_START_MIN = 630;

describe("Concurrencia de reserva — constraint EXCLUDE por profesional (Misión 5)", () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  let tenantId: number;
  let specialtyId: number;
  let professionalProfileId: number;
  let serviceA: number;
  let serviceB: number;
  let clientProfileId: number;
  let clientUserId: number;
  let bookingAdapter: PrismaAppointmentBookingAdapter;
  let bookings: ReturnType<typeof createAppointmentBookingUseCases>;

  const userIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];
  const guestEmails: string[] = [];

  /// Fecha civil `days` días después de hoy, en `YYYY-MM-DD` (siempre futura).
  function futureDate(days: number): string {
    return new Date(Date.now() + days * MS_PER_DAY).toISOString().slice(0, 10);
  }

  /// Datos de inserción directa (bypass del servicio) con instantes autoritativos en UTC.
  function directAppointment(params: {
    serviceId: number;
    date: string;
    startMin: number;
    status?: "PENDING" | "CONFIRMED" | "CANCELLED";
  }) {
    const base = new Date(`${params.date}T00:00:00.000Z`);
    const startsAt = new Date(base.getTime() + params.startMin * 60_000);
    const endsAt = new Date(startsAt.getTime() + DURATION_MIN * 60_000);

    return {
      clientProfileId,
      professionalProfileId,
      serviceId: params.serviceId,
      date: base,
      startMin: params.startMin,
      endMin: params.startMin + DURATION_MIN,
      timeZone: "UTC",
      startsAt,
      endsAt,
      status: params.status ?? ("PENDING" as const),
    };
  }

  /// Reserva registrada (cliente) en la oferta y fecha indicadas.
  function bookAsClient(serviceId: number, date: string, startMin: number) {
    return bookings.authenticated(
      clientUserId,
      tenantId,
      { professionalProfileId, serviceId, date, startMin },
    );
  }

  /// Reserva de invitado (guest) en la oferta y fecha indicadas.
  function bookAsGuest(
    serviceId: number,
    date: string,
    startMin: number,
    label: string,
  ) {
    const guestEmail = `overlap-${label}-${suffix}@test.invalid`;
    guestEmails.push(guestEmail);
    return bookings.guest(tenantId, `overlap-${label}-${suffix}`, {
      professionalProfileId,
      serviceId,
      date,
      startMin,
      guestName: `Invitado ${label}`,
      guestEmail,
    });
  }

  /// Cuenta las citas activas (no canceladas) del profesional en un inicio y fecha dados. El filtro
  /// por fecha es necesario porque todos los casos comparten el mismo perfil pero usan fechas
  /// distintas; sin él, los conteos se contaminarían entre casos.
  function countActiveAt(startMin: number, date: string): Promise<number> {
    return prisma.appointment.count({
      where: {
        professionalProfileId,
        date: new Date(`${date}T00:00:00.000Z`),
        startMin,
        status: { not: "CANCELLED" },
      },
    });
  }

  beforeAll(async () => {
    // Appointments consumen `CatalogReader` y la proyección de disponibilidad; se ensamblan los
    // adaptadores Prisma como lo hace el composition root.
    const catalogReader = new PrismaCatalogReader();
    const schedules = new PrismaScheduleReader();
    const appointments = new PrismaActiveAppointmentReader();
    bookingAdapter = new PrismaAppointmentBookingAdapter({
      catalogReader,
      bookableSlotValidator: new ValidateBookableSlotUseCase(schedules, appointments),
    });

    // Calienta la conexión a Neon: la primera invocación puede fallar si el endpoint está suspendido.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `Solape ${suffix}`, isActive: true },
        select: { id: true },
      })
    ).id;

    const proUser = await prisma.user.create({
      data: {
        email: `overlap-pro-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userIds.push(proUser.id);

    professionalProfileId = (
      await prisma.professionalProfile.create({
        data: {
          userId: proUser.id,
          name: `Dr. Solape ${suffix}`,
          description: "Perfil para prueba de no solapamiento",
          verificationStatus: "APPROVED",
          timeZone: "UTC",
        },
        select: { id: true },
      })
    ).id;

    tenantId = (
      await prisma.tenant.create({
        data: { name: `Tenant Solape ${suffix}`, slug: `overlap-${suffix}`, status: "ACTIVE" },
        select: { id: true },
      })
    ).id;

    const affiliationId = (
      await prisma.professionalTenantAffiliation.create({
        data: { professionalProfileId, tenantId, status: "ACTIVE" },
        select: { id: true },
      })
    ).id;
    affiliationIds.push(affiliationId);

    // Cobertura total (todos los días, 00:00–24:00) para no depender del día de la semana.
    await prisma.schedule.createMany({
      data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        profileId: professionalProfileId,
        dayOfWeek,
        startMin: 0,
        endMin: 1440,
        isActive: true,
      })),
    });

    const createService = async (label: string) =>
      (
        await prisma.service.create({
          data: {
            name: `Oferta ${label} ${suffix}`,
            description: "Oferta para prueba de solapamiento",
            durationMin: DURATION_MIN,
            price: "150.00",
            profileId: professionalProfileId,
            affiliationId,
            specialtyId,
          },
          select: { id: true },
        })
      ).id;

    serviceA = await createService("A");
    serviceB = await createService("B");
    serviceIds.push(serviceA, serviceB);

    const clientUser = await prisma.user.create({
      data: {
        email: `overlap-cli-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "CLIENT",
      },
      select: { id: true },
    });
    userIds.push(clientUser.id);
    clientUserId = clientUser.id;

    clientProfileId = (
      await prisma.clientProfile.create({
        data: { userId: clientUser.id, name: `Cliente ${suffix}` },
        select: { id: true },
      })
    ).id;
    bookings = createAppointmentBookingUseCases(bookingAdapter);
  }, SUITE_TIMEOUT_MS);

  afterAll(async () => {
    await cleanupAppointmentsForProfessional(prisma, professionalProfileId).catch(() => {});
    await bookings?.cleanupGuestIdempotency(tenantId).catch(() => {});
    if (guestEmails.length > 0) {
      await prisma.guestClient.deleteMany({ where: { email: { in: guestEmails } } }).catch(() => {});
    }
    await prisma.schedule.deleteMany({ where: { profileId: professionalProfileId } }).catch(() => {});
    if (serviceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: serviceIds } } }).catch(() => {});
    }
    if (affiliationIds.length > 0) {
      await prisma.professionalTenantAffiliation
        .deleteMany({ where: { id: { in: affiliationIds } } })
        .catch(() => {});
    }
    await prisma.professionalProfile
      .deleteMany({ where: { id: professionalProfileId } })
      .catch(() => {});
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } }).catch(() => {});
    }
    await prisma.specialty.deleteMany({ where: { id: specialtyId } }).catch(() => {});
    await prisma.tenant.deleteMany({ where: { id: tenantId } }).catch(() => {});
  }, SUITE_TIMEOUT_MS);

  it(
    "rechaza solapamientos entre ofertas distintas y permite intervalos adyacentes (D0-5)",
    async () => {
      const date = futureDate(3);

      await prisma.appointment.create({
        data: directAppointment({ serviceId: serviceA, date, startMin: START_MIN }),
      });

      // Otra oferta del MISMO profesional solapando el intervalo → rechazado por la constraint.
      await expect(
        prisma.appointment.create({
          data: directAppointment({ serviceId: serviceB, date, startMin: OVERLAP_START_MIN }),
        }),
      ).rejects.toSatisfy(isAppointmentOverlapViolation);

      expect(await countActiveAt(START_MIN, date)).toBe(1);
      expect(await countActiveAt(OVERLAP_START_MIN, date)).toBe(0);

      // Intervalo adyacente `[start, end)` → válido, sin solapamiento.
      await prisma.appointment.create({
        data: directAppointment({ serviceId: serviceB, date, startMin: ADJACENT_START_MIN }),
      });
      expect(await countActiveAt(ADJACENT_START_MIN, date)).toBe(1);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "la unicidad legacy por mismo inicio fue retirada: una cita cancelada no ocupa el inicio",
    async () => {
      const date = futureDate(5);

      // Cita activa y cita CANCELADA con el MISMO inicio (la unicidad legacy lo habría impedido).
      await prisma.appointment.create({
        data: directAppointment({ serviceId: serviceA, date, startMin: START_MIN }),
      });
      await prisma.appointment.create({
        data: directAppointment({
          serviceId: serviceB,
          date,
          startMin: START_MIN,
          status: "CANCELLED",
        }),
      });

      const total = await prisma.appointment.count({
        where: {
          professionalProfileId,
          date: new Date(`${date}T00:00:00.000Z`),
          startMin: START_MIN,
        },
      });
      expect(total).toBe(2);

      // La cita CANCELLED está excluida de la constraint parcial, pero la activa sigue siendo
      // autoridad: un tercer solapamiento activo → rechazado.
      await expect(
        prisma.appointment.create({
          data: directAppointment({ serviceId: serviceB, date, startMin: OVERLAP_START_MIN }),
        }),
      ).rejects.toSatisfy(isAppointmentOverlapViolation);

      expect(await countActiveAt(START_MIN, date)).toBe(1);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reservas concurrentes registradas en ofertas distintas: exactamente una confirma (409 la otra)",
    async () => {
      const date = futureDate(7);

      const results = await Promise.allSettled([
        bookAsClient(serviceA, date, START_MIN),
        bookAsClient(serviceB, date, START_MIN),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const reason = (rejected[0] as PromiseRejectedResult).reason;
      expect(reason).toBeInstanceOf(AppError);
      expect((reason as AppError).statusCode).toBe(409);

      expect(await countActiveAt(START_MIN, date)).toBe(1);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "inserciones directas concurrentes: la garantía es de la base y no depende del servicio",
    async () => {
      const date = futureDate(9);

      // Sin lock de aplicación: dos escrituras realmente concurrentes que se solapan.
      const results = await Promise.allSettled([
        prisma.appointment.create({
          data: directAppointment({ serviceId: serviceA, date, startMin: START_MIN }),
        }),
        prisma.appointment.create({
          data: directAppointment({ serviceId: serviceB, date, startMin: OVERLAP_START_MIN }),
        }),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);
      expect(isAppointmentOverlapViolation((rejected[0] as PromiseRejectedResult).reason)).toBe(
        true,
      );

      const onDate = await prisma.appointment.count({
        where: {
          professionalProfileId,
          date: new Date(`${date}T00:00:00.000Z`),
          status: { not: "CANCELLED" },
        },
      });
      expect(onDate).toBe(1);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reservas guest concurrentes en ofertas distintas: exactamente una confirma",
    async () => {
      const date = futureDate(11);

      const results = await Promise.allSettled([
        bookAsGuest(serviceA, date, START_MIN, "a"),
        bookAsGuest(serviceB, date, START_MIN, "b"),
      ]);

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");
      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const reason = (rejected[0] as PromiseRejectedResult).reason;
      expect(reason).toBeInstanceOf(AppError);
      expect((reason as AppError).statusCode).toBe(409);

      expect(await countActiveAt(START_MIN, date)).toBe(1);
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "contrato HTTP: reservas concurrentes del mismo slot devuelven 201 y 409 (no 500)",
    async () => {
      const date = futureDate(13);
      const guestA = `overlap-http-a-${suffix}@test.invalid`;
      const guestB = `overlap-http-b-${suffix}@test.invalid`;
      guestEmails.push(guestA, guestB);

      const send = (serviceId: number, guestName: string, guestEmail: string) =>
        request(app)
          .post("/api/appointments/create-guest")
          .set(TENANT_HEADER, String(tenantId))
          .set("Idempotency-Key", newIdempotencyKey())
          .send({
            professionalProfileId,
            serviceId,
            date,
            startMin: START_MIN,
            guestName,
            guestEmail,
          });

      const [first, second] = await Promise.all([
        send(serviceA, "Invitado HTTP A", guestA),
        send(serviceB, "Invitado HTTP B", guestB),
      ]);

      expect([first.status, second.status].sort()).toEqual([201, 409]);

      expect(await countActiveAt(START_MIN, date)).toBe(1);
    },
    SUITE_TIMEOUT_MS,
  );
});
