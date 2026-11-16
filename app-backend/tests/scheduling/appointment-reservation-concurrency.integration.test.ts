/// ARCHIVO: tests/scheduling/appointment-reservation-concurrency.integration.test.ts
/// Prueba de integración contra PostgreSQL que demuestra la serialización de las reservas (Fase 6,
/// Misión 1 / D0-6/D0-8/D0-9) mediante el row-level lock compartido de `ProfessionalProfile`
/// (`SELECT id FROM "ProfessionalProfile" ... FOR UPDATE`).
///
/// Se ejercita el lock real del motor (no simulado) y se verifica con `pg_blocking_pids` que la
/// operación competidora espera ese mismo lock:
/// 1. Dos reservas concurrentes del **mismo slot** no pueden aceptarse ambas: la validación de
///    solapamiento sobre instantes reales (P1) queda protegida por el lock y una de las dos se
///    rechaza. Sin el lock, ambas podrían leer ausencia de solapamiento y escribir dos citas.
/// 2. Reserva concurrente vs. cambio de zona horaria (D0-9): ambas toman el lock del perfil como
///    primera operación, de modo que la reserva nunca usa una zona leída antes del cambio ni el
///    cambio reintroduce una zona inconsistente con citas ya creadas.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import prisma from "@/shared/database/prisma";
import { AppointmentService } from "@/modules/appointments/appointments.service";
import { PrismaCatalogReader } from "@/modules/catalog/infrastructure/prisma/prisma-catalog-reader";
import { GetAvailabilityUseCase } from "@/modules/scheduling";
import { PrismaActiveAppointmentReader } from "@/modules/scheduling/infrastructure/prisma/prisma-active-appointment-reader";
import { PrismaProfessionalTimeZoneReader } from "@/modules/scheduling/infrastructure/prisma/prisma-professional-time-zone-reader";
import { PrismaScheduleReader } from "@/modules/scheduling/infrastructure/prisma/prisma-schedule-reader";
import { PrismaProfessionalProfileRepository } from "@/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository";
import { SetProfessionalTimeZoneUseCase } from "@/modules/profiles/application/use-cases/set-professional-time-zone.use-case";
import { ProfessionalTimeZoneLockedError } from "@/modules/profiles/domain/profile-errors";

const SUITE_TIMEOUT_MS = 30_000;
const LOCK_DETECTION_TIMEOUT_MS = 3_000;
const START_MIN = 600;

interface Scenario {
  userId: number;
  professionalProfileId: number;
  tenantId: number;
  serviceId: number;
  clientProfileId: number;
  date: string;
}

describe("Integración Scheduling: serialización de reservas por el lock de ProfessionalProfile (PostgreSQL)", () => {
  const setTimeZoneUseCase = new SetProfessionalTimeZoneUseCase(
    new PrismaProfessionalProfileRepository(),
  );

  const userIds: number[] = [];
  const tenantIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];
  const specialtyIds: number[] = [];

  beforeAll(async () => {
    // Appointments consumen el contrato `CatalogReader` y la proyección de disponibilidad; se
    // ensamblan los adaptadores Prisma como lo hace el composition root, para no depender de
    // `app.wiring.ts`.
    const catalogReader = new PrismaCatalogReader();
    AppointmentService.injectDependencies({
      catalogReader,
      availability: new GetAvailabilityUseCase({
        catalogReader,
        timeZones: new PrismaProfessionalTimeZoneReader(),
        schedules: new PrismaScheduleReader(),
        appointments: new PrismaActiveAppointmentReader(),
      }),
    });

    // Calienta la conexión a Neon: la primera invocación puede fallar si el endpoint está
    // suspendido, lo que provocaría un falso negativo en la siembra.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        await prisma.$queryRaw`SELECT 1`;
        return;
      } catch {
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  }, SUITE_TIMEOUT_MS);

  afterAll(async () => {
    if (serviceIds.length > 0) {
      await prisma.appointment
        .deleteMany({ where: { serviceId: { in: serviceIds } } })
        .catch(() => {});
      // Invitados creados por `createGuest` (nombre prefijado para no tocar datos ajenos).
      await prisma.guestClient
        .deleteMany({ where: { name: { startsWith: "guest-resconc-" } } })
        .catch(() => {});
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

  /// Siembra un profesional aprobado, afiliado ACTIVE a un tenant ACTIVE, con una oferta activa,
  /// agenda de cobertura total, y un cliente. `timeZone: "UTC"` evita transiciones DST.
  async function seedScenario(): Promise<Scenario> {
    const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

    const specialty = await prisma.specialty.create({
      data: { name: `ReservaConc ${unique}`, isActive: true },
      select: { id: true },
    });
    specialtyIds.push(specialty.id);

    const proUser = await prisma.user.create({
      data: {
        email: `resconc-pro-${unique}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userIds.push(proUser.id);

    const profile = await prisma.professionalProfile.create({
      data: {
        userId: proUser.id,
        name: `Dr. Reserva ${unique}`,
        description: "Perfil para prueba de serialización de reservas",
        verificationStatus: "APPROVED",
        timeZone: "UTC",
      },
      select: { id: true },
    });

    const tenant = await prisma.tenant.create({
      data: { name: `Tenant ${unique}`, slug: `tenant-${unique}`, status: "ACTIVE" },
      select: { id: true },
    });
    tenantIds.push(tenant.id);

    await prisma.tenantMembership.create({
      data: { userId: proUser.id, tenantId: tenant.id, role: "OWNER", status: "ACTIVE" },
    });

    const affiliation = await prisma.professionalTenantAffiliation.create({
      data: {
        professionalProfileId: profile.id,
        tenantId: tenant.id,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    affiliationIds.push(affiliation.id);

    // Agenda de cobertura total (todos los días, 00:00–24:00) para no depender del día de la semana.
    await prisma.schedule.createMany({
      data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        profileId: profile.id,
        dayOfWeek,
        startMin: 0,
        endMin: 1440,
        isActive: true,
      })),
    });

    const service = await prisma.service.create({
      data: {
        name: `Servicio ${unique}`,
        description: "Oferta para prueba de concurrencia de reservas",
        durationMin: 30,
        price: "100.00",
        profileId: profile.id,
        affiliationId: affiliation.id,
        specialtyId: specialty.id,
      },
      select: { id: true },
    });
    serviceIds.push(service.id);

    const clientUser = await prisma.user.create({
      data: {
        email: `resconc-cli-${unique}@test.invalid`,
        password: "test-password-hash",
        role: "CLIENT",
      },
      select: { id: true },
    });
    userIds.push(clientUser.id);

    const clientProfile = await prisma.clientProfile.create({
      data: { userId: clientUser.id, name: `Cliente ${unique}` },
      select: { id: true },
    });

    const date = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);

    return {
      userId: proUser.id,
      professionalProfileId: profile.id,
      tenantId: tenant.id,
      serviceId: service.id,
      clientProfileId: clientProfile.id,
      date,
    };
  }

  /// Transacción retenedora que adquiere el lock de fila del perfil y lo mantiene hasta `release`.
  /// Devuelve el pid del backend que retiene el lock.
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

  /// Reserva una cita (Appointments) para el escenario dado, en `startMin`.
  function bookAppointment(scenario: Scenario, startMin: number): Promise<unknown> {
    return AppointmentService.create(
      scenario.clientProfileId,
      {
        professionalProfileId: scenario.professionalProfileId,
        serviceId: scenario.serviceId,
        date: scenario.date,
        startMin,
        notes: "reserva concurrente",
      },
      scenario.tenantId,
    );
  }

  /// Reserva guest (invitado) para el escenario dado, en `startMin`.
  function bookGuest(scenario: Scenario, startMin: number): Promise<unknown> {
    return AppointmentService.createGuest(
      scenario.professionalProfileId,
      {
        professionalProfileId: scenario.professionalProfileId,
        serviceId: scenario.serviceId,
        date: scenario.date,
        startMin,
        guestName: `guest-resconc-${scenario.professionalProfileId}-${startMin}`,
      },
      scenario.tenantId,
    );
  }

  /// Sondea `pg_blocking_pids` hasta observar al menos una sesión bloqueada por el holder que
  /// espera el lock del perfil (`FOR UPDATE` sobre "ProfessionalProfile").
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

  /// Espera a que el holder confirme la adquisición del lock, con un tope de tiempo.
  async function awaitLockAcquired(holder: { lockAcquired: Promise<void> }) {
    await Promise.race([
      holder.lockAcquired,
      new Promise<never>((_, reject) =>
        setTimeout(
          () => reject(new Error("Timeout esperando el lock del perfil")),
          5_000,
        ),
      ),
    ]);
  }

  it(
    "dos reservas concurrentes del mismo slot quedan serializadas por el lock del perfil: exactamente una gana (P1/D0-9)",
    async () => {
      const scenario = await seedScenario();
      const holder = startProfileLockHolder(scenario.professionalProfileId);

      try {
        await awaitLockAcquired(holder);

        // Ambas reservas compiten por el MISMO slot y el MISMO lock de perfil.
        const first = bookAppointment(scenario, START_MIN);
        const second = bookAppointment(scenario, START_MIN);
        first.catch(() => {});
        second.catch(() => {});

        expect(await waitForBlockedProfileLock(holder.getPid())).toBe(true);

        holder.release();

        const results = await Promise.allSettled([first, second]);
        const fulfilled = results.filter((r) => r.status === "fulfilled");
        const rejected = results.filter((r) => r.status === "rejected");

        // Sin el lock, la segunda reserva podría haber leído ausencia de solapamiento y también
        // haberse aceptado: la invariante es que sólo una cita queda persistida en el slot.
        expect(fulfilled).toHaveLength(1);
        expect(rejected).toHaveLength(1);

        const persisted = await prisma.appointment.count({
          where: {
            professionalProfileId: scenario.professionalProfileId,
            startMin: START_MIN,
          },
        });
        expect(persisted).toBe(1);
      } finally {
        holder.release();
        await holder.holderPromise.catch(() => {});
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reserva concurrente vs. cambio de zona horaria: el lock del perfil evita usar una zona inconsistente (D0-9)",
    async () => {
      const scenario = await seedScenario();
      const holder = startProfileLockHolder(scenario.professionalProfileId);
      const newTimeZone = "America/New_York";

      try {
        await awaitLockAcquired(holder);

        const createPromise = bookAppointment(scenario, START_MIN);
        const changePromise = setTimeZoneUseCase.execute(scenario.userId, {
          timeZone: newTimeZone,
        });
        createPromise.catch(() => {});
        changePromise.catch(() => {});

        expect(await waitForBlockedProfileLock(holder.getPid())).toBe(true);

        holder.release();

        const [createResult, changeResult] = await Promise.allSettled([
          createPromise,
          changePromise,
        ]);

        // La reserva siempre prospera: si el cambio ganó la carrera no había citas activas, y si
        // la reserva ganó, el cambio es lo único que puede rechazarse.
        expect(createResult.status).toBe("fulfilled");

        const profile = await prisma.professionalProfile.findUnique({
          where: { id: scenario.professionalProfileId },
          select: { timeZone: true },
        });
        const appointment = await prisma.appointment.findFirst({
          where: { professionalProfileId: scenario.professionalProfileId },
          select: { timeZone: true },
        });

        if (changeResult.status === "fulfilled") {
          // El cambio ganó: la reserva leyó la zona ya cambiada al adquirir el lock después.
          expect(changeResult.value.timeZone).toBe(newTimeZone);
          expect(profile?.timeZone).toBe(newTimeZone);
          expect(appointment?.timeZone).toBe(newTimeZone);
        } else {
          // La reserva ganó: el cambio se rechaza por citas activas y la zona permanece intacta.
          expect(changeResult.reason).toBeInstanceOf(ProfessionalTimeZoneLockedError);
          expect(profile?.timeZone).toBe("UTC");
          expect(appointment?.timeZone).toBe("UTC");
        }
      } finally {
        holder.release();
        await holder.holderPromise.catch(() => {});
      }
    },
    SUITE_TIMEOUT_MS,
  );

  it(
    "reserva guest vs. cambio de zona horaria en ambos órdenes: la cita nunca queda con zona obsoleta (D0-9)",
    async () => {
      const newTimeZone = "America/New_York";

      // Orden 1 — el cambio de zona primero (sin citas activas): la reserva guest posterior usa la
      // nueva zona y la cita se persiste con la zona vigente, no con una obsoleta.
      const first = await seedScenario();
      const changed = await setTimeZoneUseCase.execute(first.userId, {
        timeZone: newTimeZone,
      });
      expect(changed.timeZone).toBe(newTimeZone);

      await bookGuest(first, START_MIN);

      const apptAfterChange = await prisma.appointment.findFirst({
        where: { professionalProfileId: first.professionalProfileId },
        select: { timeZone: true },
      });
      expect(apptAfterChange?.timeZone).toBe(newTimeZone);

      // Orden 2 — la reserva guest primero: el cambio de zona se rechaza por citas activas y la
      // zona (del perfil y de la cita) permanece intacta.
      const second = await seedScenario();
      await bookGuest(second, START_MIN);

      await expect(
        setTimeZoneUseCase.execute(second.userId, { timeZone: newTimeZone }),
      ).rejects.toBeInstanceOf(ProfessionalTimeZoneLockedError);

      const profile = await prisma.professionalProfile.findUnique({
        where: { id: second.professionalProfileId },
        select: { timeZone: true },
      });
      const guestAppt = await prisma.appointment.findFirst({
        where: { professionalProfileId: second.professionalProfileId },
        select: { timeZone: true },
      });
      expect(profile?.timeZone).toBe("UTC");
      expect(guestAppt?.timeZone).toBe("UTC");
    },
    SUITE_TIMEOUT_MS,
  );
});
