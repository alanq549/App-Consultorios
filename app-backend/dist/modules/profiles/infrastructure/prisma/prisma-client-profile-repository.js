"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaClientProfileRepository = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-client-profile-repository.ts
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const clientprofile_mapper_1 = require("../../../../src/modules/users/clientprofile/clientprofile.mapper");
class PrismaClientProfileRepository {
    async findByUserId(userId) {
        const profile = await prisma_1.default.clientProfile.findUnique({
            where: { userId },
            include: {
                _count: { select: { appointments: true } },
            },
        });
        if (!profile)
            return null;
        return clientprofile_mapper_1.ClientProfileMapper.toResponse(profile);
    }
    async updateByUserId(userId, data) {
        const profile = await prisma_1.default.clientProfile.update({
            where: { userId },
            data,
            include: {
                _count: { select: { appointments: true } },
            },
        });
        return clientprofile_mapper_1.ClientProfileMapper.toResponse(profile);
    }
    async updateAvatar(userId, avatar) {
        await prisma_1.default.clientProfile.update({
            where: { userId },
            data: { avatar },
        });
    }
}
exports.PrismaClientProfileRepository = PrismaClientProfileRepository;
