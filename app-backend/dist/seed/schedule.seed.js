"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedSchedules = seedSchedules;
// src/seed/schedule.seed.ts
const prisma_1 = __importDefault(require("../shared/database/prisma"));
async function seedSchedules() {
    const schedules = [
        { profileId: 1, dayOfWeek: 1, startMin: 540, endMin: 1020, isActive: true }, // Lunes Juan (ISO 1)
        { profileId: 1, dayOfWeek: 7, startMin: 540, endMin: 1020, isActive: true }, // Domingo Juan (ISO 7)
        { profileId: 1, dayOfWeek: 2, startMin: 540, endMin: 1020, isActive: true }, // Martes Juan (ISO 2)
        { profileId: 2, dayOfWeek: 1, startMin: 480, endMin: 960, isActive: true }, // Lunes Ana
    ];
    for (const sched of schedules) {
        try {
            // Buscamos si ya existe un schedule con la misma clave única
            const existing = await prisma_1.default.schedule.findUnique({
                where: {
                    profileId_dayOfWeek_startMin: {
                        profileId: sched.profileId,
                        dayOfWeek: sched.dayOfWeek,
                        startMin: sched.startMin,
                    },
                },
            });
            if (existing) {
                console.log(`[SEED] Schedule ya existe para profileId=${sched.profileId}, dayOfWeek=${sched.dayOfWeek} ⚠️`);
                continue;
            }
            await prisma_1.default.schedule.create({
                data: sched,
            });
            console.log(`[SEED] Schedule creado para profileId=${sched.profileId}, dayOfWeek=${sched.dayOfWeek} ✅`);
        }
        catch (error) {
            console.error(`[SEED] Error creando schedule para profileId=${sched.profileId}, dayOfWeek=${sched.dayOfWeek}:`, error);
        }
    }
}
