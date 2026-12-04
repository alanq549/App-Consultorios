import { seedAdmin } from "./admin.seed";
import { seedClients } from "./client.seed";
import { seedProfessionals } from "./professional.seed";
import { seedSchedules } from "./schedule.seed";
import { seedSpecialties } from "./specialty.seed";
import { seedPaymentsSandbox } from "./payments-sandbox.seed";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
// import { seedRoles } from './roles.seed';
// import { seedUsers } from './users.seed';

export const runSeeds = async () => {
  console.log("🌱 Ejecutando seeds...");

  try {
    await seedAdmin();
    await seedSpecialties();
    await seedProfessionals();
    await seedSchedules();
    await seedClients();
    if (process.env.PAYMENTS_SANDBOX_SEED === "true") {
      await seedPaymentsSandbox();
    }
  } catch (err) {
    console.error("[Seed] execution failed", {
      code: safeOperationalErrorCode(err, "UNKNOWN_SEED_ERROR"),
    });
    throw err; // Propagar para detener el arranque del servidor
  }

  console.log("✅ Seeds completados");
};
