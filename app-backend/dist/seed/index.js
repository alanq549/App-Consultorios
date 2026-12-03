"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.runSeeds = void 0;
const admin_seed_1 = require("./admin.seed");
const client_seed_1 = require("./client.seed");
const professional_seed_1 = require("./professional.seed");
const schedule_seed_1 = require("./schedule.seed");
const specialty_seed_1 = require("./specialty.seed");
const payments_sandbox_seed_1 = require("./payments-sandbox.seed");
// import { seedRoles } from './roles.seed';
// import { seedUsers } from './users.seed';
const runSeeds = async () => {
    console.log("🌱 Ejecutando seeds...");
    try {
        await (0, admin_seed_1.seedAdmin)();
        await (0, specialty_seed_1.seedSpecialties)();
        await (0, professional_seed_1.seedProfessionals)();
        await (0, schedule_seed_1.seedSchedules)();
        await (0, client_seed_1.seedClients)();
        if (process.env.PAYMENTS_SANDBOX_SEED === "true") {
            await (0, payments_sandbox_seed_1.seedPaymentsSandbox)();
        }
    }
    catch (err) {
        console.error("❌ Error crítico ejecutando seeds:", err);
        throw err; // Propagar para detener el arranque del servidor
    }
    console.log("✅ Seeds completados");
};
exports.runSeeds = runSeeds;
