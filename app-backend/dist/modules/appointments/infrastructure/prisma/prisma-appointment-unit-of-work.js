"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAppointmentUnitOfWork = void 0;
const client_1 = require("@prisma/client");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const appointment_transaction_policy_1 = require("./appointment-transaction-policy");
/** PostgreSQL READ COMMITTED transaction adapter for reservation use cases. */
class PrismaAppointmentUnitOfWork {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async run(work) {
        return this.client.$transaction(async (tx) => work((0, prisma_transaction_context_1.createPrismaTransactionContext)(tx)), {
            isolationLevel: client_1.Prisma.TransactionIsolationLevel.ReadCommitted,
            timeout: appointment_transaction_policy_1.APPOINTMENT_TRANSACTION_TIMEOUT_MS,
        });
    }
}
exports.PrismaAppointmentUnitOfWork = PrismaAppointmentUnitOfWork;
