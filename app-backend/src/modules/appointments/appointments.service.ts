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
import { NotificationService } from "../notifications/notifications.service";
import type { BookableService, CatalogReader } from "@/modules/catalog";
import type { AvailabilityQuery, AvailabilitySlot } from "@/modules/scheduling";
import { isBlockAlignedStart } from "@/modules/scheduling";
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
  toIsoWeekday,
  tryResolveZonedInstant,
} from "@/shared/time/zoned-datetime";

const MS_PER_DAY = 86_400_000;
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
}

export class AppointmentService {
  private static dependencies?: AppointmentServiceDependencies;

  /// Inyecta el contrato de lectura reservable de Catalog sin acoplar Appointments a su
  /// infraestructura de persistencia.
  static injectDependencies(deps: AppointmentServiceDependencies): void {
    AppointmentService.dependencies = deps;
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

  // Crear cita con clientProfile
  static async create(
    clientProfileId: number,
    data: CreateAppointmentDTO,
    tenantId: number,
  ): Promise<AppointmentResponseDTO | null> {
    const catalogReader = AppointmentService.getCatalogReader();

    /// D5: la reserva se ejecuta dentro de una transacción y toma el lock de fila de la oferta
    /// ANTES de leerla y de insertar la cita. Así queda serializada con la comprobación y mutación
    /// de términos en Catalog: una reserva concurrente no puede usar una duración leída antes de
    /// un cambio de términos, ni asociarse a una oferta que se está desactivando.
    ///
    /// La lectura reservable se delega a `CatalogReader`: devuelve `null` —y la reserva responde
    /// 404 uniforme— cuando el profesional no está afiliado ACTIVE al tenant, la oferta es de otro
    /// profesional, está inactiva o su especialidad fue desactivada (D3/D6).
    const result = await transactionRunner.run(async (tx) => {
      const db = extractPrismaClientFromContext(tx) as Db;

      /// D0-9: el lock del perfil se adquiere PRIMERO y luego el de la oferta. Así la reserva queda
      /// serializada con las mutaciones de agenda (cambio de zona, CRUD de horarios) y no puede usar
      /// una zona leída antes de un cambio ni colarse entre la validación y la escritura.
      await lockProfessionalProfileForUpdate(data.professionalProfileId, tx);
      await lockServiceRowForUpdate(data.serviceId, tx);

      const service = await catalogReader.getBookableService(
        data.serviceId,
        data.professionalProfileId,
        tenantId,
        tx,
      );

      if (!service) {
        return null;
      }

      const timeZone = await this.resolveProfileTimeZone(db, data.professionalProfileId);
      const professionalSnapshot = await this.loadProfessionalSnapshot(
        db,
        data.professionalProfileId,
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

      await this.validateSchedule(
        data.professionalProfileId,
        civil,
        timeZone,
        startMin,
        startsAt,
        endsAt,
        db,
      );

      await this.validateOverlap(
        data.professionalProfileId,
        appointmentDate,
        startsAt,
        endsAt,
        db,
      );

      /// Misión 5: la oferta ya se resolvió vía `CatalogReader`, por lo que este flujo NO carga la
      /// relación Prisma `appointment.service`; la respuesta se arma con el snapshot del contrato
      /// (D7), evitando acoplar Appointments a la tabla de catálogo.
      ///
      /// D0-5: la constraint EXCLUDE de la base es la autoridad final; si una escritura concurrente
      /// se cuela entre `validateOverlap` y el INSERT, se traduce a 409 (no a un 500).
      // Invariante de dominio D0-1: regla del participante XOR
      const participant = AppointmentParticipant.fromClient(clientProfileId);

      const created = await this.persistAppointment(() =>
        db.appointment.create({
          data: {
            clientProfileId: participant.clientProfileId,
            guestId: null,
            professionalProfileId: data.professionalProfileId,
            serviceId: data.serviceId,
            date: appointmentDate,
            startMin,
            endMin,
            /// Snapshot de zona y instantes autoritativos (D0-1): los cambios posteriores de zona
            /// del profesional no reinterpretan esta cita.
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
            clientProfile: { include: { user: true } },
          },
        }),
      );

      return { appointment: created, service };
    });

    // El profesional no ofrece una oferta reservable en el tenant seleccionado: respuesta
    // uniforme de no encontrado (no se revela la existencia del perfil ni de la oferta).
    if (!result) {
      return null;
    }

    const { appointment, service } = result;

    /// Best-effort observable: la notificación se ejecuta FUERA de la transacción de persistencia
    /// (tras el commit) y su fallo NUNCA debe propagarse. La cita ya quedó creada; si devolviéramos
    /// error al cliente, un reintento podría generar una reserva duplicada.
    try {
      if (!appointment.clientProfile) {
        throw new Error("clientProfile faltante para notificar la cita");
      }

      await NotificationService.notifyAppointmentCreated(
        appointment.clientProfile.userId,
        appointment.professional.userId,
        appointment.id,
      );
    } catch (err) {
      console.error(
        `[Appointments] Falló la notificación de creación de la cita ${appointment.id}:`,
        err,
      );
    }

    return this.mapToDTO(appointment, false, service);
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
      return transactionRunner.run((innerTx) =>
        this.createGuestBooking(professionalProfileId, data, tenantId, innerTx),
      );
    }

    const catalogReader = AppointmentService.getCatalogReader();
    const db = extractPrismaClientFromContext(tx) as Db;

    /// D0-9: mismo orden que el flujo regular — lock de perfil primero, luego el de la oferta.
    await lockProfessionalProfileForUpdate(professionalProfileId, tx);
    await lockServiceRowForUpdate(data.serviceId, tx);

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

    await this.validateSchedule(
      professionalProfileId,
      civil,
      timeZone,
      startMin,
      startsAt,
      endsAt,
      db,
    );

    await this.validateOverlap(
      professionalProfileId,
      appointmentDate,
      startsAt,
      endsAt,
      db,
    );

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
          where: { id: appointmentId, status: previousStatus },
          data: { status },
        });
        if (result.count !== 1) throw new AppError("La cita fue modificada por otro proceso", 409);

        const updated = await db.appointment.findUnique({
          where: { id: appointmentId },
          include: { service: true, professional: { include: { user: true, specialties: { where: { status: "APPROVED" }, include: { specialty: true } } } }, clientProfile: { include: { user: true } }, guest: true },
        });
        if (!updated) throw new AppError("Cita no encontrada", 404);
        return { previousStatus, updated };
      }));
    } catch (error) {
      this.rethrowLifecyclePolicyError(error);
    }

    /// Best-effort observable: las notificaciones de cambio de estado ocurren DESPUÉS de persistir
    /// el `update` y su fallo NUNCA debe propagarse. El cambio de estado ya quedó confirmado; si
    /// devolviéramos error al cliente, un reintento operaría sobre un estado ya aplicado.
    if (updated.clientProfile) {
      try {
        if (status === "CONFIRMED") {
          await NotificationService.notifyAppointmentConfirmed(
            updated.clientProfile.userId,
            updated.professional.userId,
            updated.id,
          );
        } else if (status === "CANCELLED") {
          await NotificationService.notifyAppointmentCancelled(
            updated.clientProfile.userId,
            updated.professional.userId,
            updated.id,
            "PROFESSIONAL",
          );
        }
      } catch (err) {
        console.error(
          `[Appointments] Falló la notificación de cambio de estado (${status}) de la cita ${updated.id}:`,
          err,
        );
      }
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
          select: { id: true },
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
          where: { id: appointmentId, clientProfileId: clientProfile.id, status: appointment.status },
          data: { status: "CANCELLED" },
        });
        if (result.count !== 1) throw new AppError("La cita fue modificada por otro proceso", 409);

        return db.appointment.findUnique({
          where: { id: appointmentId },
          include: { service: true, professional: { include: { user: true, specialties: { where: { status: "APPROVED" }, include: { specialty: true } } } }, clientProfile: { include: { user: true } }, guest: true },
        });
      });
    } catch (error) {
      this.rethrowLifecyclePolicyError(error);
    }
    if (!updated) throw new AppError("Cita no encontrada", 404);
    if (updated.clientProfile) {
      try {
        await NotificationService.notifyAppointmentCancelled(
          updated.clientProfile.userId,
          updated.professional.userId,
          updated.id,
          "CLIENT",
        );
      } catch (error) {
        console.error(`[Appointments] Falló la notificación de cancelación de la cita ${updated.id}:`, error);
      }
    }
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

  /// D0-8: la duración es tiempo transcurrido, por lo que la reserva se valida contra los
  /// **límites reales** del bloque (instantes), no contra minutos locales nominales. Un bloque cuyo
  /// límite no es representable de forma única (DST) se considera cerrado ese día.
  ///
  /// D0-4/D0-7: además del encaje en los límites, el inicio solicitado debe ser un inicio de slot de
  /// la agenda —alineado al **inicio del bloque** en pasos de 15 min—, exactamente la convención que
  /// usa la disponibilidad. Se aplica en la validación de dominio (no solo en el DTO) para que
  /// ninguna ruta de reserva, incluida la de invitado, entre en una hora que la disponibilidad no
  /// ofrece.
  private static async validateSchedule(
    professionalProfileId: number,
    civil: CivilDate,
    timeZone: string,
    startMin: number,
    startsAt: Date,
    endsAt: Date,
    db: Db = prisma,
  ) {
    // D0-2: día de la semana ISO 1=lunes … 7=domingo derivado de la fecha civil.
    const dayOfWeek = toIsoWeekday(civil);
    const schedules = await db.schedule.findMany({
      where: {
        profileId: professionalProfileId,
        dayOfWeek,
        isActive: true,
      },
    });

    const startsAtMs = startsAt.getTime();
    const endsAtMs = endsAt.getTime();

    const fits = schedules.some((schedule) => {
      const blockStart = tryResolveZonedInstant(civil, schedule.startMin, timeZone);
      const blockEnd = tryResolveZonedInstant(civil, schedule.endMin, timeZone);
      if (!blockStart || !blockEnd) return false;
      return (
        isBlockAlignedStart(schedule.startMin, startMin) &&
        startsAtMs >= blockStart.getTime() &&
        endsAtMs <= blockEnd.getTime()
      );
    });

    if (!fits) throw new AppError("Fuera de horario", 409);
  }

  /// P1: el solapamiento se decide con los **instantes reales** (`startsAt`/`endsAt`), nunca con
  /// minutos locales: una reserva cuya duración cruza una transición DST no puede colarse junto a
  /// otra cuyos instantes se solapan. Se consulta una ventana de ±1 día para capturar citas cuya
  /// fecha civil difiere pero cuyo intervalo real sí solapa (p. ej. cruce de medianoche).
  ///
  /// D0-3: la consulta filtra solo por `professionalProfileId` (agenda **global** del perfil), no
  /// por tenant/afiliación. Dos citas del mismo profesional en clínicas distintas no pueden
  /// solaparse: el profesional compite por su tiempo globalmente, sin importar el tenant de origen.
  private static async validateOverlap(
    professionalProfileId: number,
    appointmentDate: Date,
    startsAt: Date,
    endsAt: Date,
    db: Db = prisma,
  ) {
    const candidates = await db.appointment.findMany({
      where: {
        professionalProfileId,
        date: {
          gte: new Date(appointmentDate.getTime() - MS_PER_DAY),
          lte: new Date(appointmentDate.getTime() + MS_PER_DAY),
        },
        status: { not: "CANCELLED" },
      },
      select: { date: true, startMin: true, endMin: true, startsAt: true, endsAt: true },
    });

    const startsAtMs = startsAt.getTime();
    const endsAtMs = endsAt.getTime();

    for (const candidate of candidates) {
      const instants = tryAppointmentInstants(candidate);

      /// P2: una fila irresoluble no puede datarse y NO se asume libre (fail-closed): se rechaza la
      /// reserva en lugar de arriesgar un solapamiento real. Requiere resolución manual.
      if (!instants) {
        console.warn(
          `[Appointments] No se pudo datar una cita del profesional ${professionalProfileId}; ` +
            `se rechaza la reserva para no arriesgar un solapamiento.`,
        );
        throw new AppError("Horario ocupado", 409);
      }

      if (
        instants.startsAt.getTime() < endsAtMs &&
        instants.endsAt.getTime() > startsAtMs
      ) {
        throw new AppError("Horario ocupado", 409);
      }
    }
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
