"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
// ARCHIVO: src/app.ts
// Debe evaluarse antes que cualquier módulo de rutas: `express-async-errors` parchea
// `Layer.prototype.handle` en tiempo de carga, así que sólo envuelve las capas creadas DESPUÉS de
// su importación. Con este orden, el `throw` de los controladores async llega al `errorHandler`.
require("express-async-errors");
const express_1 = __importDefault(require("express"));
const cors_1 = __importDefault(require("cors"));
const auth_routes_1 = __importDefault(require("./modules/auth/auth.routes"));
const identity_routes_1 = __importDefault(require("./src/modules/identity/http/identity.routes"));
const users_routes_1 = __importDefault(require("./src/modules/users/users.routes"));
const config_routes_1 = __importDefault(require("./src/modules/config/config.routes"));
const appointments_routes_1 = __importDefault(require("./src/modules/appointments/appointments.routes"));
const errorHandler_1 = require("./shared/http/errorHandler");
const notifications_routes_1 = __importDefault(require("./src/modules/notifications/notifications.routes"));
const app_wiring_1 = require("./src/app.wiring");
const reviews_routes_1 = __importDefault(require("./src/modules/reviews/reviews.routes"));
const tenancy_routes_1 = __importDefault(require("./src/modules/tenancy/http/tenancy.routes"));
const path_1 = __importDefault(require("path"));
const upload_1 = require("./src/core/storage/upload");
const request_context_1 = require("@/shared/observability/request-context");
const app = (0, express_1.default)();
app.use(request_context_1.requestContextMiddleware);
// 🔹 CORS aquí
app.use((0, cors_1.default)({
    origin: process.env.FRONTEND_URL, // frontend
    credentials: true, // si envías cookies
}));
app.use(express_1.default.json());
// 🔹 Cabecera de seguridad para prevenir MIME-sniffing
app.use((_req, res, next) => {
    res.setHeader("X-Content-Type-Options", "nosniff");
    next();
});
// Para servir archivos estáticos (imágenes de avatar) con nosniff forzado
const staticOptions = {
    setHeaders: (res) => {
        res.setHeader("X-Content-Type-Options", "nosniff");
    },
};
const fileStorageRoot = (0, upload_1.resolveFileStorageRoot)();
app.use("/img", express_1.default.static(path_1.default.join(fileStorageRoot, "img"), staticOptions));
app.use("/avatars", express_1.default.static(path_1.default.join(fileStorageRoot, "img", "avatars"), staticOptions));
// Nota (Fase 4 D6): Se retira express.static('/certificates'); la entrega es privada y autenticada.
// Rutas
app.use("/api/auth", identity_routes_1.default);
app.use("/api/auth", auth_routes_1.default);
app.use("/api/tenancy", tenancy_routes_1.default);
app.use("/api/admin", app_wiring_1.adminRouter);
app.use("/api/specialties", app_wiring_1.specialtyRouter);
app.use("/api/users", users_routes_1.default);
app.use("/api/config", config_routes_1.default);
app.use("/api/appointments", appointments_routes_1.default);
app.use("/api/professionals", app_wiring_1.professionalProfileRouter);
app.use("/api/services", app_wiring_1.serviceOfferRouter);
app.use("/api/schedules", app_wiring_1.scheduleRouter);
app.use("/api/payments", app_wiring_1.paymentRouter);
app.use("/api/notifications", notifications_routes_1.default);
app.use("/api/reviews", reviews_routes_1.default);
// siempre al final:
app.use(errorHandler_1.errorHandler);
exports.default = app;
