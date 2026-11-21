/// ARCHIVO: tests/scheduling/schedule-concurrency.integration.test.ts
/// Pruebas de integración contra PostgreSQL que demuestran la serialización de la **gestión de
/// horarios** (Fase 6, Misión 3 — D0-3/D0-6/D0-9) mediante el row-level lock compartido de
/// `ProfessionalProfile` (`SELECT id FROM "ProfessionalProfile" ... FOR UPDATE`).
///
/// Se ejercita el lock real del motor (no simulado) y se verifica con `pg_blocking_pids` que la
/// operación competidora espera ese mismo lock. Los casos cubren los criterios de aceptación de la
/// Misión 3:
/// 1. Dos `CreateSchedule` concurrentes con rangos solapados no pueden insertar un solapamiento.
/// 2. Dos `UpdateSchedule` concurrentes, cada uno individualmente aditivo contra el estado previo,
///    no pueden producir un solapamiento.
/// 3. Reserva (normal y guest) vs. `UpdateSchedule`/`DeactivateSchedule`: como máximo una operación
///    incompatible confirma y el estado final respeta la cobertura de la agenda.
///
/// El lock de perfil es el MISMO que toman las reservas (the authenticated and guest booking use cases):
/// ambas familias de mutaciones quedan serializadas sobre la fila del perfil.

import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import prisma from "@/shared/database/prisma";
import { PrismaAppointmentBookingAdapter } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-booking-adapter";
import { PrismaCatalogReader } from "@/modules/catalog/infrastructure/prisma/prisma-catalog-reader";
import {
  CreateScheduleUseCase,
  DeactivateScheduleUseCase,
  UpdateScheduleUseCase,
  ValidateBookableSlotUseCase,
} from "@/modules/scheduling";
import { PrismaActiveAppointmentReader } from "@/modules/scheduling/infrastructure/prisma/prisma-active-appointment-reader";
import { PrismaProfessionalProfileLocator } from "@/modules/scheduling/infrastructure/prisma/prisma-professional-profile-locator";
import { PrismaScheduleReader } from "@/modules/scheduling/infrastructure/prisma/prisma-schedule-reader";
import { PrismaScheduleRepository } from "@/modules/scheduling/infrastructure/prisma/prisma-schedule-repository";
import {
  ScheduleCoverageError,
  ScheduleOverlapError,
} from "@/modules/scheduling";
import { AppError } from "@/shared/errors/AppError";
import { buildUTCDate } from "@/shared/time/appointment-datetime";
import { cleanupAppointmentsForProfessional, createAppointmentBookingUseCases } from "../support/appointment-booking-use-cases";

const SUITE_TIMEOUT_MS = 30_000;
const LOCK_DETECTION_TIMEOUT_MS = 3_000;

/// Duración de la oferta y slot de reserva usados en todo el escenario (30 min, múltiplo de 15).
const SERVICE_DURATION_MIN = 30;
const BOOK_START_MIN = 540; // 09:00 local

/// Día ISO `1=lunes … 7=domingo` de una fecha civil (UTC).
function isoWeekdayOf(civilDate: Date): number {
  const jsDay = civilDate.getUTCDay();
  return jsDay === 0 ? 7 : jsDay;
}

describe("Integración Scheduling: serialización de gestión de horarios por el lock de ProfessionalProfile (PostgreSQL)", () => {
  const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  // Casos de uso del CRUD de horarios con los adaptadores Prisma, ensamblados como el composition
  // root (no se depende de `app.wiring.ts`). El servicio legacy `ScheduleService` fue retirado en la
  // Misión 6; aquí se ejercitan los casos de uso de Scheduling directamente con una firma local
  // equivalente (`create`/`update`/`remove`).
  const createScheduleUseCase = new CreateScheduleUseCase(
    new PrismaProfessionalProfileLocator(),
    new PrismaScheduleRepository(),
  );
  const updateScheduleUseCase = new UpdateScheduleUseCase(
    new PrismaProfessionalProfileLocator(),
    new PrismaScheduleRepository(),
    new PrismaActiveAppointmentReader(),
  );
  const deactivateScheduleUseCase = new DeactivateScheduleUseCase(
    new PrismaProfessionalProfileLocator(),
    new PrismaScheduleRepository(),
    new PrismaActiveAppointmentReader(),
  );

  const scheduleOps = {
    create: (uid: number, data: { dayOfWeek: number; startMin: number; endMin: number }) =>
      createScheduleUseCase.execute({ userId: uid, data }),
    update: (
      uid: number,
      id: number,
      data: { startMin?: number; endMin?: number; isActive?: boolean },
    ) => updateScheduleUseCase.execute({ userId: uid, scheduleId: id, data }),
    remove: (uid: number, id: number) =>
      deactivateScheduleUseCase.execute({ userId: uid, scheduleId: id }),
  };

  let userId = 0;
  let professionalProfileId = 0;
  let tenantId = 0;
  let serviceId = 0;
  let clientProfileId = 0;
  let clientUserId = 0;
  let specialtyId = 0;
  let affiliationId = 0;
  let bookingAdapter: PrismaAppointmentBookingAdapter;
  let bookings: ReturnType<typeof createAppointmentBookingUseCases>;

  /// Fecha civil (UTC) de mañana y su día ISO: garantiza citas futuras respecto de `now`.
  let civilDate = "";
  let dayOfWeek = 0;

  beforeAll(async () => {
    // Appointments consume el contrato `CatalogReader` y la proyección de disponibilidad; se
    // ensamblan aquí los adaptadores Prisma como lo hace el composition root para no depender de
    // `app.wiring.ts`.
    const catalogReader = new PrismaCatalogReader();
    const schedules = new PrismaScheduleReader();
    const appointments = new PrismaActiveAppointmentReader();
    bookingAdapter = new PrismaAppointmentBookingAdapter({
      catalogReader,
      bookableSlotValidator: new ValidateBookableSlotUseCase(schedules, appointments),
    });

    // Calienta la conexión a Neon (el endpoint puede estar suspendido en el primer intento).
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        break;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }

    const tomorrow = new Date(Date.now() + 24 * 60 * 60 * 1000);
    tomorrow.setUTCHours(0, 0, 0, 0);
    civilDate = tomorrow.toISOString().slice(0, 10);
    dayOfWeek = isoWeekdayOf(tomorrow);

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `HorarioConc ${suffix}`, isActive: true },
        select: { id: true },
      })
    ).id;

    const proUser = await prisma.user.create({
      data: {
        email: `schedconc-pro-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userId = proUser.id;

    professionalProfileId = (
      await prisma.professionalProfile.create({
        data: {
          userId: proUser.id,
          name: `Dr. Horario ${suffix}`,
          description: "Perfil para prueba de concurrencia de horarios",
          verificationStatus: "APPROVED",
          // D0-1: UTC evita transiciones DST y hace determinista la cobertura.
          timeZone: "UTC",
        },
        select: { id: true },
      })
    ).id;

    tenantId = (
      await prisma.tenant.create({
        data: { name: `Tenant ${suffix}`, slug: `schedconc-${suffix}`, status: "ACTIVE" },
        select: { id: true },
      })
    ).id;

    await prisma.tenantMembership.create({
      data: { userId: proUser.id, tenantId, role: "OWNER", status: "ACTIVE" },
    });

    affiliationId = (
      await prisma.professionalTenantAffiliation.create({
        data: {
          professionalProfileId,
          tenantId,
          status: "ACTIVE",
        },
        select: { id: true },
      })
    ).id;

    serviceId = (
      await prisma.service.create({
        data: {
          name: `Servicio horario ${suffix}`,
          description: "Oferta para prueba de concurrencia de horarios",
          durationMin: SERVICE_DURATION_MIN,
          price: "150.00",
          profileId: professionalProfileId,
          affiliationId,
          specialtyId,
        },
        select: { id: true },
      })
    ).id;

    const clientUser = await prisma.user.create({
      data: {
        email: `schedconc-cli-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "CLIENT",
      },
      select: { id: true },
    });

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
    await prisma.schedule.deleteMany({ where: { profileId: professionalProfileId } }).catch(() => {});
    await bookings?.cleanupGuestIdempotency(tenantId).catch(() => {});
    // Guests creados por el caso de uso guest (nombre prefijado para no tocar datos ajenos).
    await prisma.guestClient
      .deleteMany({ where: { name: { startsWith: `guest-schedconc-${suffix}` } } })
      .catch(() => {});
    await prisma.service.deleteMany({ where: { id: serviceId } }).catch(() => {});
    await prisma.professionalTenantAffiliation
      .deleteMany({ where: { id: affiliationId } })
      .catch(() => {});
    await prisma.professionalProfile
      .deleteMany({ where: { id: professionalProfileId } })
      .catch(() => {});
    await prisma.clientProfile
      .deleteMany({ where: { id: clientProfileId } })
      .catch(() => {});
    await prisma.user.deleteMany({ where: { id: userId } }).catch(() => {});
    await prisma.clientProfile
      .deleteMany({ where: { name: `Cliente ${suffix}` } })
      .catch(() => {});
    await prisma.specialty.deleteMany({ where: { id: specialtyId } }).catch(() => {});
    await prisma.tenant.deleteMany({ where: { id: tenantId } }).catch(() => {});
  }, SUITE_TIMEOUT_MS);

  beforeEach(async () => {
    // Estado limpio por prueba: ni agenda ni citas del perfil se arrastran.
    await cleanupAppointmentsForProfessional(prisma, professionalProfileId);
    await prisma.schedule.deleteMany({ where: { profileId: professionalProfileId } });
  });

  /// Crea un bloque activo del perfil y devuelve su id.
  async function createBlock(
    day: number,
    startMin: number,
    endMin: number,
    isActive = true,
  ): Promise<number> {
    const schedule = await prisma.schedule.create({
      data: { profileId: professionalProfileId, dayOfWeek: day, startMin, endMin, isActive },
      select: { id: true },
    });
    return schedule.id;
  }

  /// Reserva normal (cliente registrado) contra el slot indicado.
  function bookNormal(startMin: number): Promise<unknown> {
    return bookings.authenticated(
      clientUserId,
      tenantId,
      { professionalProfileId, serviceId, date: civilDate, startMin },
    );
  }

  /// Reserva guest (invitado) contra el slot indicado.
  function bookGuest(startMin: number): Promise<unknown> {
    return bookings.guest(tenantId, `schedule-conc-${suffix}-${startMin}`, {
      professionalProfileId,
      serviceId,
      date: civilDate,
      startMin,
      guestName: `guest-schedconc-${suffix}-${startMin}`,
    });
  }

  /// Transacción retenedora que toma el lock de fila del perfil y lo mantiene hasta `release`.
  function startProfileLockHolder(profileId: number): {
    holderPromise: Promise<unknown>;
    lockAcquired: Promise<void>;
    release: () => void;
    getPid: () => number;
  } {
    let signalLockAcquired: () => void = () => {};
    const lockAcquired = new Promise<void>((resolve) => {
      signalLockAcquired = resolve;
    });

    let signalRelease: () => void = () => {};
    let released = false;
    const canRelease = new Promise<void>((resolve) => {
      signalRelease = () => {
        if (!released) {
          released = true;
          resolve();
        }
      };
    });

    let holderPid = 0;

    const holderPromise = prisma.$transaction(
      async (tx) => {
        const [{ pid }] =
          await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
        holderPid = pid;

        const rows = await tx.$queryRaw<Array<{ id: number }>>`
          SELECT id FROM "ProfessionalProfile" WHERE id = ${profileId} FOR UPDATE
        `;
        expect(rows.length).toBe(1);

        signalLockAcquired();
        await canRelease;
      },
      { timeout: 25_000, maxWait: 10_000 },
    );

    return {
      holderPromise,
      lockAcquired,
      release: signalRelease,
      getPid: () => holderPid,
    };
  }

  /// Espera a que el holder confirme la adquisición del lock, con un tope de tiempo.
  async function awaitLockAcquired(holder: { lockAcquired: Promise<void> }) {
    await Promise.race([
      holder.lockAcquired,
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("Timeout esperando el lock del perfil")), 5_000),
      ),
    ]);
  }

  /// Sondea `pg_blocking_pids` hasta observar una sesión bloqueada por el holder que espera el lock
  /// del perfil (`FOR UPDATE` sobre "ProfessionalProfile").
  async function waitForBlockedProfileLock(holderPid: number): Promise<boolean> {
    const deadline = Date.now() + LOCK_DETECTION_TIMEOUT_MS;
    while (Date.now() < deadline) {
      const waiting = await prisma.$queryRaw<Array<{ pid: number }>>`
        SELECT pid
        FROM pg_stat_activity
        WHERE ${holderPid} = ANY(pg_blocking_pids(pid))
          AND query ILIKE '%"ProfessionalProfile"%'
          AND query ILIKE '%FOR UPDATE%'
      `;
      if (waiting.length > 0) {
        return true;
      }
      await new Promise((resolve) => setTimeout(resolve, 25));
    }
    return false;
  }

  it(
    "dos CreateSchedule concurrentes con rangos solapados insertan como máximo un bloque (D0-9)",
    async () => {
      const holder = startProfileLockHolder(professionalProfileId);

      try {
        await awaitLockAcquired(holder);

        // Ambas altas compiten por el lock del MISMO perfil y sus rangos se solapan (540–600 vs
        // 570–630). Sin el lock, ambas podrían leer "sin solape" e insertarse (los `startMin` son
        // distintos, así que la restricción única tampoco lo impediría).
        const first = scheduleOps.create(userId, {
          dayOfWeek,
          startMin: 540,
          endMin: 600,
        });
        const second = scheduleOps.create(userId, {
          dayOfWeek,
          startMin: 570,
          endMin: 630,
        });
        first.catch(() => {});
        second.catch(() => {});

        expect(await waitForBlockedProfileLock(holder.getPid())).toBe(true);

        holder.release();

        const results = await Promise.allSettled([first, second]);
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        // La serialización garantiza que el perdedor se rechaza por dominio (solape), no por una
        // carrera de restricción única.
        expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ScheduleOverlapError);

        const activeBlocks = await prisma.schedule.count({
          where: { profileId: professionalProfileId, isActive: true },
        });
        expect(activeBlocks).toBe(1);
      } finally {
        holder.release();
        await holder.holderPromise.catch(() => {});
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "dos UpdateSchedule concurrentes, individualmente aditivos, no producen un solapamiento (D0-9)",
    async () => {
      // Estado previo: A 540–600 y B 660–720 (sin solape).
      const blockA = await createBlock(dayOfWeek, 540, 600);
      const blockB = await createBlock(dayOfWeek, 660, 720);

      const holder = startProfileLockHolder(professionalProfileId);

      try {
        await awaitLockAcquired(holder);

        // Cada cambio es válido contra el estado previo por separado:
        //  - A → 540–645 (645 < 660, no toca B original).
        //  - B → 615–720 (615 > 600, no toca A original).
        // Aplicados ambos, se solaparían (615 < 645): el lock debe impedirlo.
        const updateA = scheduleOps.update(userId, blockA, { endMin: 645 });
        const updateB = scheduleOps.update(userId, blockB, { startMin: 615 });
        updateA.catch(() => {});
        updateB.catch(() => {});

        expect(await waitForBlockedProfileLock(holder.getPid())).toBe(true);

        holder.release();

        const results = await Promise.allSettled([updateA, updateB]);
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");

        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);
        expect((rejected[0] as PromiseRejectedResult).reason).toBeInstanceOf(ScheduleOverlapError);

        // Invariante final: los bloques activos del día no se solapan.
        const blocks = await prisma.schedule.findMany({
          where: { profileId: professionalProfileId, dayOfWeek, isActive: true },
          select: { startMin: true, endMin: true },
        });
        expect(blocks).toHaveLength(2);
        const sorted = blocks.sort((a, b) => a.startMin - b.startMin);
        expect(sorted[1].startMin).toBeGreaterThanOrEqual(sorted[0].endMin);
      } finally {
        holder.release();
        await holder.holderPromise.catch(() => {});
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "CreateSchedule vs. DeactivateSchedule concurrentes: nunca quedan bloques activos solapados (D0-9)",
    async () => {
      // Bloque previo B 540–660. El alta compite por un rango que lo solapa (600–720).
      const blockB = await createBlock(dayOfWeek, 540, 660);

      const holder = startProfileLockHolder(professionalProfileId);

      try {
        await awaitLockAcquired(holder);

        const deactivate = scheduleOps.remove(userId, blockB);
        const create = scheduleOps.create(userId, { dayOfWeek, startMin: 600, endMin: 720 });
        deactivate.catch(() => {});
        create.catch(() => {});

        expect(await waitForBlockedProfileLock(holder.getPid())).toBe(true);

        holder.release();

        const results = await Promise.allSettled([deactivate, create]);
        // La desactivación siempre prospera (no hay citas que cubrir); el alta, según el orden,
        // puede rechazarse por solape si el bloque previo aún estaba activo.
        expect(results[0].status).toBe("fulfilled");

        // Invariante final: los bloques activos del día no se solapan.
        const active = await prisma.schedule.findMany({
          where: { profileId: professionalProfileId, dayOfWeek, isActive: true },
          select: { startMin: true, endMin: true },
        });
        const sorted = active.sort((a, b) => a.startMin - b.startMin);
        for (let i = 1; i < sorted.length; i++) {
          expect(sorted[i].startMin).toBeGreaterThanOrEqual(sorted[i - 1].endMin);
        }
      } finally {
        holder.release();
        await holder.holderPromise.catch(() => {});
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reserva normal vs. UpdateSchedule concurrentes: como máximo una operación incompatible confirma (D0-6/D0-9)",
    async () => {
      // Bloque 480–660 cubre el slot 540–570. El update incompatible reduce a 480–540.
      const blockId = await createBlock(dayOfWeek, 480, 660);

      const holder = startProfileLockHolder(professionalProfileId);

      try {
        await awaitLockAcquired(holder);

        const book = bookNormal(BOOK_START_MIN);
        const update = scheduleOps.update(userId, blockId, { endMin: 540 });
        book.catch(() => {});
        update.catch(() => {});

        expect(await waitForBlockedProfileLock(holder.getPid())).toBe(true);

        holder.release();

        const [bookResult, updateResult] = await Promise.allSettled([book, update]);
        const outcomes = [bookResult, updateResult];
        const fulfilled = outcomes.filter((r) => r.status === "fulfilled");
        expect(fulfilled).toHaveLength(1);

        const block = await prisma.schedule.findUnique({ where: { id: blockId } });
        const appointmentCount = await prisma.appointment.count({
          where: { professionalProfileId, startMin: BOOK_START_MIN },
        });

        if (bookResult.status === "fulfilled") {
          // La reserva ganó: la cita queda persistida y el update se rechaza por cobertura.
          expect(updateResult.status).toBe("rejected");
          expect((updateResult as PromiseRejectedResult).reason).toBeInstanceOf(
            ScheduleCoverageError,
          );
          expect(appointmentCount).toBe(1);
          expect(block?.endMin).toBe(660);
        } else {
          // El update ganó: la agenda se reduce y la reserva se rechaza por quedar fuera de horario.
          expect(bookResult.status).toBe("rejected");
          expect((bookResult as PromiseRejectedResult).reason).toBeInstanceOf(AppError);
          expect(appointmentCount).toBe(0);
          expect(block?.endMin).toBe(540);
        }
      } finally {
        holder.release();
        await holder.holderPromise.catch(() => {});
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reserva normal vs. DeactivateSchedule concurrentes: como máximo una operación incompatible confirma (D0-6/D0-9)",
    async () => {
      const blockId = await createBlock(dayOfWeek, 480, 660);

      const holder = startProfileLockHolder(professionalProfileId);

      try {
        await awaitLockAcquired(holder);

        const book = bookNormal(BOOK_START_MIN);
        const deactivate = scheduleOps.remove(userId, blockId);
        book.catch(() => {});
        deactivate.catch(() => {});

        expect(await waitForBlockedProfileLock(holder.getPid())).toBe(true);

        holder.release();

        const [bookResult, deactivateResult] = await Promise.allSettled([book, deactivate]);
        const outcomes = [bookResult, deactivateResult];
        expect(outcomes.filter((r) => r.status === "fulfilled")).toHaveLength(1);

        const block = await prisma.schedule.findUnique({ where: { id: blockId } });
        const appointmentCount = await prisma.appointment.count({
          where: { professionalProfileId, startMin: BOOK_START_MIN },
        });

        if (bookResult.status === "fulfilled") {
          expect(deactivateResult.status).toBe("rejected");
          expect((deactivateResult as PromiseRejectedResult).reason).toBeInstanceOf(
            ScheduleCoverageError,
          );
          expect(appointmentCount).toBe(1);
          expect(block?.isActive).toBe(true);
        } else {
          expect(bookResult.status).toBe("rejected");
          expect((bookResult as PromiseRejectedResult).reason).toBeInstanceOf(AppError);
          expect(appointmentCount).toBe(0);
          expect(block?.isActive).toBe(false);
        }
      } finally {
        holder.release();
        await holder.holderPromise.catch(() => {});
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reserva normal vs. actualización de horario: ambos órdenes dejan máximo una operación incompatible confirmada",
    async () => {
      // Orden 1 — la mutación de agenda primero: la reserva posterior queda fuera de horario.
      const blockId = await createBlock(dayOfWeek, 480, 660);
      await scheduleOps.update(userId, blockId, { endMin: 540 });

      await expect(bookNormal(BOOK_START_MIN)).rejects.toBeInstanceOf(AppError);
      expect(
        await prisma.appointment.count({ where: { professionalProfileId, startMin: BOOK_START_MIN } }),
      ).toBe(0);

      // Reinicio del estado para evaluar el orden inverso.
      await cleanupAppointmentsForProfessional(prisma, professionalProfileId);
      await prisma.schedule.deleteMany({ where: { profileId: professionalProfileId } });

      // Orden 2 — la reserva primero: la actualización incompatible se rechaza por cobertura.
      const blockId2 = await createBlock(dayOfWeek, 480, 660);
      await bookNormal(BOOK_START_MIN);

      await expect(
        scheduleOps.update(userId, blockId2, { endMin: 540 }),
      ).rejects.toBeInstanceOf(ScheduleCoverageError);

      const block = await prisma.schedule.findUnique({ where: { id: blockId2 } });
      const appointment = await prisma.appointment.findFirst({
        where: { professionalProfileId, startMin: BOOK_START_MIN },
        select: { status: true },
      });
      expect(block?.endMin).toBe(660);
      expect(appointment?.status).toBe("PENDING");
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reserva guest vs. actualización/desactivación de horario: ambos órdenes dejan máximo una operación incompatible confirmada",
    async () => {
      // Orden 1 — desactivar primero: la reserva guest posterior queda fuera de horario.
      const blockId = await createBlock(dayOfWeek, 480, 660);
      await scheduleOps.remove(userId, blockId);

      await expect(bookGuest(BOOK_START_MIN)).rejects.toBeInstanceOf(AppError);

      await cleanupAppointmentsForProfessional(prisma, professionalProfileId);
      await prisma.schedule.deleteMany({ where: { profileId: professionalProfileId } });

      // Orden 2 — la reserva guest primero: la desactivación incompatible se rechaza por cobertura.
      const blockId2 = await createBlock(dayOfWeek, 480, 660);
      await bookGuest(BOOK_START_MIN);

      await expect(scheduleOps.remove(userId, blockId2)).rejects.toBeInstanceOf(
        ScheduleCoverageError,
      );

      const block = await prisma.schedule.findUnique({ where: { id: blockId2 } });
      const appointment = await prisma.appointment.findFirst({
        where: { professionalProfileId, startMin: BOOK_START_MIN },
        select: { status: true, guestId: true },
      });
      expect(block?.isActive).toBe(true);
      expect(appointment?.status).toBe("PENDING");
      expect(appointment?.guestId).not.toBeNull();
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "la cita futura activa se evalúa con sus instantes reales: una cita cancelada no bloquea la desactivación",
    async () => {
      // Cita cancelada en el bloque: no debe impedir la desactivación (D0-6).
      const blockId = await createBlock(dayOfWeek, 480, 660);
      await prisma.appointment.create({
        data: {
          clientProfileId,
          professionalProfileId,
          serviceId,
          date: new Date(`${civilDate}T00:00:00.000Z`),
          startMin: BOOK_START_MIN,
          endMin: BOOK_START_MIN + SERVICE_DURATION_MIN,
          timeZone: "UTC",
          startsAt: buildUTCDate(new Date(`${civilDate}T00:00:00.000Z`), BOOK_START_MIN),
          endsAt: buildUTCDate(
            new Date(`${civilDate}T00:00:00.000Z`),
            BOOK_START_MIN + SERVICE_DURATION_MIN,
          ),
          status: "CANCELLED",
        },
      });

      await expect(scheduleOps.remove(userId, blockId)).resolves.toMatchObject({
        isActive: false,
      });
    },
    SUITE_TIMEOUT_MS,
  );
});
