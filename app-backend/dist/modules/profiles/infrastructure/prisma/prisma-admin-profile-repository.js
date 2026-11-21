"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAdminProfileRepository = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-admin-profile-repository.ts
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaAdminProfileRepository {
    async findByUserId(userId) {
        const profile = await prisma_1.default.adminProfile.findUnique({
            where: { userId },
        });
        if (!profile)
            return null;
        return {
            id: profile.id,
            userId: profile.userId,
            name: profile.name,
            lastName: profile.lastName,
            avatar: profile.avatar,
            createdAt: profile.createdAt,
            updatedAt: profile.updatedAt,
        };
    }
    async updateAvatar(userId, avatar) {
        await prisma_1.default.adminProfile.update({
            where: { userId },
            data: { avatar },
        });
    }
}
exports.PrismaAdminProfileRepository = PrismaAdminProfileRepository;
