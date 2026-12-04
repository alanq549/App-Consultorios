"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.LocalStorageAdapter = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/storage/local-storage.adapter.ts
const path_1 = __importDefault(require("path"));
const fs_1 = __importDefault(require("fs"));
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
const upload_1 = require("../../../../src/core/storage/upload");
class LocalStorageAdapter {
    async deleteFile(fileUrlOrRelativePath) {
        const fileName = path_1.default.basename(fileUrlOrRelativePath);
        const filePath = path_1.default.join((0, upload_1.resolveFileStorageRoot)(), "img", "avatars", fileName);
        try {
            if (fs_1.default.existsSync(filePath)) {
                await fs_1.default.promises.unlink(filePath);
            }
        }
        catch (err) {
            console.error("[Profiles] local avatar deletion failed", {
                code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(err, "UNKNOWN_AVATAR_CLEANUP_ERROR"),
            });
            throw err;
        }
    }
}
exports.LocalStorageAdapter = LocalStorageAdapter;
