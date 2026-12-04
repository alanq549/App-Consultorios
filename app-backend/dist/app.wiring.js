"use strict";
/// ARCHIVO: src/app.wiring.ts
/// Composition Root de aplicación — Fase 5, Misiones 1 y 2.
///
/// Único punto de la aplicación autorizado a conocer las implementaciones concretas
/// de infraestructura de TODOS los módulos y a ensamblarlas entre sí.
/// La dirección de dependencias es: Composition Root -> Módulos (mediante inyección de dependencias).
/// Ningún módulo de negocio importa directamente este archivo.
///
/// Regla: src/app.ts registra rutas, src/app.wiring.ts ensambla dependencias.
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.paymentRouter = exports.paymentsContainer = exports.appointmentsContainer = exports.scheduleRouter = exports.schedulingContainer = exports.professionalProfileRouter = exports.adminRouter = exports.catalogTaxonomyService = exports.serviceOfferRouter = exports.specialtyRouter = exports.serviceOfferController = exports.professionalSpecialtyRouter = exports.professionalSpecialtyController = exports.specialtyController = exports.catalogContainer = void 0;
const profiles_1 = require("./src/modules/profiles");
const catalog_wiring_1 = require("./src/modules/catalog/catalog.wiring");
const specialty_routes_1 = require("./src/modules/catalog/http/specialty.routes");
const catalog_taxonomy_service_1 = require("./src/modules/catalog/infrastructure/catalog-taxonomy.service");
const prisma_offer_appointment_policy_1 = require("@/modules/catalog/infrastructure/prisma/prisma-offer-appointment-policy");
const prisma_notification_event_publisher_1 = require("@/modules/notifications/infrastructure/prisma/prisma-notification-event-publisher");
const notification_event_publisher_adapter_1 = require("@/modules/catalog/infrastructure/adapters/notification-event-publisher.adapter");
const reviews_service_1 = require("./src/modules/reviews/reviews.service");
const preferences_provisioning_adapter_1 = require("@/modules/preferences/infrastructure/preferences-provisioning.adapter");
const admin_routes_1 = require("./src/modules/admin/admin.routes");
const professionalprofile_routes_1 = require("./src/modules/users/professionalprofile/professionalprofile.routes");
const auth_service_1 = require("./src/modules/auth/auth.service");
const ioredis_1 = __importDefault(require("ioredis"));
const assert_isolated_redis_test_target_1 = require("@/shared/observability/assert-isolated-redis-test-target");
const appointments_wiring_1 = require("@/modules/appointments/appointments.wiring");
const scheduling_wiring_1 = require("@/modules/scheduling/scheduling.wiring");
const payments_wiring_1 = require("@/modules/payments/payments.wiring");
const payload_hasher_1 = require("@/modules/appointments/application/use-cases/idempotency/payload-hasher");
// Valida claves y versión activa al cargar el composition root, antes de aceptar reservas.
(0, payload_hasher_1.validateHmacConfiguration)();
// ── 1. Infraestructura de Profiles consumida por Catalog ─────────────────────
const affiliationChecker = new profiles_1.PrismaActiveAffiliationChecker();
const profilesEligibilityService = new profiles_1.PrismaProfilesEligibilityService();
const professionalTenantContext = new profiles_1.PrismaProfessionalTenantContext();
// Adaptador: ProfileSuspensionPort -> Profiles
// Se propaga el TransactionContext sellado; la extracción del cliente transaccional
// la realiza Profiles, que exige contexto activo (sin fallback al cliente global).
const profileSuspensionAdapter = {
    async suspendIfNoApprovedSpecialties(professionalId, tx) {
        return profilesEligibilityService.suspendOnSpecialtyRevoked(professionalId, tx);
    },
};
// Adaptador: ProfessionalProfilePort -> Profiles (Lookup y Row-level Lock FOR UPDATE)
const professionalProfileAdapter = {
    async findProfileIdByUserId(userId, tx) {
        return profilesEligibilityService.findProfileIdByUserId(userId, tx);
    },
    async lockProfileForUpdate(profileId, tx) {
        await profilesEligibilityService.lockProfileForUpdate(profileId, tx);
    },
};
// Adaptador: CatalogNotificationPort -> NotificationsService
const notificationPublisher = new prisma_notification_event_publisher_1.PrismaNotificationEventPublisher();
const catalogNotificationsAdapter = new notification_event_publisher_adapter_1.NotificationsServiceAdapter(notificationPublisher);
// ── 2. Ensamblado del Bounded Context Catalog ────────────────────────────────
// Adaptador: OfferWriteContextPort -> Profiles (contexto D4: perfil, membresía y afiliación).
const offerWriteContextAdapter = {
    resolve(params) {
        return professionalTenantContext.resolve(params);
    },
};
// Adaptador: OfferAppointmentPolicyPort -> Catalog (sondeo read-only de citas, D5).
const offerAppointmentPolicyAdapter = new prisma_offer_appointment_policy_1.PrismaOfferAppointmentPolicy();
exports.catalogContainer = (0, catalog_wiring_1.createCatalogCompositionRoot)({
    affiliationChecker,
    profileSuspension: profileSuspensionAdapter,
    professionalProfilePort: professionalProfileAdapter,
    notifications: catalogNotificationsAdapter,
    offerWriteContext: offerWriteContextAdapter,
    offerAppointmentPolicy: offerAppointmentPolicyAdapter,
});
exports.specialtyController = exports.catalogContainer.specialtyController, exports.professionalSpecialtyController = exports.catalogContainer.professionalSpecialtyController, exports.professionalSpecialtyRouter = exports.catalogContainer.professionalSpecialtyRouter, exports.serviceOfferController = exports.catalogContainer.serviceOfferController;
/** Router canónico de especialidades para app.ts. */
exports.specialtyRouter = (0, specialty_routes_1.createSpecialtyRouter)(exports.specialtyController);
/** Router canónico de ofertas reservables para app.ts (montado en /api/services). */
exports.serviceOfferRouter = exports.catalogContainer.serviceOfferRouter;
/** Servicio de taxonomía de catálogo ensamblado para consumo inter-módulos. */
exports.catalogTaxonomyService = new catalog_taxonomy_service_1.CatalogTaxonomyService(exports.catalogContainer.specialtyRepo);
// ── 3. Ensamblado de routers de módulos consumidores de Catalog ───────────────
exports.adminRouter = (0, admin_routes_1.createAdminRouter)({
    professionalSpecialtyController: exports.professionalSpecialtyController,
    notificationPublisher,
});
exports.professionalProfileRouter = (0, professionalprofile_routes_1.createProfessionalProfileRouter)({
    professionalSpecialtyController: exports.professionalSpecialtyController,
});
// ── 4. Ensamblado del Bounded Context Scheduling ─────────────────────────────
// Gestión de horarios (D0-9), proyección pública de la agenda (D0-3) y cálculo de disponibilidad
// (D0-4/D0-7). El contexto es dueño de la agenda y de la política de slots; consume el contrato de
// lectura reservable de Catalog y el verificador de afiliación ACTIVE de Profiles.
exports.schedulingContainer = (0, scheduling_wiring_1.createSchedulingCompositionRoot)({
    affiliationChecker,
    catalogReader: exports.catalogContainer.catalogReader,
});
/** Router canónico de horarios y agenda pública para app.ts (montado en /api/schedules). */
exports.scheduleRouter = exports.schedulingContainer.scheduleRouter;
// ── 5. Inyección de dependencias desde Composition Root hacia módulos de negocio
auth_service_1.AuthService.injectDependencies({ catalogTaxonomy: exports.catalogTaxonomyService, notifications: notificationPublisher, preferences: new preferences_provisioning_adapter_1.PreferencesProvisioningAdapter() });
// Appointments consume el contrato `CatalogReader` de Catalog (Misión 5): lectura reservable
// tipada y tenant-aware, sin importar el repositorio Prisma ni las tablas del catálogo. La
// proyección de disponibilidad la provee el contexto Scheduling.
// Cliente Redis distribuido para rate limiting y colas de citas (D0-2)
const isTestRuntime = process.env.VITEST === "true" || process.env.NODE_ENV === "test";
function resolveRedisUrl() {
    if (!isTestRuntime)
        return process.env.REDIS_URL;
    // Local HTTP/unit suites may opt into the explicit in-memory test limiter without
    // opening a connection to the configured remote test Redis.
    if (process.env.TEST_REDIS_DISABLED === "true")
        return undefined;
    const allowSharedRedis = process.env.TEST_REDIS_ALLOW_SHARED_INSTANCE === "true";
    const testRedisUrl = process.env.TEST_REDIS_URL ?? (allowSharedRedis ? process.env.REDIS_URL : undefined);
    const expectedHost = process.env.TEST_REDIS_HOST?.trim().toLowerCase();
    const testNamespace = process.env.TEST_REDIS_NAMESPACE?.trim();
    if (!testRedisUrl || !expectedHost || (allowSharedRedis && !testNamespace)) {
        throw new Error("Vitest requiere TEST_REDIS_URL/TEST_REDIS_HOST; Redis compartido requiere TEST_REDIS_ALLOW_SHARED_INSTANCE=true y TEST_REDIS_NAMESPACE.");
    }
    const applicationHost = process.env.REDIS_URL
        ? new URL(process.env.REDIS_URL).hostname.toLowerCase()
        : undefined;
    (0, assert_isolated_redis_test_target_1.assertIsolatedRedisTestTarget)({ url: testRedisUrl, expectedHost, applicationHost, allowSharedInstance: allowSharedRedis, testNamespace });
    return testRedisUrl;
}
const redisUrl = resolveRedisUrl();
const redisClient = redisUrl
    ? new ioredis_1.default(redisUrl, {
        maxRetriesPerRequest: 1,
        lazyConnect: !isTestRuntime,
        enableOfflineQueue: false,
    })
    : null;
exports.appointmentsContainer = (0, appointments_wiring_1.createAppointmentsCompositionRoot)({
    redisClient,
    allowInMemoryFallback: process.env.NODE_ENV === "test",
    availabilityQuery: exports.schedulingContainer.getAvailability,
    bookingDependencies: {
        catalogReader: exports.catalogContainer.catalogReader,
        bookableSlotValidator: exports.schedulingContainer.validateBookableSlot,
    },
});
// Reviews consulta elegibilidad/participación mediante el contrato de Appointments;
// la implementación Prisma permanece dentro del adaptador de infraestructura de ese contexto.
reviews_service_1.ReviewsService.injectAppointmentEligibility(exports.appointmentsContainer.appointmentReviewEligibility);
reviews_service_1.ReviewsService.injectNotificationPublisher(notificationPublisher);
// ── 6. Ensamblado del Bounded Context Payments ────────────────────────────────
exports.paymentsContainer = (0, payments_wiring_1.createPaymentsCompositionRoot)({
    catalogReader: exports.catalogContainer.catalogReader,
});
exports.paymentRouter = exports.paymentsContainer.paymentsRouter;
