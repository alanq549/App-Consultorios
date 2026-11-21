"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalStorageAdapter = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/storage/local-storage.adapter.ts
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
class LocalStorageAdapter {
    async deleteFile(fileUrlOrRelativePath) {
        const fileName = path_1.default.basename(fileUrlOrRelativePath);
        const filePath = path_1.default.join(process.cwd(), "public", "img", "avatars", fileName);
        try {
            if (fs_1.default.existsSync(filePath)) {
                await fs_1.default.promises.unlink(filePath);
            }
        }
        catch (err) {
            console.error("Error al eliminar archivo en LocalStorageAdapter:", err);
            throw err;
        }
    }
}
exports.LocalStorageAdapter = LocalStorageAdapter;
