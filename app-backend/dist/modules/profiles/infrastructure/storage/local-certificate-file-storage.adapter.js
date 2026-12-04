"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalCertificateFileStorageAdapter = void 0;
const node_fs_1 = __importDefault(require("node:fs"));
const node_path_1 = __importDefault(require("node:path"));
const upload_1 = require("../../../../src/core/storage/upload");
class LocalCertificateFileStorageAdapter {
    resolvePath(fileReference) {
        const fileName = node_path_1.default.basename(fileReference);
        const root = node_path_1.default.resolve((0, upload_1.resolveFileStorageRoot)(), "certificates");
        const filePath = node_path_1.default.resolve(root, fileName);
        if (!fileName || fileName === "." || !filePath.startsWith(`${root}${node_path_1.default.sep}`)) {
            throw new Error("INVALID_CERTIFICATE_FILE_REFERENCE");
        }
        return { filePath, fileName };
    }
    async resolveDownload(fileReference) {
        const file = this.resolvePath(fileReference);
        return node_fs_1.default.existsSync(file.filePath) ? file : null;
    }
    async deleteFile(fileReference) {
        const { filePath } = this.resolvePath(fileReference);
        try {
            await node_fs_1.default.promises.unlink(filePath);
        }
        catch (error) {
            if (error?.code === "ENOENT")
                return;
            throw error;
        }
    }
}
exports.LocalCertificateFileStorageAdapter = LocalCertificateFileStorageAdapter;
