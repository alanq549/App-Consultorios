"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.ReadAppointmentPaymentAuditUseCase = void 0;
const appointment_lifecycle_policy_1 = require("../../../domain/appointment-lifecycle-policy");
const AppError_1 = require("../../../../../src/shared/errors/AppError");
class ReadAppointmentPaymentAuditUseCase {
    constructor(runner, repository, capabilityUserIds = []) {
        this.runner = runner;
        this.repository = repository;
        this.capabilityUserIds = capabilityUserIds;
    }
    execute(userId, appointmentId, pagination) {
        return this.runner.run(async (tx) => {
            const professionalOwnerUserId = await this.repository.findProfessionalOwner(appointmentId, tx);
            if (professionalOwnerUserId === null)
                throw new AppError_1.AppError("Cita no encontrada", 404);
            if (!(0, appointment_lifecycle_policy_1.canReadAppointmentPaymentAudit)({ actorUserId: userId, professionalOwnerUserId, capabilityUserIds: this.capabilityUserIds })) {
                throw new AppError_1.AppError("No autorizado", 403);
            }
            const records = await this.repository.listTransitions(appointmentId, pagination.cursor, pagination.limit + 1, tx);
            await this.repository.appendReadAudit(appointmentId, userId, tx);
            const hasMore = records.length > pagination.limit;
            const page = hasMore ? records.slice(0, pagination.limit) : records;
            return {
                events: page.map((record) => ({ ...record, action: "TRANSITION", occurredAt: record.occurredAt.toISOString() })),
                nextCursor: hasMore ? page[page.length - 1].id : null,
            };
        });
    }
}
exports.ReadAppointmentPaymentAuditUseCase = ReadAppointmentPaymentAuditUseCase;
