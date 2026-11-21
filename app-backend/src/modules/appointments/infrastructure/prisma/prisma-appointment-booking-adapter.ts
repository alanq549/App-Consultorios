// Adaptador Prisma para persistir reservas autenticadas y guest.
import prisma from "@/shared/database/prisma";
import {
  extractPrismaClientFromContext,
  TransactionContext,
} from "@/shared/database/prisma-transaction-context";
import { AppError } from "@/shared/errors/AppError";
import { AppointmentParticipant } from "../../domain/appointment-participant";
import { createAppointmentSnapshot } from "../../domain/appointment-snapshot";
import { calculateGuestEligibility } from "../../domain/guest-retention";
import {
  AppointmentResponseDTO,
  CreateAppointmentDTO,
  CreateGuestAppointmentDTO,
} from "../../appointments.dto";
import { isAppointmentOverlapViolation } from "../../appointment-overlap-error";
import { mapAppointmentToDTO } from "../../appointments-read.mapper";
/* import { appointmentQueue } from "./appointment.worker"; */
import type { BookableService, CatalogReader } from "@/modules/catalog";
import type { BookableSlotValidator } from "@/modules/scheduling";
import { BookableSlotRejectedError } from "@/modules/scheduling";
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

/// Cliente Prisma global o transaccional, según el contexto de ejecución.
type Db = ReturnType<typeof extractPrismaClientFromContext>;

/// Dependencias inyectadas desde el Composition Root (src/app.wiring.ts).
/// Appointments no importa el repositorio Prisma del catálogo: consume el contrato `CatalogReader`.
export interface AppointmentBookingAdapterDependencies {
  catalogReader: CatalogReader;
  bookableSlotValidator: BookableSlotValidator;
}

export class PrismaAppointmentBookingAdapter {
  constructor(private readonly dependencies: AppointmentBookingAdapterDependencies) {}

  private getCatalogReader(): CatalogReader {
    const reader = this.dependencies.catalogReader;
    if (!reader) {
      throw new Error(
        "[AppointmentBooking] CatalogReader no ha sido inyectado. " +
          "Asegúrese de conectar las dependencias desde el composition root (src/app.wiring.ts).",
      );
    }
    return reader;
  }

  private getBookableSlotValidator(): BookableSlotValidator {
    const validator = this.dependencies.bookableSlotValidator;
    if (!validator) {
      throw new Error("[AppointmentBooking] BookableSlotValidator no ha sido inyectado desde Scheduling.");
    }
    return validator;
  }

  // Booking persistence contract called by CreateAppointmentUseCase inside its UoW.
  async createInTransaction(
    clientProfileId: number,
    data: CreateAppointmentDTO,
    tenantId: number,
    tx: TransactionContext,
  ): Promise<AppointmentResponseDTO | null> {
    const catalogReader = this.getCatalogReader();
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
      await this.getBookableSlotValidator().validate({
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

  /** Persistence delegate for CreateGuestAppointmentUseCase; transaction and locks are mandatory. */
  async createGuestInTransaction(
    professionalProfileId: number,
    data: CreateGuestAppointmentDTO,
    tenantId: number,
    tx: TransactionContext,
  ): Promise<{
    appointment: AppointmentResponseDTO;
    guestId: number;
    endsAt: Date;
  } | null> {
    const catalogReader = this.getCatalogReader();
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
      await this.getBookableSlotValidator().validate({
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

  // -----------------------------
  // 🔒 Helpers privados
  // -----------------------------

  /// Lee la zona horaria del profesional dentro de la transacción de reserva. Sin zona configurada,
  /// la reserva falla explícitamente (D0-1): nunca se asume UTC ni la zona del host.
  private async resolveProfileTimeZone(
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

  private async loadProfessionalSnapshot(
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
  private parseCivilDateOrThrow(date: string): CivilDate {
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
  private resolveReservationInstants(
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
  private async persistAppointment<T>(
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
  private mapToDTO(
    appointment: any,
    isGuest = false,
    /// Misión 5: snapshot de la oferta resuelta por `CatalogReader`. Los flujos de reserva lo
    /// proporcionan para no depender de la relación Prisma `appointment.service`; los flujos de
    /// lectura histórica lo omiten y derivan el bloque del `service` incluido.
    serviceSnapshot?: BookableService,
  ): AppointmentResponseDTO {
    return mapAppointmentToDTO(appointment, isGuest, serviceSnapshot);
  }
}

