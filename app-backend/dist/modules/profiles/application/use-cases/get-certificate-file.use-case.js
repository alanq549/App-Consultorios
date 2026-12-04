"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.GetCertificateFileUseCase = void 0;
const profile_errors_1 = require("../../domain/profile-errors");
class GetCertificateFileUseCase {
    constructor(certificateFiles, storage) {
        this.certificateFiles = certificateFiles;
        this.storage = storage;
    }
    async execute(userId, certificateId) {
        const certificate = await this.certificateFiles.findFileRecord(certificateId);
        if (!certificate)
            throw new profile_errors_1.CertificateNotFoundError("Certificado no encontrado");
        if (certificate.ownerUserId !== userId) {
            throw new profile_errors_1.UnauthorizedProfileAccessError("No autorizado para ver este certificado");
        }
        const file = await this.storage.resolveDownload(certificate.fileReference);
        if (!file)
            throw new profile_errors_1.CertificateNotFoundError("El archivo del certificado no existe");
        return file;
    }
}
exports.GetCertificateFileUseCase = GetCertificateFileUseCase;
