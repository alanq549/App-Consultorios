"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetUpcomingAppointmentsUseCase = void 0;
class GetUpcomingAppointmentsUseCase {
    constructor(repository) {
        this.repository = repository;
    }
    execute(userId) {
        return this.repository.list(userId, "UPCOMING");
    }
    executePage(input) {
        return this.repository.page({ ...input, direction: "UPCOMING" });
    }
}
exports.GetUpcomingAppointmentsUseCase = GetUpcomingAppointmentsUseCase;
