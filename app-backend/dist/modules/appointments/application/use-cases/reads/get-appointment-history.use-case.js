"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetAppointmentHistoryUseCase = void 0;
class GetAppointmentHistoryUseCase {
    constructor(repository) {
        this.repository = repository;
    }
    execute(userId) {
        return this.repository.list(userId, "HISTORY");
    }
    executePage(input) {
        return this.repository.page({ ...input, direction: "HISTORY" });
    }
}
exports.GetAppointmentHistoryUseCase = GetAppointmentHistoryUseCase;
