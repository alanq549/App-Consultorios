import { AppointmentStatus, PaymentStatus, Prisma } from "@prisma/client";
import type { CatalogReader } from "@/modules/catalog";
import { createAppointmentSnapshot } from "@/modules/appointments/domain/appointment-snapshot";
import { buildAppointmentSeedLookup } from "./appointment-seed-identity";
import { createPrismaTransactionContext } from "../shared/database/prisma-transaction-context";
import {
  localMinutesOfDay,
  parseCivilDate,
  resolveZonedInstant,
} from "../shared/time/zoned-datetime";

export interface DemoAppointmentSeedInput {
  /** Seed callers may omit demo rows for legacy or inactive offers; fixtures remain strict by default. */
  skipIfUnbookable?: boolean;
  clientProfileId: number;
  professional: {
    id: number;
    name: string;
    lastName: string | null;
    timeZone: string;
  };
  service: { id: number; durationMin: number; affiliationTenantId: number | null };
  date: Date;
  startMin: number;
  status: AppointmentStatus;
  payment: PaymentStatus;
  notes?: string;
}

function appointmentInstants(date: Date, startMin: number, durationMin: number, timeZone: string) {
  const civil = parseCivilDate(date.toISOString().slice(0, 10));
  const startsAt = resolveZonedInstant(civil, startMin, timeZone);
  const endsAt = new Date(startsAt.getTime() + durationMin * 60_000);
  return { startsAt, endsAt, endMin: localMinutesOfDay(endsAt, timeZone) };
}

/** Creates only a missing fixture. A matched row keeps its source and commercial snapshot intact. */
export function createOrReuseDemoAppointment(
  tx: Prisma.TransactionClient,
  catalogReader: CatalogReader,
  input: DemoAppointmentSeedInput & { skipIfUnbookable: true },
): Promise<Prisma.AppointmentGetPayload<{}> | null>;
export function createOrReuseDemoAppointment(
  tx: Prisma.TransactionClient,
  catalogReader: CatalogReader,
  input: DemoAppointmentSeedInput,
): Promise<Prisma.AppointmentGetPayload<{}>>;
export async function createOrReuseDemoAppointment(
  tx: Prisma.TransactionClient,
  catalogReader: CatalogReader,
  input: DemoAppointmentSeedInput,
): Promise<Prisma.AppointmentGetPayload<{}> | null> {
  const existing = await tx.appointment.findFirst({
    where: buildAppointmentSeedLookup({
      clientProfileId: input.clientProfileId,
      professionalProfileId: input.professional.id,
      serviceId: input.service.id,
      startMin: input.startMin,
      civilDate: input.date,
    }),
  });

  if (existing) {
    if (existing.startsAt === null && existing.endsAt === null) {
      const temporal = appointmentInstants(
        existing.date,
        existing.startMin,
        input.service.durationMin,
        existing.timeZone ?? input.professional.timeZone,
      );
      return tx.appointment.update({
        where: { id: existing.id },
        data: {
          timeZone: existing.timeZone ?? input.professional.timeZone,
          startsAt: temporal.startsAt,
          endsAt: temporal.endsAt,
          endMin: temporal.endMin,
        },
      });
    }
    if (existing.startsAt === null || existing.endsAt === null || existing.timeZone === null) {
      throw new Error(`[SEED] La cita existente ${existing.id} tiene datos temporales incompletos.`);
    }
    return existing;
  }

  const tenantId = input.service.affiliationTenantId;
  if (!tenantId) {
    if (input.skipIfUnbookable) return null;
    throw new Error(`[SEED] El servicio ${input.service.id} no tiene afiliación/tenant verificable.`);
  }
  const bookableService = await catalogReader.getBookableService(
    input.service.id,
    input.professional.id,
    tenantId,
    createPrismaTransactionContext(tx),
  );
  if (!bookableService) {
    if (input.skipIfUnbookable) return null;
    throw new Error(`[SEED] El servicio ${input.service.id} no está reservable en su tenant.`);
  }

  const snapshot = createAppointmentSnapshot({
    service: bookableService,
    professional: input.professional,
    tenantId,
  });
  const temporal = appointmentInstants(
    input.date,
    input.startMin,
    bookableService.durationMin,
    input.professional.timeZone,
  );

  return tx.appointment.create({
    data: {
      clientProfileId: input.clientProfileId,
      professionalProfileId: input.professional.id,
      serviceId: input.service.id,
      date: input.date,
      startMin: input.startMin,
      endMin: temporal.endMin,
      timeZone: input.professional.timeZone,
      startsAt: temporal.startsAt,
      endsAt: temporal.endsAt,
      status: input.status,
      payment: input.payment,
      notes: input.notes ?? null,
      ...snapshot,
      snapshotStatus: "VERIFIED",
      creationSource: "DEMO_SEED",
    },
  });
}
