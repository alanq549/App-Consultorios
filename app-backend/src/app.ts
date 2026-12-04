// ARCHIVO: src/app.ts
// Debe evaluarse antes que cualquier módulo de rutas: `express-async-errors` parchea
// `Layer.prototype.handle` en tiempo de carga, así que sólo envuelve las capas creadas DESPUÉS de
// su importación. Con este orden, el `throw` de los controladores async llega al `errorHandler`.
import "express-async-errors";

import express from "express";
import cors from "cors";
import authRoutes from "./modules/auth/auth.routes";
import identityRoutes from "@/modules/identity/http/identity.routes";
import userRoutes from "@/modules/users/users.routes";
import configRoutes from "@/modules/config/config.routes";
import AppointmentRoutes from "@/modules/appointments/appointments.routes";
import { errorHandler } from "./shared/http/errorHandler";
import notificationRoutes from "@/modules/notifications/notifications.routes";
import {
  adminRouter,
  professionalProfileRouter,
  specialtyRouter,
  serviceOfferRouter,
  scheduleRouter,
  paymentRouter,
} from "@/app.wiring";
import ReviewsRoutes from "@/modules/reviews/reviews.routes";
import tenancyRoutes from "@/modules/tenancy/http/tenancy.routes";
import path from "path";
import { resolveFileStorageRoot } from "@/core/storage/upload";
import { requestContextMiddleware } from "@/shared/observability/request-context";

const app = express();
app.use(requestContextMiddleware);

// 🔹 CORS aquí
app.use(cors({
  origin: process.env.FRONTEND_URL, // frontend
  credentials: true,               // si envías cookies
}));

app.use(express.json());

// 🔹 Cabecera de seguridad para prevenir MIME-sniffing
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});

// Para servir archivos estáticos (imágenes de avatar) con nosniff forzado
const staticOptions = {
  setHeaders: (res: express.Response) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
  },
};
const fileStorageRoot = resolveFileStorageRoot();
app.use("/img", express.static(path.join(fileStorageRoot, "img"), staticOptions));
app.use("/avatars", express.static(path.join(fileStorageRoot, "img", "avatars"), staticOptions));
// Nota (Fase 4 D6): Se retira express.static('/certificates'); la entrega es privada y autenticada.

// Rutas
app.use("/api/auth", identityRoutes);
app.use("/api/auth", authRoutes);
app.use("/api/tenancy", tenancyRoutes);
app.use("/api/admin", adminRouter);
app.use("/api/specialties", specialtyRouter);
app.use("/api/users", userRoutes);
app.use("/api/config", configRoutes);
app.use("/api/appointments", AppointmentRoutes);
app.use("/api/professionals", professionalProfileRouter);
app.use("/api/services", serviceOfferRouter);
app.use("/api/schedules", scheduleRouter);
app.use("/api/payments", paymentRouter);
app.use("/api/notifications", notificationRoutes);
app.use("/api/reviews", ReviewsRoutes);

// siempre al final:
app.use(errorHandler);

export default app;
