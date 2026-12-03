"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaPaymentUnitOfWork = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaPaymentUnitOfWork {
    constructor(client = prisma_1.default) {
        this.runner = new prisma_transaction_context_1.PrismaTransactionRunner(client);
    }
    async runInTransaction(operation) {
        return this.runner.run(operation);
    }
}
exports.PrismaPaymentUnitOfWork = PrismaPaymentUnitOfWork;
