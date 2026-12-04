"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaCertificateFileReader = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
class PrismaCertificateFileReader {
    async findFileRecord(certificateId) {
        const certificate = await prisma_1.default.certificate.findUnique({
            where: { id: certificateId },
            select: { fileUrl: true, profile: { select: { userId: true } } },
        });
        if (!certificate)
            return null;
        return {
            ownerUserId: certificate.profile.userId,
            fileReference: certificate.fileUrl,
        };
    }
}
exports.PrismaCertificateFileReader = PrismaCertificateFileReader;
