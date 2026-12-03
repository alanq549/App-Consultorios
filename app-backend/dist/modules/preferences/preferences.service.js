"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PreferencesService = void 0;
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
const AppError_1 = require("../../src/shared/errors/AppError");
const allowedPreferenceKeys = new Set();
function validate(input) {
    if (input.preferences && Object.keys(input.preferences).some(key => !allowedPreferenceKeys.has(key)))
        throw new AppError_1.AppError("La opción de preferencias no está permitida.", 400);
}
class PreferencesService {
    static async provision(userId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
        await db.personalPreferences.upsert({ where: { userId }, create: { userId }, update: {} });
    }
    static async get(userId) {
        const result = await prisma_1.default.personalPreferences.findUnique({ where: { userId }, select: { id: true, userId: true, language: true, theme: true, layout: true, preferences: true, schemaVersion: true, createdAt: true, updatedAt: true } });
        if (!result)
            throw new AppError_1.AppError("Preferencias no encontradas.", 404);
        return result;
    }
    static async update(userId, data, txContext) {
        validate(data);
        const db = txContext ? (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext) : prisma_1.default;
        const existing = await db.personalPreferences.findUnique({ where: { userId }, select: { userId: true } });
        if (!existing)
            throw new AppError_1.AppError("Preferencias no encontradas.", 404);
        return db.personalPreferences.update({ where: { userId }, data: { ...data, schemaVersion: 1 } });
    }
}
exports.PreferencesService = PreferencesService;
