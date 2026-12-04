/// ARCHIVO: src/app.wiring.ts
/// Composition Root de aplicación — Fase 5, Misiones 1 y 2.
///
/// Único punto de la aplicación autorizado a conocer las implementaciones concretas
/// de infraestructura de TODOS los módulos y a ensamblarlas entre sí.
/// La dirección de dependencias es: Composition Root -> Módulos (mediante inyección de dependencias).
/// Ningún módulo de negocio importa directamente este archivo.
///
/// Regla: src/app.ts registra rutas, src/app.wiring.ts ensambla dependencias.

import {
  PrismaActiveAffiliationChecker,
  PrismaProfilesEligibilityService,
  PrismaProfessionalTenantContext,
} from "@/modules/profiles";
import { createCatalogCompositionRoot } from "@/modules/catalog/catalog.wiring";
import { createSpecialtyRouter } from "@/modules/catalog/http/specialty.routes";
import { CatalogTaxonomyService } from "@/modules/catalog/infrastructure/catalog-taxonomy.service";
import { PrismaOfferAppointmentPolicy } from "@/modules/catalog/infrastructure/prisma/prisma-offer-appointment-policy";
import type { CatalogTaxonomyContract } from "@/modules/catalog";
import type { ProfileSuspensionPort } from "@/modules/catalog/application/ports/profile-suspension.port";
import type { ProfessionalProfilePort } from "@/modules/catalog/application/ports/professional-profile-lookup.port";
import type { CatalogNotificationPort } from "@/modules/catalog/application/ports/catalog-notification.port";
import type { OfferWriteContextPort } from "@/modules/catalog/application/ports/offer-write-context.port";
import type { OfferAppointmentPolicyPort } from "@/modules/catalog/application/ports/offer-appointment-policy.port";
import { PrismaNotificationEventPublisher } from "@/modules/notifications/infrastructure/prisma/prisma-notification-event-publisher";
import { NotificationsServiceAdapter } from "@/modules/catalog/infrastructure/adapters/notification-event-publisher.adapter";
import { ReviewsService } from "@/modules/reviews/reviews.service";
import { PreferencesProvisioningAdapter } from "@/modules/preferences/infrastructure/preferences-provisioning.adapter";

import { createAdminRouter } from "@/modules/admin/admin.routes";
import { createProfessionalProfileRouter } from "@/modules/users/professionalprofile/professionalprofile.routes";
import { AuthService } from "@/modules/auth/auth.service";
import IORedis from "ioredis";
import { assertIsolatedRedisTestTarget } from "@/shared/observability/assert-isolated-redis-test-target";
import { createAppointmentsCompositionRoot } from "@/modules/appointments/appointments.wiring";
import { createSchedulingCompositionRoot } from "@/modules/scheduling/scheduling.wiring";
import { createPaymentsCompositionRoot } from "@/modules/payments/payments.wiring";
import { validateHmacConfiguration } from "@/modules/appointments/application/use-cases/idempotency/payload-hasher";

// Valida claves y versión activa al cargar el composition root, antes de aceptar reservas.
validateHmacConfiguration();

// ── 1. Infraestructura de Profiles consumida por Catalog ─────────────────────
const affiliationChecker = new PrismaActiveAffiliationChecker();
const profilesEligibilityService = new PrismaProfilesEligibilityService();
const professionalTenantContext = new PrismaProfessionalTenantContext();

// Adaptador: ProfileSuspensionPort -> Profiles
// Se propaga el TransactionContext sellado; la extracción del cliente transaccional
// la realiza Profiles, que exige contexto activo (sin fallback al cliente global).
const profileSuspensionAdapter: ProfileSuspensionPort = {
  async suspendIfNoApprovedSpecialties(professionalId, tx) {
    return profilesEligibilityService.suspendOnSpecialtyRevoked(professionalId, tx);
  },
};

// Adaptador: ProfessionalProfilePort -> Profiles (Lookup y Row-level Lock FOR UPDATE)
const professionalProfileAdapter: ProfessionalProfilePort = {
  async findProfileIdByUserId(userId, tx) {
    return profilesEligibilityService.findProfileIdByUserId(userId, tx);
  },
  async lockProfileForUpdate(profileId, tx) {
    await profilesEligibilityService.lockProfileForUpdate(profileId, tx);
  },
};

// Adaptador: CatalogNotificationPort -> NotificationsService
const notificationPublisher = new PrismaNotificationEventPublisher();
const catalogNotificationsAdapter: CatalogNotificationPort = new NotificationsServiceAdapter(notificationPublisher);

// ── 2. Ensamblado del Bounded Context Catalog ────────────────────────────────
// Adaptador: OfferWriteContextPort -> Profiles (contexto D4: perfil, membresía y afiliación).
const offerWriteContextAdapter: OfferWriteContextPort = {
  resolve(params) {
    return professionalTenantContext.resolve(params);
  },
};

// Adaptador: OfferAppointmentPolicyPort -> Catalog (sondeo read-only de citas, D5).
const offerAppointmentPolicyAdapter: OfferAppointmentPolicyPort =
  new PrismaOfferAppointmentPolicy();

export const catalogContainer = createCatalogCompositionRoot({
  affiliationChecker,
  profileSuspension: profileSuspensionAdapter,
  professionalProfilePort: professionalProfileAdapter,
  notifications: catalogNotificationsAdapter,
  offerWriteContext: offerWriteContextAdapter,
  offerAppointmentPolicy: offerAppointmentPolicyAdapter,
});

export const {
  specialtyController,
  professionalSpecialtyController,
  professionalSpecialtyRouter,
  serviceOfferController,
} = catalogContainer;

/** Router canónico de especialidades para app.ts. */
export const specialtyRouter = createSpecialtyRouter(specialtyController);

/** Router canónico de ofertas reservables para app.ts (montado en /api/services). */
export const serviceOfferRouter = catalogContainer.serviceOfferRouter;

/** Servicio de taxonomía de catálogo ensamblado para consumo inter-módulos. */
export const catalogTaxonomyService: CatalogTaxonomyContract =
  new CatalogTaxonomyService(catalogContainer.specialtyRepo);

// ── 3. Ensamblado de routers de módulos consumidores de Catalog ───────────────
export const adminRouter = createAdminRouter({
  professionalSpecialtyController,
  notificationPublisher,
});

export const professionalProfileRouter = createProfessionalProfileRouter({
  professionalSpecialtyController,
});

// ── 4. Ensamblado del Bounded Context Scheduling ─────────────────────────────
// Gestión de horarios (D0-9), proyección pública de la agenda (D0-3) y cálculo de disponibilidad
// (D0-4/D0-7). El contexto es dueño de la agenda y de la política de slots; consume el contrato de
// lectura reservable de Catalog y el verificador de afiliación ACTIVE de Profiles.
export const schedulingContainer = createSchedulingCompositionRoot({
  affiliationChecker,
  catalogReader: catalogContainer.catalogReader,
});

/** Router canónico de horarios y agenda pública para app.ts (montado en /api/schedules). */
export const scheduleRouter = schedulingContainer.scheduleRouter;

// ── 5. Inyección de dependencias desde Composition Root hacia módulos de negocio
AuthService.injectDependencies({ catalogTaxonomy: catalogTaxonomyService, notifications: notificationPublisher, preferences: new PreferencesProvisioningAdapter() });

// Appointments consume el contrato `CatalogReader` de Catalog (Misión 5): lectura reservable
// tipada y tenant-aware, sin importar el repositorio Prisma ni las tablas del catálogo. La
// proyección de disponibilidad la provee el contexto Scheduling.
// Cliente Redis distribuido para rate limiting y colas de citas (D0-2)
const isTestRuntime = process.env.VITEST === "true" || process.env.NODE_ENV === "test";
function resolveRedisUrl(): string | undefined {
  if (!isTestRuntime) return process.env.REDIS_URL;

  // Local HTTP/unit suites may opt into the explicit in-memory test limiter without
  // opening a connection to the configured remote test Redis.
  if (process.env.TEST_REDIS_DISABLED === "true") return undefined;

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
  assertIsolatedRedisTestTarget({ url: testRedisUrl, expectedHost, applicationHost, allowSharedInstance: allowSharedRedis, testNamespace });
  return testRedisUrl;
}

const redisUrl = resolveRedisUrl();
const redisClient = redisUrl
  ? new IORedis(redisUrl, {
      maxRetriesPerRequest: 1,
      lazyConnect: !isTestRuntime,
      enableOfflineQueue: false,
    })
  : null;

export const appointmentsContainer = createAppointmentsCompositionRoot({
  redisClient,
  allowInMemoryFallback: process.env.NODE_ENV === "test",
  availabilityQuery: schedulingContainer.getAvailability,
  bookingDependencies: {
    catalogReader: catalogContainer.catalogReader,
    bookableSlotValidator: schedulingContainer.validateBookableSlot,
  },
});

// Reviews consulta elegibilidad/participación mediante el contrato de Appointments;
// la implementación Prisma permanece dentro del adaptador de infraestructura de ese contexto.
ReviewsService.injectAppointmentEligibility(appointmentsContainer.appointmentReviewEligibility);
ReviewsService.injectNotificationPublisher(notificationPublisher);

// ── 6. Ensamblado del Bounded Context Payments ────────────────────────────────
export const paymentsContainer = createPaymentsCompositionRoot({
  catalogReader: catalogContainer.catalogReader,
});
export const paymentRouter = paymentsContainer.paymentsRouter;
