"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaClientProfileLookup = void 0;
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaClientProfileLookup {
    async findProfileIdByUserId(userId, tx) {
        const db = tx ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(tx) : prisma_1.default;
        const clientProfile = await db.clientProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        return clientProfile ? clientProfile.id : null;
    }
}
exports.PrismaClientProfileLookup = PrismaClientProfileLookup;
