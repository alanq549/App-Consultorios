"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.createOrReuseDemoAppointment = createOrReuseDemoAppointment;
const appointment_snapshot_1 = require("@/modules/appointments/domain/appointment-snapshot");
const appointment_seed_identity_1 = require("./appointment-seed-identity");
const prisma_transaction_context_1 = require("../shared/database/prisma-transaction-context");
const zoned_datetime_1 = require("../shared/time/zoned-datetime");
function appointmentInstants(date, startMin, durationMin, timeZone) {
    const civil = (0, zoned_datetime_1.parseCivilDate)(date.toISOString().slice(0, 10));
    const startsAt = (0, zoned_datetime_1.resolveZonedInstant)(civil, startMin, timeZone);
    const endsAt = new Date(startsAt.getTime() + durationMin * 60000);
    return { startsAt, endsAt, endMin: (0, zoned_datetime_1.localMinutesOfDay)(endsAt, timeZone) };
}
async function createOrReuseDemoAppointment(tx, catalogReader, input) {
    const existing = await tx.appointment.findFirst({
        where: (0, appointment_seed_identity_1.buildAppointmentSeedLookup)({
            clientProfileId: input.clientProfileId,
            professionalProfileId: input.professional.id,
            serviceId: input.service.id,
            startMin: input.startMin,
            civilDate: input.date,
        }),
    });
    if (existing) {
        if (existing.startsAt === null && existing.endsAt === null) {
            const temporal = appointmentInstants(existing.date, existing.startMin, input.service.durationMin, existing.timeZone ?? input.professional.timeZone);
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
        if (input.skipIfUnbookable)
            return null;
        throw new Error(`[SEED] El servicio ${input.service.id} no tiene afiliación/tenant verificable.`);
    }
    const bookableService = await catalogReader.getBookableService(input.service.id, input.professional.id, tenantId, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
    if (!bookableService) {
        if (input.skipIfUnbookable)
            return null;
        throw new Error(`[SEED] El servicio ${input.service.id} no está reservable en su tenant.`);
    }
    const snapshot = (0, appointment_snapshot_1.createAppointmentSnapshot)({
        service: bookableService,
        professional: input.professional,
        tenantId,
    });
    const temporal = appointmentInstants(input.date, input.startMin, bookableService.durationMin, input.professional.timeZone);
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
