"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaUserIdentityReader = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-user-identity-reader.ts
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaUserIdentityReader {
    async findById(userId) {
        const user = await prisma_1.default.user.findUnique({
            where: { id: userId },
            select: {
                id: true,
                email: true,
                isVerified: true,
                role: true,
            },
        });
        if (!user)
            return null;
        return {
            id: user.id,
            email: user.email,
            isVerified: user.isVerified,
            role: user.role,
        };
    }
}
exports.PrismaUserIdentityReader = PrismaUserIdentityReader;
