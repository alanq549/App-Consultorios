// appointments.service.ts
import prisma from "@/shared/database/prisma";
import {
  PrismaTransactionRunner,
  extractPrismaClientFromContext,
  TransactionContext,
  TransactionRunner,
} from "@/shared/database/prisma-transaction-context";
import { lockServiceRowForUpdate } from "@/shared/database/service-row-lock";
import { lockProfessionalProfileForUpdate } from "@/shared/database/professional-profile-row-lock";
import { AppError } from "@/shared/errors/AppError";
import { AppointmentParticipant } from "./domain/appointment-participant";
import { createAppointmentSnapshot } from "./domain/appointment-snapshot";
import {
  AppointmentTransitionRejectedError,
  assertPaymentTransition,
  assertAppointmentLifecycleTransition,
  APPOINTMENT_PAYMENT_AUDIT_READ,
  canReadAppointmentPaymentAudit,
  PaymentTransitionRejectedError,
} from "./domain/appointment-lifecycle-policy";
import { calculateGuestEligibility } from "./domain/guest-retention";
import {
  AppointmentResponseDTO,
  AppointmentPaymentAuditDTO,
  AppointmentPaymentAuditPageDTO,
  CreateAppointmentDTO,
  CreateGuestAppointmentDTO,
} from "./appointments.dto";
import { isAppointmentOverlapViolation } from "./appointment-overlap-error";
/* import { appointmentQueue } from "./appointment.worker"; */
import type { AppointmentOutboxPort } from "./application/ports/appointment-outbox.port";
import type { BookableService, CatalogReader } from "@/modules/catalog";
import type { AvailabilityQuery, AvailabilitySlot, BookableSlotValidator } from "@/modules/scheduling";
import { BookableSlotRejectedError } from "@/modules/scheduling";
import { tryAppointmentInstants } from "@/shared/time/appointment-datetime";
import {
  CivilDate,
  InvalidCivilDateError,
  NonexistentLocalTimeError,
  AmbiguousLocalTimeError,
  civilDateToUtcMidnight,
  localMinutesOfDay,
  parseCivilDate,
  resolveZonedInstant,
} from "@/shared/time/zoned-datetime";

const MINUTES_PER_HOUR = 60;

/// Cliente transaccional para las reservas. La creación de una cita se ejecuta dentro de una
/// transacción y toma el lock de fila de la oferta (`Service`) antes de leerla y de insertar,
/// compartiendo el punto de serialización con el ciclo de vida de la oferta en Catalog (D5).
const transactionRunner = new PrismaTransactionRunner();

/// Cliente Prisma global o transaccional, según el contexto de ejecución.
type Db = ReturnType<typeof extractPrismaClientFromContext>;

export interface PaymentTransitionExecutionHooks {
  /** Optional synchronization seam for deterministic concurrency integration tests. */
  afterReadBeforeCompareAndSet?: () => Promise<void>;
}

/// Dependencias inyectadas desde el Composition Root (src/app.wiring.ts).
/// Appointments no importa el repositorio Prisma del catálogo: consume el contrato `CatalogReader`.
export interface AppointmentServiceDependencies {
  catalogReader: CatalogReader;
  /// Proyección de disponibilidad (Misión 4): el cálculo vive en Scheduling —dueño de la agenda y
  /// de la política de slots (D0-4)—; Appointments solo lo expone en su ruta.
  availability: AvailabilityQuery;
  bookableSlotValidator: BookableSlotValidator;
  appointmentOutbox?: AppointmentOutboxPort;
}

export class AppointmentService {
  private static dependencies?: AppointmentServiceDependencies;

  /// Inyecta el contrato de lectura reservable de Catalog sin acoplar Appointments a su
  /// infraestructura de persistencia.
  static injectDependencies(deps: AppointmentServiceDependencies): void {
    AppointmentService.dependencies = { ...AppointmentService.dependencies, ...deps };
  }

  private static getCatalogReader(): CatalogReader {
    const reader = AppointmentService.dependencies?.catalogReader;
    if (!reader) {
      throw new Error(
        "[AppointmentService] CatalogReader no ha sido inyectado. " +
          "Asegúrese de conectar las dependencias desde el composition root (src/app.wiring.ts).",
      );
    }
    return reader;
  }

  private static getAvailabilityQuery(): AvailabilityQuery {
    const query = AppointmentService.dependencies?.availability;
    if (!query) {
      throw new Error(
        "[AppointmentService] AvailabilityQuery no ha sido inyectado. " +
          "Asegúrese de conectar las dependencias desde el composition root (src/app.wiring.ts).",
      );
    }
    return query;
  }

  private static getBookableSlotValidator(): BookableSlotValidator {
    const validator = AppointmentService.dependencies?.bookableSlotValidator;
    if (!validator) {
      throw new Error("[AppointmentService] BookableSlotValidator no ha sido inyectado desde Scheduling.");
    }
    return validator;
  }

  // Booking persistence contract called by CreateAppointmentUseCase inside its UoW.
  static async createInTransaction(
    clientProfileId: number,
    data: CreateAppointmentDTO,
    tenantId: number,
    tx: TransactionContext,
  ): Promise<AppointmentResponseDTO | null> {
    const catalogReader = AppointmentService.getCatalogReader();
    const db = extractPrismaClientFromContext(tx) as Db;
    const service = await catalogReader.getBookableService(
      data.serviceId,
      data.professionalProfileId,
      tenantId,
      tx,
    );
    if (!service) return null;

    const timeZone = await this.resolveProfileTimeZone(db, data.professionalProfileId);
    const professionalSnapshot = await this.loadProfessionalSnapshot(db, data.professionalProfileId);
    const snapshot = createAppointmentSnapshot({ service, professional: professionalSnapshot, tenantId });
    const civil = this.parseCivilDateOrThrow(data.date);
    const appointmentDate = civilDateToUtcMidnight(civil);
    const { startMin, endMin, startsAt, endsAt } = this.resolveReservationInstants(civil, data.startMin, service.durationMin, timeZone);
    if (startsAt <= new Date()) throw new AppError("No puedes crear citas en el pasado", 400);

    try {
      await AppointmentService.getBookableSlotValidator().validate({
        professionalProfileId: data.professionalProfileId,
        civilDate: civil,
        appointmentDate,
        timeZone,
        startMin,
        startsAt,
        endsAt,
      }, tx);
    } catch (error) {
      if (error instanceof BookableSlotRejectedError) throw new AppError(error.message, 409);
      throw error;
    }

    const participant = AppointmentParticipant.fromClient(clientProfileId);
    const created = await this.persistAppointment(() => db.appointment.create({
      data: {
        clientProfileId: participant.clientProfileId,
        guestId: null,
        professionalProfileId: data.professionalProfileId,
        serviceId: data.serviceId,
        date: appointmentDate,
        startMin,
        endMin,
        timeZone,
        startsAt,
        endsAt,
        notes: data.notes,
        ...snapshot,
        snapshotStatus: "VERIFIED",
        creationSource: "APPLICATION",
      },
      include: {
        professional: { include: { user: true, specialties: { where: { status: "APPROVED" }, include: { specialty: true } } } },
        clientProfile: { include: { user: true } },
      },
    }));
    return this.mapToDTO(created, false, service);
  }

  /** @deprecated Compatibility entry point for existing internal callers; HTTP uses CreateAppointmentUseCase. */
  static async create(
    clientProfileId: number,
    data: CreateAppointmentDTO,
    tenantId: number,
  ): Promise<AppointmentResponseDTO | null> {
    const appointment = await transactionRunner.run(async (tx) => {
      await lockProfessionalProfileForUpdate(data.professionalProfileId, tx);
      await lockServiceRowForUpdate(data.serviceId, tx);
      return this.createInTransaction(clientProfileId, data, tenantId, tx);
    });
    return appointment;
  }

  // Crear cita para guest (reserva interna completa con guestId y endsAt)
  static async createGuestBooking(
    professionalProfileId: number,
    data: CreateGuestAppointmentDTO,
    tenantId: number,
    tx?: TransactionContext,
  ): Promise<{
    appointment: AppointmentResponseDTO;
    guestId: number;
    endsAt: Date;
  } | null> {
    if (!tx) {
      return transactionRunner.run(async (innerTx) => {
        await lockProfessionalProfileForUpdate(professionalProfileId, innerTx);
        await lockServiceRowForUpdate(data.serviceId, innerTx);
        return this.createGuestBooking(professionalProfileId, data, tenantId, innerTx);
      });
    }

    const catalogReader = AppointmentService.getCatalogReader();
    const db = extractPrismaClientFromContext(tx) as Db;

    const service = await catalogReader.getBookableService(
      data.serviceId,
      professionalProfileId,
      tenantId,
      tx,
    );

    if (!service) {
      return null;
    }

    const timeZone = await this.resolveProfileTimeZone(db, professionalProfileId);
    const professionalSnapshot = await this.loadProfessionalSnapshot(
      db,
      professionalProfileId,
    );
    const snapshot = createAppointmentSnapshot({
      service,
      professional: professionalSnapshot,
      tenantId,
    });

    const civil = this.parseCivilDateOrThrow(data.date);
    const appointmentDate = civilDateToUtcMidnight(civil);
    const { startMin, endMin, startsAt, endsAt } =
      this.resolveReservationInstants(
        civil,
        data.startMin,
        service.durationMin,
        timeZone,
      );

    const now = new Date();

    if (startsAt <= now) {
      throw new AppError("No puedes crear citas en el pasado", 400);
    }

    try {
      await AppointmentService.getBookableSlotValidator().validate({
        professionalProfileId,
        civilDate: civil,
        appointmentDate,
        timeZone,
        startMin,
        startsAt,
        endsAt,
      }, tx);
    } catch (error) {
      if (error instanceof BookableSlotRejectedError) throw new AppError(error.message, 409);
      throw error;
    }

    // D0-2: sin deduplicar por email/nombre — cada reserva guest genera su identidad independiente
    const guest = await db.guestClient.create({
      data: {
        name: data.guestName,
        email: data.guestEmail ?? null,
        phone: data.guestPhone ?? null,
      },
    });

    // Invariante de dominio D0-1: participante XOR
    const participant = AppointmentParticipant.fromGuest(guest.id);

    const created = await this.persistAppointment(() =>
      db.appointment.create({
        data: {
          guestId: participant.guestId,
          clientProfileId: null,
          professionalProfileId,
          serviceId: data.serviceId,
          date: appointmentDate,
          startMin,
          endMin,
          /// Snapshot de zona e instantes autoritativos (D0-1).
          timeZone,
          startsAt,
          endsAt,
          notes: data.notes,
          ...snapshot,
          snapshotStatus: "VERIFIED",
          creationSource: "APPLICATION",
        },
        include: {
          professional: {
            include: {
              user: true,
              specialties: {
                where: { status: "APPROVED" },
                include: { specialty: true },
              },
            },
          },
          guest: true,
        },
      }),
    );

    // D0-12: recalcular elegibilidad a partir de MAX(endsAt) de todas las citas del guest
    const aggregate = await db.appointment.aggregate({
      where: { guestId: guest.id, endsAt: { not: null } },
      _max: { endsAt: true },
    });
    const maxEndsAt =
      aggregate._max.endsAt && aggregate._max.endsAt > endsAt
        ? aggregate._max.endsAt
        : endsAt;
    const eligibleAt = calculateGuestEligibility(maxEndsAt);
    await db.guestRetention.upsert({
      where: { guestId: guest.id },
      create: {
        guestId: guest.id,
        eligibleAt,
        status: "PENDING",
      },
      update: {
        eligibleAt,
      },
    });

    return {
      appointment: this.mapToDTO(created, true, service),
      guestId: guest.id,
      endsAt: maxEndsAt,
    };
  }

  // Crear cita para guest (retrocompatibilidad)
  static async createGuest(
    professionalProfileId: number,
    data: CreateGuestAppointmentDTO,
    tenantId: number,
  ): Promise<AppointmentResponseDTO | null> {
    const booking = await this.createGuestBooking(professionalProfileId, data, tenantId);
    return booking ? booking.appointment : null;
  }

  // Actualizar estado por profesional
  static async updateStatusByProfessional(
    professionalUserId: number,
    appointmentId: number,
    status: "CONFIRMED" | "CANCELLED",
  ): Promise<AppointmentResponseDTO> {
    let updated: any;
    try {
      ({ updated } = await transactionRunner.run(async (tx) => {
        const db = extractPrismaClientFromContext(tx) as Db;
        const professionalProfile = await db.professionalProfile.findUnique({
          where: { userId: professionalUserId },
          select: { id: true },
        });
        if (!professionalProfile) throw new AppError("Profesional no encontrado", 404);

        const appointment = await db.appointment.findUnique({
          where: { id: appointmentId },
          include: { service: true, professional: { include: { user: true, specialties: { where: { status: "APPROVED" }, include: { specialty: true } } } }, clientProfile: { include: { user: true } }, guest: true },
        });
        if (!appointment) throw new AppError("Cita no encontrada", 404);
        if (appointment.professionalProfileId !== professionalProfile.id) {
          throw new AppError("No autorizado", 403);
        }

        const now = new Date();
        const instants = tryAppointmentInstants(appointment);
        this.assertLifecyclePolicy({
          from: appointment.status,
          to: status,
          actor: "PROFESSIONAL_OWNER",
          now,
          startsAt: instants?.startsAt ?? null,
          endsAt: instants?.endsAt ?? null,
        });

        const previousStatus = appointment.status as "PENDING" | "CONFIRMED";
        const result = await db.appointment.updateMany({
          where: { id: appointmentId, status: previousStatus, lifecycleVersion: appointment.lifecycleVersion },
          data: { status, lifecycleVersion: { increment: 1 } },
        });
        if (result.count !== 1) throw new AppError("La cita fue modificada por otro proceso", 409);

        const updated = await db.appointment.findUnique({
          where: { id: appointmentId },
          include: { service: true, professional: { include: { user: true, specialties: { where: { status: "APPROVED" }, include: { specialty: true } } } }, clientProfile: { include: { user: true } }, guest: true },
        });
        if (!updated) throw new AppError("Cita no encontrada", 404);
        const outbox = AppointmentService.dependencies?.appointmentOutbox;
        if (!outbox?.enqueue) throw new Error("AppointmentOutbox no está configurado para transiciones.");
        await outbox.enqueue({
          aggregateId: appointment.id,
          aggregateVersion: updated.lifecycleVersion,
          eventOrdinal: 0,
          eventType: "APPOINTMENT_STATUS_CHANGED",
          payload: {
            appointmentId: appointment.id,
            clientUserId: appointment.clientProfile?.userId ?? null,
            professionalUserId: appointment.professional.userId,
            fromStatus: previousStatus,
            toStatus: status,
            cancelledBy: status === "CANCELLED" ? "PROFESSIONAL" : undefined,
            actor: { type: "PROFESSIONAL", userId: professionalUserId },
          },
        }, tx);
        return { previousStatus, updated };
      }));
    } catch (error) {
      this.rethrowLifecyclePolicyError(error);
    }

    if (updated.guest && status === "CANCELLED") {
      console.log("Enviar email a guest:", updated.guest.email);
    }

    return this.mapToDTO(updated, !!updated.guest);
  }

  static async cancelByClient(
    clientUserId: number,
    appointmentId: number,
  ): Promise<AppointmentResponseDTO> {
    let updated: any;
    try {
      updated = await transactionRunner.run(async (tx) => {
        const db = extractPrismaClientFromContext(tx) as Db;
        const clientProfile = await db.clientProfile.findUnique({
          where: { userId: clientUserId },
          select: { id: true, userId: true },
        });
        if (!clientProfile) throw new AppError("Perfil de cliente no encontrado", 404);
        const appointment = await db.appointment.findUnique({ where: { id: appointmentId } });
        if (!appointment) throw new AppError("Cita no encontrada", 404);
        if (appointment.clientProfileId !== clientProfile.id) {
          throw new AppError("No autorizado", 403);
        }

        const instants = tryAppointmentInstants(appointment);
        this.assertLifecyclePolicy({
          from: appointment.status,
          to: "CANCELLED",
          actor: "CLIENT_PARTICIPANT",
          now: new Date(),
          startsAt: instants?.startsAt ?? null,
          endsAt: instants?.endsAt ?? null,
        });
        const result = await db.appointment.updateMany({
          where: { id: appointmentId, clientProfileId: clientProfile.id, status: appointment.status, lifecycleVersion: appointment.lifecycleVersion },
          data: { status: "CANCELLED", lifecycleVersion: { increment: 1 } },
        });
        if (result.count !== 1) throw new AppError("La cita fue modificada por otro proceso", 409);

        const updated = await db.appointment.findUnique({
          where: { id: appointmentId },
          include: { service: true, professional: { include: { user: true, specialties: { where: { status: "APPROVED" }, include: { specialty: true } } } }, clientProfile: { include: { user: true } }, guest: true },
        });
        if (!updated) return null;
        const outbox = AppointmentService.dependencies?.appointmentOutbox;
        if (!outbox?.enqueue) throw new Error("AppointmentOutbox no está configurado para transiciones.");
        await outbox.enqueue({
          aggregateId: appointment.id,
          aggregateVersion: updated.lifecycleVersion,
          eventOrdinal: 0,
          eventType: "APPOINTMENT_STATUS_CHANGED",
          payload: {
            appointmentId: appointment.id,
            clientUserId: clientProfile.userId,
            professionalUserId: updated.professional.userId,
            fromStatus: appointment.status,
            toStatus: "CANCELLED",
            cancelledBy: "CLIENT",
            actor: { type: "CLIENT", userId: clientUserId },
          },
        }, tx);
        return updated;
      });
    } catch (error) {
      this.rethrowLifecyclePolicyError(error);
    }
    if (!updated) throw new AppError("Cita no encontrada", 404);
    return this.mapToDTO(updated, !!updated.guest);
  }

  private static assertLifecyclePolicy(input: Parameters<typeof assertAppointmentLifecycleTransition>[0]): void {
    try {
      assertAppointmentLifecycleTransition(input);
    } catch (error) {
      this.rethrowLifecyclePolicyError(error);
    }
  }

  private static rethrowLifecyclePolicyError(error: unknown): never {
    if (error instanceof AppointmentTransitionRejectedError) {
      const statusCode = error.code === "ACTOR" ? 403 : 409;
      throw new AppError(error.message, statusCode, error.code);
    }
    throw error;
  }

  static async updatePaymentByProfessional(
    userId: number,
    appointmentId: number,
    input: { status: "CONFIRMED" | "FAILED"; reasonCode: string; commandId: string },
    runner: TransactionRunner = transactionRunner,
    hooks: PaymentTransitionExecutionHooks = {},
  ) {
    try {
      return await runner.run(async (context) => {
        const db = extractPrismaClientFromContext(context) as Db;
        const appointment = await db.appointment.findUnique({ where: { id: appointmentId }, select: { payment: true, professional: { select: { userId: true } } } });
        if (!appointment) throw new AppError("Cita no encontrada", 404);
        if (appointment.professional.userId !== userId) throw new AppError("No autorizado", 403);
        const priorCommand = await db.appointmentPaymentTransition.findUnique({ where: { appointmentId_commandId: { appointmentId, commandId: input.commandId } } });
        if (priorCommand) {
          if (priorCommand.actorRef !== `user:${userId}` || priorCommand.toStatus !== input.status || priorCommand.reasonCode !== input.reasonCode) {
            throw new AppError("commandId ya fue usado para otro comando", 409);
          }
          return { payment: priorCommand.toStatus, replayed: true };
        }

        assertPaymentTransition({ from: appointment.payment, to: input.status, actor: "PROFESSIONAL_OWNER", reasonCode: input.reasonCode });
        await hooks.afterReadBeforeCompareAndSet?.();
        const changed = await db.appointment.updateMany({ where: { id: appointmentId, payment: appointment.payment }, data: { payment: input.status } });
        if (changed.count !== 1) {
          const concurrentCommand = await db.appointmentPaymentTransition.findUnique({ where: { appointmentId_commandId: { appointmentId, commandId: input.commandId } } });
          if (concurrentCommand && concurrentCommand.actorRef === `user:${userId}` && concurrentCommand.toStatus === input.status && concurrentCommand.reasonCode === input.reasonCode) {
            return { payment: concurrentCommand.toStatus, replayed: true };
          }
          throw new AppError("El estado de pago cambió en otro comando", 409);
        }
        await db.appointmentPaymentTransition.create({ data: { appointmentId, action: "TRANSITION", fromStatus: appointment.payment, toStatus: input.status, actorType: "USER", actorRef: `user:${userId}`, reasonCode: input.reasonCode, commandId: input.commandId } });
        return { payment: input.status, replayed: false };
      });
    } catch (error) {
      if (error instanceof PaymentTransitionRejectedError) throw new AppError(error.message, 409);
      throw error;
    }
  }

  static async readPaymentAudit(userId: number, appointmentId: number, pagination: { limit: number; cursor?: number }, runner: TransactionRunner = transactionRunner): Promise<AppointmentPaymentAuditPageDTO> {
    return runner.run(async (context) => {
      const db = extractPrismaClientFromContext(context) as Db;
      const appointment = await db.appointment.findUnique({ where: { id: appointmentId }, select: { professional: { select: { userId: true } } } });
      if (!appointment) throw new AppError("Cita no encontrada", 404);
      const allowedIds = (process.env[`${APPOINTMENT_PAYMENT_AUDIT_READ}_USER_IDS`] ?? "").split(",").map((id) => Number(id.trim())).filter((id) => Number.isSafeInteger(id) && id > 0);
      if (!canReadAppointmentPaymentAudit({ actorUserId: userId, professionalOwnerUserId: appointment.professional.userId, capabilityUserIds: allowedIds })) throw new AppError("No autorizado", 403);
      const records = await db.appointmentPaymentTransition.findMany({
        where: { appointmentId, action: "TRANSITION", ...(pagination.cursor ? { id: { gt: pagination.cursor } } : {}) },
        orderBy: { id: "asc" },
        take: pagination.limit + 1,
        select: { id: true, action: true, fromStatus: true, toStatus: true, actorRef: true, reasonCode: true, occurredAt: true },
      });
      await db.appointmentPaymentTransition.create({ data: { appointmentId, action: "READ", actorType: "USER", actorRef: `user:${userId}` } });
      const hasMore = records.length > pagination.limit;
      const page = hasMore ? records.slice(0, pagination.limit) : records;
      return {
        events: page.map((record) => ({ ...record, action: "TRANSITION" as const, occurredAt: record.occurredAt.toISOString() })),
        nextCursor: hasMore ? page[page.length - 1].id : null,
      };
    });
  }

  // Obtener próximas citas de un usuario (cliente o profesional)
  static async getUpcomingAppointmentsByUser(
    userId: number,
  ): Promise<AppointmentResponseDTO[]> {
    const clientProfile = await prisma.clientProfile.findUnique({
      where: { userId },
    });

    const professionalProfile = await prisma.professionalProfile.findUnique({
      where: { userId },
    });

    const where: any = {};

    if (clientProfile) {
      where.OR = [{ clientProfileId: clientProfile.id }];
    }

    if (professionalProfile) {
      where.OR = where.OR
        ? [...where.OR, { professionalProfileId: professionalProfile.id }]
        : [{ professionalProfileId: professionalProfile.id }];
    }

    if (!where.OR) return [];

    const appointments = await prisma.appointment.findMany({
      where: {
        ...where,
        status: { not: "CANCELLED" },
      },
      include: {
        service: true,
        professional: {
          include: {
            user: true,
            specialties: {
              where: { status: "APPROVED" },
              include: { specialty: true },
            },
          },
        },
        clientProfile: { include: { user: true } },
        guest: true,
      },
      orderBy: { date: "asc" },
    });

    const now = new Date();

    // Filtrar solo citas que todavía no pasaron (instante autoritativo `startsAt`, con fallback D0-1)
    const upcoming = appointments.filter((appt) => {
      const instants = tryAppointmentInstants(appt);

      /// P2: una fila irresoluble se omite (y se registra) en lugar de reinterpretarla como si ya
      /// estuviera reconciliada.
      if (!instants) {
        console.warn(
          `[Appointments] Se omitió la cita ${appt.id} en "próximas": no tiene instantes autoritativos.`,
        );
        return false;
      }

      return instants.startsAt >= now;
    });

    // Mapear usando el helper central para mantener consistencia
    return upcoming.map((appt) => this.mapToDTO(appt, !!appt.guest));
  }

  // Obtener todas las citas de un usuario (cliente o profesional)
  static async getAppointmentsByUser(
    userId: number,
  ): Promise<AppointmentResponseDTO[]> {
    const clientProfile = await prisma.clientProfile.findUnique({
      where: { userId },
    });
    const professionalProfile = await prisma.professionalProfile.findUnique({
      where: { userId },
    });

    const where: any = {};

    if (clientProfile) {
      where.OR = [{ clientProfileId: clientProfile.id }];
    }
    if (professionalProfile) {
      where.OR = where.OR
        ? [...where.OR, { professionalProfileId: professionalProfile.id }]
        : [{ professionalProfileId: professionalProfile.id }];
    }

    if (!where.OR) return []; // usuario sin citas

    const appointments = await prisma.appointment.findMany({
      where: {
        OR: [{ clientProfile: { userId } }, { professional: { userId } }],
      },
      include: {
        service: true,
        professional: {
          include: {
            user: true,
            specialties: {
              where: { status: "APPROVED" },
              include: { specialty: true },
            },
          },
        },
        clientProfile: { include: { user: true } },
        guest: true,
        review: true,
      },
      orderBy: { date: "desc" },
    });

    // Mapear usando el helper central
    return appointments.map((appt) => this.mapToDTO(appt, !!appt.guest));
  }

  // Slots disponibles
  ///
  /// Fase 6 (Misión 4): el cálculo de disponibilidad vive en Scheduling —dueño de la agenda y de la
  /// política de slots (D0-4)— y se consume por el contrato `AvailabilityQuery` (D0-1/D0-7/D0-8).
  /// Appointments solo expone la ruta; el resultado es una proyección informativa que no reserva ni
  /// retiene slots. `null` → 404 uniforme; los errores de dominio de Scheduling se traducen a HTTP
  /// en el controlador.
  static async getAvailability(
    professionalProfileId: number,
    serviceId: number,
    civil: CivilDate,
    tenantId: number,
  ): Promise<AvailabilitySlot[] | null> {
    return AppointmentService.getAvailabilityQuery().execute({
      professionalProfileId,
      serviceId,
      tenantId,
      civil,
    });
  }

  // -----------------------------
  // 🔒 Helpers privados
  // -----------------------------

  /// Lee la zona horaria del profesional dentro de la transacción de reserva. Sin zona configurada,
  /// la reserva falla explícitamente (D0-1): nunca se asume UTC ni la zona del host.
  private static async resolveProfileTimeZone(
    db: Db,
    professionalProfileId: number,
  ): Promise<string> {
    const profile = await db.professionalProfile.findUnique({
      where: { id: professionalProfileId },
      select: { timeZone: true },
    });

    const timeZone = profile?.timeZone ?? null;
    if (!timeZone) {
      throw new AppError(
        "El profesional aún no ha configurado su zona horaria; no es posible reservar.",
        409,
      );
    }
    return timeZone;
  }

  private static async loadProfessionalSnapshot(
    db: Db,
    professionalProfileId: number,
  ): Promise<{ name: string; lastName: string | null }> {
    const profile = await db.professionalProfile.findUnique({
      where: { id: professionalProfileId },
      select: { name: true, lastName: true },
    });
    if (!profile) {
      throw new AppError("Perfil profesional no encontrado", 404);
    }
    return { name: profile.name, lastName: profile.lastName };
  }

  /// Descompone la fecha civil validando que sea un día de calendario real.
  private static parseCivilDateOrThrow(date: string): CivilDate {
    try {
      return parseCivilDate(date);
    } catch (err) {
      if (err instanceof InvalidCivilDateError) {
        throw new AppError("Fecha inválida", 400);
      }
      throw err;
    }
  }

  /// Resuelve los instantes autoritativos de una reserva a partir de la fecha civil y la zona.
  ///
  /// `startsAt` es el instante real del inicio; `endsAt` es el fin por **tiempo transcurrido**
  /// (D0-8), por lo que cruza correctamente un cambio DST. `endMin` es el **minuto local real** del
  /// fin en la misma fecha civil del inicio (P1); si el fin cae en el día civil siguiente, `endMin`
  /// resulta menor que `startMin` (señal de cruce de medianoche). `startsAt`/`endsAt` son siempre
  /// los valores autoritativos.
  private static resolveReservationInstants(
    civil: CivilDate,
    startMin: number,
    durationMin: number,
    timeZone: string,
  ): { startMin: number; endMin: number; startsAt: Date; endsAt: Date } {
    let startsAt: Date;
    try {
      startsAt = resolveZonedInstant(civil, startMin, timeZone);
    } catch (err) {
      if (
        err instanceof NonexistentLocalTimeError ||
        err instanceof AmbiguousLocalTimeError
      ) {
        throw new AppError(
          "La hora de inicio solicitada no es representable de forma única en la zona del profesional (transición DST).",
          409,
        );
      }
      throw err;
    }

    const endsAt = new Date(startsAt.getTime() + durationMin * MINUTES_PER_HOUR * 1000);
    const endMin = localMinutesOfDay(endsAt, timeZone);
    return { startMin, endMin, startsAt, endsAt };
  }

  /// D0-5 (Misión 5): persiste la cita tratando la constraint de exclusión de PostgreSQL como
  /// autoridad final. La validación de dominio (`validateOverlap`) da la respuesta clara en el caso
  /// normal; si dos escrituras concurrentes se intercalan entre la validación y el `INSERT`, el
  /// motor rechaza la segunda con SQLSTATE `23P01` y aquí se traduce a un conflicto controlado
  /// (409). Cualquier otro error se propaga sin enmascarar.
  private static async persistAppointment<T>(
    create: () => Promise<T>,
  ): Promise<T> {
    try {
      return await create();
    } catch (err) {
      if (isAppointmentOverlapViolation(err)) {
        throw new AppError("Horario ocupado", 409);
      }
      throw err;
    }
  }

  // Mapper común a DTO
  private static mapToDTO(
    appointment: any,
    isGuest = false,
    /// Misión 5: snapshot de la oferta resuelta por `CatalogReader`. Los flujos de reserva lo
    /// proporcionan para no depender de la relación Prisma `appointment.service`; los flujos de
    /// lectura histórica lo omiten y derivan el bloque del `service` incluido.
    serviceSnapshot?: BookableService,
  ): AppointmentResponseDTO {
    const specialty =
      appointment.professional.specialties?.[0]?.specialty || null;

    /// D7: el precio se expone como string decimal de exactamente dos posiciones. Desde el
    /// contrato es ya el valor exacto; desde el `Decimal(10,2)` se formatea sin aritmética de
    /// punto flotante.
    const hasVerifiedSnapshot = appointment.snapshotStatus === "VERIFIED";
    const service = hasVerifiedSnapshot
      ? {
          id: appointment.serviceId,
          name: appointment.serviceNameSnapshot,
          description: appointment.serviceDescriptionSnapshot,
          durationMin: appointment.serviceDurationMinSnapshot,
          price: appointment.servicePriceSnapshot.toFixed(2),
          currency: appointment.serviceCurrencySnapshot,
          valueSource: "HISTORICAL_SNAPSHOT" as const,
        }
      : serviceSnapshot
      ? {
          id: serviceSnapshot.id,
          name: serviceSnapshot.name,
          description: serviceSnapshot.description,
          durationMin: serviceSnapshot.durationMin,
          price: serviceSnapshot.price,
          currency: serviceSnapshot.currency,
          valueSource: "HISTORICAL_SNAPSHOT" as const,
        }
      : {
          id: appointment.service.id,
          name: appointment.service.name,
          description: appointment.service.description,
          durationMin: appointment.service.durationMin,
          price: appointment.service.price.toFixed(2),
          currency: "MXN",
          valueSource: "CURRENT_REFERENCE" as const,
        };

    return {
      id: appointment.id,
      date: appointment.date.toISOString(),
      startMin: appointment.startMin,
      endMin: appointment.endMin,
      notes: appointment.notes,
      status: appointment.status,
      snapshotStatus: appointment.snapshotStatus ?? "LEGACY_UNVERIFIED",
      service,
      professional: {
        id: appointment.professional.id,
        name: hasVerifiedSnapshot
          ? appointment.professionalNameSnapshot
          : appointment.professional.name,
        lastName: hasVerifiedSnapshot
          ? appointment.professionalLastNameSnapshot
          : appointment.professional.lastName,
        phone: appointment.professional.phone,
        avatar: appointment.professional.avatar,
        specialty: specialty
          ? { id: specialty.id, name: specialty.name }
          : null,
        user: {
          id: appointment.professional.user.id,
          email: appointment.professional.user.email,
        },
      },
      client:
        !isGuest && appointment.clientProfile
          ? {
              id: appointment.clientProfile.id,
              name: appointment.clientProfile.name,
              lastName: appointment.clientProfile.lastName,
              avatar: appointment.clientProfile.avatar,
              user: {
                id: appointment.clientProfile.user.id,
                email: appointment.clientProfile.user.email,
              },
            }
          : appointment.guest
            ? {
                id: appointment.guest.id,
                name: appointment.guest.name,
                lastName: null,
                user: { id: 0, email: appointment.guest.email || "" },
              }
            : null,
    };
  }
}
