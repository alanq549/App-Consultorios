"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedSchedules = seedSchedules;
// src/seed/schedule.seed.ts
const prisma_1 = __importDefault(require("../shared/database/prisma"));
async function seedSchedules() {
    const professionals = [
        {
            email: "juan.cardiologo@test.com",
            schedules: [
                { dayOfWeek: 1, startMin: 540, endMin: 1020, isActive: true },
                { dayOfWeek: 7, startMin: 540, endMin: 1020, isActive: true },
                { dayOfWeek: 2, startMin: 540, endMin: 1020, isActive: true },
            ],
        },
        {
            email: "ana.pediatra@test.com",
            schedules: [{ dayOfWeek: 1, startMin: 480, endMin: 960, isActive: true }],
        },
    ];
    for (const professional of professionals) {
        const user = await prisma_1.default.user.findUnique({
            where: { email: professional.email },
            select: { professionalProfile: { select: { id: true } } },
        });
        const profileId = user?.professionalProfile?.id;
        if (!profileId) {
            console.warn(`[SEED] Se omitieron horarios: falta el perfil de ${professional.email}.`);
            continue;
        }
        for (const sched of professional.schedules) {
            const existing = await prisma_1.default.schedule.findUnique({
                where: {
                    profileId_dayOfWeek_startMin: {
                        profileId,
                        dayOfWeek: sched.dayOfWeek,
                        startMin: sched.startMin,
                    },
                },
            });
            if (existing) {
                console.log(`[SEED] Schedule ya existe para profileId=${profileId}, dayOfWeek=${sched.dayOfWeek} ⚠️`);
                continue;
            }
            await prisma_1.default.schedule.create({
                data: { ...sched, profileId },
            });
            console.log(`[SEED] Schedule creado para profileId=${profileId}, dayOfWeek=${sched.dayOfWeek} ✅`);
        }
    }
}
