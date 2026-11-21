"use strict";
/// ARCHIVO: src/modules/profiles/application/use-cases/get-certificate-file.use-case.ts
/// Caso de uso: Acceso privado y autenticado a certificados profesionales (Misión 6 - Fase 4 - D6).
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetCertificateFileUseCase = void 0;
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const profile_errors_1 = require("../../domain/profile-errors");
class GetCertificateFileUseCase {
    async execute(userId, certificateId) {
        const certificate = await prisma_1.default.certificate.findUnique({
            where: { id: certificateId },
            include: {
                profile: {
                    select: { userId: true },
                },
            },
        });
        if (!certificate) {
            throw new profile_errors_1.CertificateNotFoundError("Certificado no encontrado");
        }
        if (certificate.profile.userId !== userId) {
            throw new profile_errors_1.UnauthorizedProfileAccessError("No autorizado para ver este certificado");
        }
        const fileName = path_1.default.basename(certificate.fileUrl);
        const filePath = path_1.default.join(process.cwd(), "public", "certificates", fileName);
        if (!fs_1.default.existsSync(filePath)) {
            throw new profile_errors_1.CertificateNotFoundError("El archivo del certificado no existe");
        }
        return { filePath, fileName };
    }
}
exports.GetCertificateFileUseCase = GetCertificateFileUseCase;
