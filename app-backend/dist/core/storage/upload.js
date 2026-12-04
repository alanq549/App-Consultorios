"use strict";
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || (function () {
    var ownKeys = function(o) {
        ownKeys = Object.getOwnPropertyNames || function (o) {
            var ar = [];
            for (var k in o) if (Object.prototype.hasOwnProperty.call(o, k)) ar[ar.length] = k;
            return ar;
        };
        return ownKeys(o);
    };
    return function (mod) {
        if (mod && mod.__esModule) return mod;
        var result = {};
        if (mod != null) for (var k = ownKeys(mod), i = 0; i < k.length; i++) if (k[i] !== "default") __createBinding(result, mod, k[i]);
        __setModuleDefault(result, mod);
        return result;
    };
})();
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.MimeTypeMismatchError = exports.InvalidFileContentError = exports.MIME_EXTENSIONS = void 0;
exports.resolveFileStorageRoot = resolveFileStorageRoot;
exports.validateFileMagicBytes = validateFileMagicBytes;
exports.normalizeMimeType = normalizeMimeType;
exports.validateUploadedFileContent = validateUploadedFileContent;
exports.createUploader = createUploader;
/// ARCHIVO: src/core/storage/upload.ts
const node_fs_1 = __importDefault(require("node:fs"));
const multer_1 = __importStar(require("multer"));
const node_path_1 = __importDefault(require("node:path"));
exports.MIME_EXTENSIONS = {
    "image/png": [".png"],
    "image/jpeg": [".jpg", ".jpeg"],
    "image/jpg": [".jpg", ".jpeg"],
    "image/webp": [".webp"],
    "application/pdf": [".pdf"],
};
function resolveFileStorageRoot(env = process.env, cwd = process.cwd()) {
    return node_path_1.default.resolve(env.FILE_STORAGE_ROOT?.trim() || node_path_1.default.join(cwd, "public"));
}
/**
 * Valida la firma binaria (magic bytes) del archivo para certificar el formato real del contenido.
 */
function validateFileMagicBytes(buffer, allowedMimeTypes) {
    if (!buffer || buffer.length < 4)
        return null;
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    if (allowedMimeTypes.includes("image/png") &&
        buffer.length >= 8 &&
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47 &&
        buffer[4] === 0x0d &&
        buffer[5] === 0x0a &&
        buffer[6] === 0x1a &&
        buffer[7] === 0x0a) {
        return "image/png";
    }
    // JPEG: FF D8 FF
    if ((allowedMimeTypes.includes("image/jpeg") || allowedMimeTypes.includes("image/jpg")) &&
        buffer[0] === 0xff &&
        buffer[1] === 0xd8 &&
        buffer[2] === 0xff) {
        return "image/jpeg";
    }
    // WEBP: RIFF .... WEBP
    if (allowedMimeTypes.includes("image/webp") &&
        buffer.length >= 12 &&
        buffer[0] === 0x52 &&
        buffer[1] === 0x49 &&
        buffer[2] === 0x46 &&
        buffer[3] === 0x46 &&
        buffer[8] === 0x57 &&
        buffer[9] === 0x45 &&
        buffer[10] === 0x42 &&
        buffer[11] === 0x50) {
        return "image/webp";
    }
    // PDF: %PDF (25 50 44 46)
    if (allowedMimeTypes.includes("application/pdf") &&
        buffer[0] === 0x25 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x44 &&
        buffer[3] === 0x46) {
        return "application/pdf";
    }
    return null;
}
class InvalidFileContentError extends Error {
    constructor(message = "El contenido del archivo no coincide con un formato de imagen válido") {
        super(message);
        this.name = "InvalidFileContentError";
    }
}
exports.InvalidFileContentError = InvalidFileContentError;
class MimeTypeMismatchError extends Error {
    constructor(message = "El formato real de la imagen no coincide con el tipo MIME declarado") {
        super(message);
        this.name = "MimeTypeMismatchError";
    }
}
exports.MimeTypeMismatchError = MimeTypeMismatchError;
function normalizeMimeType(mime) {
    if (!mime)
        return "";
    if (mime === "image/jpg")
        return "image/jpeg";
    return mime.toLowerCase();
}
/**
 * Inspecciona los primeros bytes del archivo en disco para validar que no sea contenido falsificado (ej. HTML ejecutable).
 */
async function validateUploadedFileContent(filePath, allowedMimeTypes) {
    const fileHandle = await node_fs_1.default.promises.open(filePath, "r");
    const buffer = Buffer.alloc(16);
    try {
        const { bytesRead } = await fileHandle.read(buffer, 0, 16, 0);
        const mime = validateFileMagicBytes(buffer.subarray(0, bytesRead), allowedMimeTypes);
        if (!mime) {
            throw new InvalidFileContentError();
        }
        return mime;
    }
    finally {
        await fileHandle.close();
    }
}
function createUploader(folder, allowedMimeTypes = [
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/jpg",
    "application/pdf",
], maxSizeBytes = 10 * 1024 * 1024) {
    const uploadPath = node_path_1.default.resolve(resolveFileStorageRoot(), folder);
    // Asegurar que la carpeta exista siempre
    if (!node_fs_1.default.existsSync(uploadPath)) {
        node_fs_1.default.mkdirSync(uploadPath, { recursive: true });
    }
    const storage = multer_1.default.diskStorage({
        destination: function (_req, _file, cb) {
            cb(null, uploadPath);
        },
        filename: function (_req, file, cb) {
            // Asignar extensión fija y segura según el formato validado (NUNCA confiar en originalname)
            const primaryExt = exports.MIME_EXTENSIONS[file.mimetype]?.[0] || ".bin";
            const unique = `${Date.now()}-${Math.random().toString(36).slice(2)}${primaryExt}`;
            cb(null, unique);
        },
    });
    const fileFilter = (_req, file, cb) => {
        // 1. Validar que el MIME declarado pertenezca a la lista permitida
        if (!allowedMimeTypes.includes(file.mimetype)) {
            return cb(new multer_1.MulterError("LIMIT_UNEXPECTED_FILE"));
        }
        // 2. Rechazar extensiones inconsistentes con el MIME declarado (ej. payload.html con image/png)
        const ext = node_path_1.default.extname(file.originalname).toLowerCase();
        const validExtensions = exports.MIME_EXTENSIONS[file.mimetype];
        if (!validExtensions || !validExtensions.includes(ext)) {
            return cb(new multer_1.MulterError("LIMIT_UNEXPECTED_FILE"));
        }
        cb(null, true);
    };
    return (0, multer_1.default)({
        storage,
        limits: { fileSize: maxSizeBytes },
        fileFilter,
    });
}
