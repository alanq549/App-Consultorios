"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaOutboxRedriveAuthorization = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const AppError_1 = require("../../../../src/shared/errors/AppError");
class PrismaOutboxRedriveAuthorization {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async authorize(actorUserId) {
        const actor = await this.client.user.findUnique({ where: { id: actorUserId }, select: { id: true, role: true } });
        if (!actor || actor.role !== "ADMIN")
            throw new AppError_1.AppError("No autorizado para operar el outbox.", 403);
        return { actorRef: `admin:${actor.id}` };
    }
}
exports.PrismaOutboxRedriveAuthorization = PrismaOutboxRedriveAuthorization;
