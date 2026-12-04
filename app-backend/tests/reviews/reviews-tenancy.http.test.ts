/// ARCHIVO: tests/reviews/reviews-tenancy.http.test.ts
/// Pruebas de integración HTTP del aislamiento multi-tenant de las reseñas.
///
/// Propósito: validar el contrato decidido para Reviews:
/// 1. Lectura pública del listado (header + afiliación): `GET /professional/:id` exige
///    `X-Tenant-ID` válido y una afiliación ACTIVE del profesional en ese tenant; sin selector o
///    con selector inválido → 400; tenant inexistente/inactivo o afiliación suspendida o ajena →
///    404 uniforme.
/// 2. Lecturas por propiedad: `GET /appointment/:id` y `POST /batch/by-appointments` sólo exponen
///    reseñas de citas en las que participa el usuario autenticado (cliente dueño o profesional),
///    sin exigir selector de tenant; los IDs ajenos se descartan.
/// 3. Escritura por propiedad: `POST /` sólo permite reseñar la propia cita; la cita ajena responde
///    404 uniforme sin crear la reseña.
///
/// Nota: el agregado `ratingAvg`/`ratingCount` de `ProfessionalProfile` permanece global (sin
/// `tenantId` en `Review`/`Appointment` no es derivable por tenant) y su agregación por tenant queda
/// diferida a la denormalización de la Fase 10.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import prisma from "@/shared/database/prisma";
import app from "@/app";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";
import { NotificationProducerOutboxWorker } from "@/modules/notifications/infrastructure/prisma/notification-producer-outbox-worker";
import { ProfileReviewRatingOutboxConsumer } from "@/modules/profiles/infrastructure/reviews/review-rating-outbox-consumer";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const testDatabaseUrl = process.env.TEST_DATABASE_URL_PSG;
if (!testDatabaseUrl) throw new Error("Reviews integration requires TEST_DATABASE_URL_PSG.");
const testDatabaseTarget = assertIsolatedPostgresTestTarget({
  url: testDatabaseUrl,
  expectedHost: process.env.TEST_DATABASE_HOST,
  applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
});

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/// Encabezado de transporte del selector de tenant.
const TENANT_HEADER = "X-Tenant-ID";

const tokenService = new JwtAccessTokenService();

describe("Reseñas multi-tenant — listado público y lecturas por propiedad", () => {
  let tenantA: number;
  let tenantB: number;
  let inactiveTenant: number;
  let specialtyId: number;

  let profileA: number;
  let profileSuspended: number;
  let professionalTokenA: string;
  let professionalAUserId: number;

  let serviceA: number;

  let clientOneProfile: number;
  let clientOneUserId: number;
  let clientOneToken: string;
  let clientTwoToken: string;
  let adminToken: string;

  let appointmentWithReview: number;
  let appointmentWithoutReview: number;
  let appointmentForCreation: number;

  // IDs creados, para la limpieza en teardown.
  const userIds: number[] = [];
  const profileIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];
  const appointmentIds: number[] = [];

  /// Siembra un profesional con perfil y afiliación a un tenant.
  async function createProfessional(
    label: string,
    tenantId: number,
    affiliationStatus: "ACTIVE" | "SUSPENDED",
  ): Promise<{ userId: number; profileId: number }> {
    const user = await prisma.user.create({
      data: {
        email: `reviews-${label}-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userIds.push(user.id);

    const profile = await prisma.professionalProfile.create({
      data: {
        userId: user.id,
        name: `Profesional ${label}`,
        description: "Biografía de prueba",
      },
      select: { id: true },
    });
    profileIds.push(profile.id);

    const affiliation = await prisma.professionalTenantAffiliation.create({
      data: {
        professionalProfileId: profile.id,
        tenantId,
        status: affiliationStatus,
      },
      select: { id: true },
    });
    affiliationIds.push(affiliation.id);

    return { userId: user.id, profileId: profile.id };
  }

  /// Siembra una cita completa (servicio del profesional A) para el cliente indicado.
  async function createAppointment(
    clientProfileId: number,
    startMin: number,
  ): Promise<number> {
    const appointment = await prisma.appointment.create({
      data: {
        clientProfileId,
        professionalProfileId: profileA,
        tenantIdSnapshot: tenantA,
        serviceId: serviceA,
        date: new Date("2026-01-05T00:00:00.000Z"),
        startMin,
        endMin: startMin + 30,
        status: "COMPLETED",
        notes: "Nota clínica privada confidencial",
      },
      select: { id: true },
    });
    appointmentIds.push(appointment.id);

    return appointment.id;
  }

  beforeAll(async () => {
    const database = await prisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (database[0]?.database !== testDatabaseTarget.databaseName) {
      throw new Error("Prisma is not connected to TEST_DATABASE_URL_PSG.");
    }

    tenantA = (
      await prisma.tenant.create({
        data: { name: `Reseñas Tenant A ${suffix}`, slug: `resenas-a-${suffix}` },
        select: { id: true },
      })
    ).id;
    tenantB = (
      await prisma.tenant.create({
        data: { name: `Reseñas Tenant B ${suffix}`, slug: `resenas-b-${suffix}` },
        select: { id: true },
      })
    ).id;
    inactiveTenant = (
      await prisma.tenant.create({
        data: {
          name: `Reseñas Tenant inactivo ${suffix}`,
          slug: `resenas-inactivo-${suffix}`,
          status: "INACTIVE",
        },
        select: { id: true },
      })
    ).id;

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `Especialidad reseñas ${suffix}` },
        select: { id: true },
      })
    ).id;

    const professionalA = await createProfessional("a", tenantA, "ACTIVE");
    profileA = professionalA.profileId;
    professionalAUserId = professionalA.userId;
    professionalTokenA = tokenService.sign({
      id: professionalA.userId,
      role: "PROFESSIONAL",
    });

    profileSuspended = (
      await createProfessional("suspendido", tenantA, "SUSPENDED")
    ).profileId;

    serviceA = (
      await prisma.service.create({
        data: {
          name: `Servicio reseñas ${suffix}`,
          description: "Servicio de prueba",
          durationMin: 30,
          price: 250,
          profileId: profileA,
          specialtyId,
        },
        select: { id: true },
      })
    ).id;
    serviceIds.push(serviceA);

    // Cliente uno: dueño de las citas reseñadas.
    const clientOne = await prisma.user.create({
      data: {
        email: `reviews-cliente-1-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "CLIENT",
      },
      select: { id: true },
    });
    userIds.push(clientOne.id);

    clientOneProfile = (
      await prisma.clientProfile.create({
        data: { userId: clientOne.id, name: "Cliente uno" },
        select: { id: true },
      })
    ).id;
    clientOneUserId = clientOne.id;

    clientOneToken = tokenService.sign({ id: clientOne.id, role: "CLIENT" });

    // Cliente dos: ajeno a las citas, usado para probar el acceso cruzado.
    const clientTwo = await prisma.user.create({
      data: {
        email: `reviews-cliente-2-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "CLIENT",
      },
      select: { id: true },
    });
    userIds.push(clientTwo.id);

    await prisma.clientProfile.create({
      data: { userId: clientTwo.id, name: "Cliente dos" },
    });

    clientTwoToken = tokenService.sign({ id: clientTwo.id, role: "CLIENT" });

    const admin = await prisma.user.create({
      data: {
        email: `reviews-admin-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "ADMIN",
      },
      select: { id: true },
    });
    userIds.push(admin.id);
    adminToken = tokenService.sign({ id: admin.id, role: "ADMIN" });

    appointmentWithReview = await createAppointment(clientOneProfile, 540);
    appointmentWithoutReview = await createAppointment(clientOneProfile, 600);
    // Cita dedicada a la creación exitosa, para no interferir con las pruebas negativas.
    appointmentForCreation = await createAppointment(clientOneProfile, 660);

    // Sembrado directo para no depender del envío de notificaciones en la creación.
    await prisma.review.create({
      data: {
        appointmentId: appointmentWithReview,
        professionalProfileId: profileA,
        tenantIdSnapshot: tenantA,
        clientUserId: clientOneUserId,
        rating: 5,
        comment: "Excelente atención",
      },
    });
  });

  afterAll(async () => {
    if (appointmentIds.length > 0) {
      const reviews = await prisma.review.findMany({
        where: { appointmentId: { in: appointmentIds } },
        select: { id: true },
      });
      const reviewIds = reviews.map(({ id }) => id);
      if (reviewIds.length > 0) {
        const events = await prisma.reviewOutboxEvent.findMany({
          where: { reviewId: { in: reviewIds } },
          select: { eventId: true },
        });
        const eventIds = events.map(({ eventId }) => eventId);
        if (eventIds.length > 0) {
          await prisma.reviewOutboxRedriveAudit.deleteMany({ where: { eventId: { in: eventIds } } });
        }
        await prisma.reviewOutboxEvent.deleteMany({ where: { reviewId: { in: reviewIds } } });
        await prisma.professionalReviewRatingProjection.deleteMany({ where: { reviewId: { in: reviewIds } } });
      }
      await prisma.review.deleteMany({
        where: { appointmentId: { in: appointmentIds } },
      });
      await prisma.appointment.deleteMany({
        where: { id: { in: appointmentIds } },
      });
    }

    if (serviceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: serviceIds } } });
    }
    if (affiliationIds.length > 0) {
      await prisma.professionalTenantAffiliation.deleteMany({
        where: { id: { in: affiliationIds } },
      });
    }
    if (profileIds.length > 0) {
      await prisma.professionalProfile.deleteMany({
        where: { id: { in: profileIds } },
      });
    }
    if (userIds.length > 0) {
      await prisma.clientProfile.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    if (specialtyId) await prisma.specialty.deleteMany({ where: { id: specialtyId } });
    const tenantIds = [tenantA, tenantB, inactiveTenant].filter(Number.isSafeInteger);
    if (tenantIds.length > 0) await prisma.tenant.deleteMany({ where: { id: { in: tenantIds } } });
  });

  // -------------------- Listado público por profesional --------------------

  it("expone las reseñas del profesional en el tenant donde está afiliado", async () => {
    const response = await request(app)
      .get(`/api/reviews/professional/${profileA}`)
      .set("Authorization", `Bearer ${clientOneToken}`)
      .set(TENANT_HEADER, String(tenantA));

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);

    // La vista pública incluye únicamente el rating, comentario y fecha publicados.
    expect(Object.keys(response.body[0]).sort()).toEqual(
      ["comment", "publishedAt", "rating"].sort(),
    );
    expect(response.body[0].rating).toBe(5);
    expect(response.body[0].comment).toBe("Excelente atención");
    expect(response.body[0].publishedAt).toBeDefined();
  });

  it("no expone las reseñas del profesional desde un tenant donde no está afiliado", async () => {
    const response = await request(app)
      .get(`/api/reviews/professional/${profileA}`)
      .set("Authorization", `Bearer ${clientOneToken}`)
      .set(TENANT_HEADER, String(tenantB));

    expect(response.status).toBe(404);
  });

  it("rechaza la lectura de reseñas sin selector de tenant", async () => {
    const response = await request(app)
      .get(`/api/reviews/professional/${profileA}`)
      .set("Authorization", `Bearer ${clientOneToken}`);

    expect(response.status).toBe(400);
  });

  it("rechaza un selector de tenant inválido en la lectura de reseñas", async () => {
    const response = await request(app)
      .get(`/api/reviews/professional/${profileA}`)
      .set("Authorization", `Bearer ${clientOneToken}`)
      .set(TENANT_HEADER, "0");

    expect(response.status).toBe(400);
  });

  it("responde no encontrado en la lectura de reseñas ante un tenant inactivo", async () => {
    const response = await request(app)
      .get(`/api/reviews/professional/${profileA}`)
      .set("Authorization", `Bearer ${clientOneToken}`)
      .set(TENANT_HEADER, String(inactiveTenant));

    expect(response.status).toBe(404);
  });

  it("no expone reseñas de un profesional con afiliación suspendida", async () => {
    const response = await request(app)
      .get(`/api/reviews/professional/${profileSuspended}`)
      .set("Authorization", `Bearer ${clientOneToken}`)
      .set(TENANT_HEADER, String(tenantA));

    expect(response.status).toBe(404);
  });

  // -------------------- Lectura por propiedad (cita) --------------------

  it("permite al cliente dueño leer la reseña de su cita sin selector de tenant", async () => {
    const response = await request(app)
      .get(`/api/reviews/appointment/${appointmentWithReview}`)
      .set("Authorization", `Bearer ${clientOneToken}`);

    expect(response.status).toBe(200);
    expect(response.body.appointmentId).toBe(appointmentWithReview);
  });

  it("permite al profesional de la cita leer la reseña", async () => {
    const response = await request(app)
      .get(`/api/reviews/appointment/${appointmentWithReview}`)
      .set("Authorization", `Bearer ${professionalTokenA}`);

    expect(response.status).toBe(200);
    expect(response.body.appointmentId).toBe(appointmentWithReview);
  });

  it("no permite a otro cliente leer la reseña de una cita ajena", async () => {
    const response = await request(app)
      .get(`/api/reviews/appointment/${appointmentWithReview}`)
      .set("Authorization", `Bearer ${clientTwoToken}`);

    expect(response.status).toBe(404);
  });

  it("responde no encontrado cuando la cita propia aún no tiene reseña", async () => {
    const response = await request(app)
      .get(`/api/reviews/appointment/${appointmentWithoutReview}`)
      .set("Authorization", `Bearer ${clientOneToken}`);

    expect(response.status).toBe(404);
  });

  // -------------------- Lectura por propiedad (lote) --------------------

  it("devuelve en lote sólo las reseñas de citas propias", async () => {
    const response = await request(app)
      .post("/api/reviews/batch/by-appointments")
      .set("Authorization", `Bearer ${clientOneToken}`)
      .send({ appointmentIds: [appointmentWithReview, appointmentWithoutReview] });

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(1);
    expect(response.body[0].appointmentId).toBe(appointmentWithReview);
  });

  it("descarta en lote las reseñas de citas ajenas", async () => {
    const response = await request(app)
      .post("/api/reviews/batch/by-appointments")
      .set("Authorization", `Bearer ${clientTwoToken}`)
      .send({ appointmentIds: [appointmentWithReview, appointmentWithoutReview] });

    expect(response.status).toBe(200);
    expect(response.body).toHaveLength(0);
  });

  // -------------------- Escritura por propiedad --------------------

  it("no permite reseñar una cita ajena y no crea la reseña", async () => {
    const response = await request(app)
      .post("/api/reviews")
      .set("Authorization", `Bearer ${clientTwoToken}`)
      .send({
        appointmentId: appointmentWithoutReview,
        rating: 1,
        comment: "No debería crearse",
      });

    expect(response.status).toBe(404);

    const created = await prisma.review.findUnique({
      where: { appointmentId: appointmentWithoutReview },
    });
    expect(created).toBeNull();
  });

  it("rechaza una segunda reseña sobre la misma cita", async () => {
    const response = await request(app)
      .post("/api/reviews")
      .set("Authorization", `Bearer ${clientOneToken}`)
      .send({
        appointmentId: appointmentWithReview,
        rating: 3,
        comment: "Duplicada",
      });

    expect(response.status).toBe(409);

    const reviews = await prisma.review.count({
      where: { appointmentId: appointmentWithReview },
    });
    expect(reviews).toBe(1);
  });

  it("no permite al profesional reseñar una cita: la creación está reservada al rol CLIENT", async () => {
    const response = await request(app)
      .post("/api/reviews")
      .set("Authorization", `Bearer ${professionalTokenA}`)
      .send({ appointmentId: appointmentWithoutReview, rating: 5 });

    expect(response.status).toBe(403);

    const created = await prisma.review.findUnique({
      where: { appointmentId: appointmentWithoutReview },
    });
    expect(created).toBeNull();
  });

  // -------------------- Creación exitosa --------------------

  it("crea la reseña de una cita propia, actualiza el rating y notifica al profesional", async () => {
    const ratingBefore = await prisma.professionalProfile.findUnique({
      where: { id: profileA },
      select: { ratingCount: true },
    });

    const response = await request(app)
      .post("/api/reviews")
      .set("Authorization", `Bearer ${clientOneToken}`)
      .send({
        appointmentId: appointmentForCreation,
        rating: 4,
        comment: "Muy buena atención",
      });

    expect(response.status).toBe(201);
    expect(response.body.appointmentId).toBe(appointmentForCreation);
    expect(response.body.rating).toBe(4);

    // Reviews publica un hecho durable; Notifications lo materializa desde su outbox.
    await new NotificationProducerOutboxWorker(prisma).processBatch();
    await new ProfileReviewRatingOutboxConsumer(prisma).processBatch();

    // La reseña queda persistida pese a que la notificación se materializa después del commit.
    const persisted = await prisma.review.findUnique({
      where: { appointmentId: appointmentForCreation },
    });
    expect(persisted).not.toBeNull();

    const ratingAfter = await prisma.professionalProfile.findUnique({
      where: { id: profileA },
      select: { ratingCount: true },
    });
    expect(ratingAfter?.ratingCount).toBe((ratingBefore?.ratingCount ?? 0) + 1);

    const ratingProjection = await prisma.professionalReviewRatingProjection.findUnique({
      where: { reviewId: persisted!.id },
    });
    expect(ratingProjection).toMatchObject({
      professionalProfileId: profileA,
      lastAppliedVersion: 1,
      effectiveRating: 4,
    });

    // La notificación llega al usuario del profesional, no al id de su perfil.
    const notification = await prisma.notification.findFirst({
      where: {
        userId: professionalAUserId,
        appointmentId: appointmentForCreation,
      },
    });
    expect(notification).not.toBeNull();
  });

  it("audita takedown, compensa el rating y no revive por evento de creación atrasado", async () => {
    const appointmentId = await createAppointment(clientOneProfile, 840);
    const created = await request(app).post("/api/reviews").set("Authorization", `Bearer ${clientOneToken}`)
      .send({appointmentId, rating: 5, comment: "Contenido sujeto a moderación"});
    expect(created.status).toBe(201);
    const review = await prisma.review.findUniqueOrThrow({where: {appointmentId}});
    const createdEvent = await prisma.reviewOutboxEvent.findFirstOrThrow({where: {reviewId: review.id, aggregateVersion: 1}});

    const denied = await request(app).post(`/api/reviews/admin/${review.id}/moderate`).set("Authorization", `Bearer ${clientOneToken}`)
      .send({action: "TAKEDOWN", reasonCode: "PRIVACY_REQUEST"});
    expect(denied.status).toBe(403);
    const correction = await request(app).post(`/api/reviews/admin/${review.id}/moderate`).set("Authorization", `Bearer ${adminToken}`)
      .send({action: "CORRECT", reasonCode: "USER_CORRECTION", comment: null});
    expect(correction.status).toBe(200);
    expect(correction.body).toMatchObject({aggregateVersion: 2, comment: null});
    const [auditSecurity] = await prisma.$queryRaw<Array<{rowSecurity:boolean;forceRowSecurity:boolean;appBypassRls:boolean;workerBypassRls:boolean;workerSuperuser:boolean;appIsWorker:boolean;appIsPurger:boolean;currentRoleIsPurger:boolean;appCanExecutePurge:boolean}>>`
      SELECT c.relrowsecurity AS "rowSecurity", c.relforcerowsecurity AS "forceRowSecurity",
        app.rolbypassrls AS "appBypassRls", worker.rolbypassrls AS "workerBypassRls",
        worker.rolsuper AS "workerSuperuser", pg_has_role(session_user, worker.oid, 'MEMBER') AS "appIsWorker",
        pg_has_role(session_user, purger.oid, 'MEMBER') AS "appIsPurger",
        pg_has_role(current_user, purger.oid, 'MEMBER') AS "currentRoleIsPurger",
        has_function_privilege(session_user, 'public.purge_expired_review_comment_digests()', 'EXECUTE') AS "appCanExecutePurge"
      FROM pg_class c CROSS JOIN pg_roles app CROSS JOIN pg_roles worker CROSS JOIN pg_roles purger
      WHERE c.relname = 'ReviewModerationAudit' AND app.rolname = session_user AND worker.rolname = 'reviews_audit_worker' AND purger.rolname = 'reviews_audit_purger'`;
    expect(auditSecurity).toEqual({rowSecurity: true, forceRowSecurity: true, appBypassRls: false, workerBypassRls: false, workerSuperuser: false, appIsWorker: false, appIsPurger: false, currentRoleIsPurger: false, appCanExecutePurge: false});
    // Moderation inserts the evidence, but the API database role cannot read it back.
    const hiddenAuditRows = await prisma.reviewModerationAudit.findMany({where: {reviewId: review.id}});
    expect(hiddenAuditRows).toHaveLength(0);

    const takedown = await request(app).post(`/api/reviews/admin/${review.id}/moderate`).set("Authorization", `Bearer ${adminToken}`)
      .send({action: "TAKEDOWN", reasonCode: "PRIVACY_REQUEST", reasonText: "Solicitud revisada"});
    expect(takedown.status).toBe(200);
    expect(takedown.body).toMatchObject({aggregateVersion: 3, publicationState: "TAKEN_DOWN"});

    await prisma.reviewOutboxEvent.update({where: {id: createdEvent.id}, data: {status: "PENDING", processedAt: null, createdAt: new Date()}});
    await new ProfileReviewRatingOutboxConsumer(prisma).processBatch();
    const projection = await prisma.professionalReviewRatingProjection.findUniqueOrThrow({where: {reviewId: review.id}});
    expect(projection).toMatchObject({lastAppliedVersion: 3, effectiveRating: null});

    const publicList = await request(app).get(`/api/reviews/professional/${profileA}`).set("Authorization", `Bearer ${clientOneToken}`).set(TENANT_HEADER, String(tenantA));
    expect(publicList.status).toBe(200);
    expect(publicList.body.some((item: {comment: string}) => item.comment === "Contenido sujeto a moderación")).toBe(false);
  });

  it("conserva ambas reseñas en el agregado ante creaciones concurrentes", async () => {
    const before = await prisma.professionalProfile.findUniqueOrThrow({
      where: { id: profileA },
      select: { ratingAvg: true, ratingCount: true },
    });
    const firstAppointment = await createAppointment(clientOneProfile, 720);
    const secondAppointment = await createAppointment(clientOneProfile, 780);

    const responses = await Promise.all([
      request(app)
        .post("/api/reviews")
        .set("Authorization", `Bearer ${clientOneToken}`)
        .send({ appointmentId: firstAppointment, rating: 1, comment: "Concurrencia 1" }),
      request(app)
        .post("/api/reviews")
        .set("Authorization", `Bearer ${clientOneToken}`)
        .send({ appointmentId: secondAppointment, rating: 5, comment: "Concurrencia 2" }),
    ]);

    expect(responses.map(({ status }) => status)).toEqual([201, 201]);

    const concurrentReviews = await prisma.review.findMany({
      where: { appointmentId: { in: [firstAppointment, secondAppointment] } },
      select: { id: true },
    });
    const concurrentEvents = await prisma.reviewOutboxEvent.findMany({
      where: { reviewId: { in: concurrentReviews.map(({ id }) => id) } },
      select: { eventId: true },
    });
    expect(concurrentEvents).toHaveLength(2);
    const projectionConsumerA = new ProfileReviewRatingOutboxConsumer(prisma);
    const projectionConsumerB = new ProfileReviewRatingOutboxConsumer(prisma);
    await Promise.all(concurrentEvents.map(({ eventId }, index) =>
      (index === 0 ? projectionConsumerA : projectionConsumerB).processEvent(eventId),
    ));

    const after = await prisma.professionalProfile.findUniqueOrThrow({
      where: { id: profileA },
      select: { ratingAvg: true, ratingCount: true },
    });
    const expectedCount = before.ratingCount + 2;
    const expectedAverage = (before.ratingAvg * before.ratingCount + 1 + 5) / expectedCount;

    expect(after.ratingCount).toBe(expectedCount);
    expect(after.ratingAvg).toBeCloseTo(expectedAverage, 8);

    const review = await prisma.review.findUniqueOrThrow({ where: { appointmentId: firstAppointment }, select: { id: true, tenantIdSnapshot: true } });
    const projectionWorker = new ProfileReviewRatingOutboxConsumer(prisma);
    const eventV3 = await prisma.reviewOutboxEvent.create({
      data: {
        reviewId: review.id,
        tenantIdSnapshot: review.tenantIdSnapshot,
        aggregateVersion: 3,
        eventType: "ReviewStateChanged",
        professionalProfileId: profileA,
        publicationState: "TAKEN_DOWN",
        effectiveRating: null,
      },
    });
    await prisma.reviewOutboxEvent.create({
      data: {
        reviewId: review.id,
        tenantIdSnapshot: review.tenantIdSnapshot,
        aggregateVersion: 2,
        eventType: "ReviewStateChanged",
        professionalProfileId: profileA,
        publicationState: "PUBLISHED",
        effectiveRating: 5,
      },
    });

    await projectionWorker.processEvent(eventV3.eventId);
    await projectionWorker.processEvent((await prisma.reviewOutboxEvent.findFirstOrThrow({
      where: {reviewId: review.id, aggregateVersion: 2}, select: {eventId: true},
    })).eventId);
    const afterOutOfOrder = await prisma.professionalProfile.findUniqueOrThrow({
      where: { id: profileA },
      select: { ratingAvg: true, ratingCount: true },
    });
    const hiddenProjection = await prisma.professionalReviewRatingProjection.findUniqueOrThrow({
      where: { reviewId: review.id },
    });
    expect(hiddenProjection).toMatchObject({ lastAppliedVersion: 3, effectiveRating: null });
    expect(afterOutOfOrder.ratingCount).toBe(after.ratingCount - 1);

    // Simulate a retry after the consumer committed but before delivery acknowledgement.
    await prisma.reviewOutboxEvent.update({
      where: { id: eventV3.id },
      data: { status: "PENDING", processedAt: null },
    });
    await projectionWorker.processEvent(eventV3.eventId);
    const afterDuplicate = await prisma.professionalProfile.findUniqueOrThrow({
      where: { id: profileA },
      select: { ratingAvg: true, ratingCount: true },
    });
    expect(afterDuplicate).toEqual(afterOutOfOrder);
  });

  it("permite redrive auditado de eventos DEAD solo a administración", async () => {
    const review = await prisma.review.findUniqueOrThrow({ where: { appointmentId: appointmentWithReview } });
    const deadEvent = await prisma.reviewOutboxEvent.create({
      data: {
        reviewId: review.id,
        aggregateVersion: 2,
        eventType: "ReviewStateChanged",
        professionalProfileId: profileA,
        publicationState: "TAKEN_DOWN",
        effectiveRating: null,
        status: "DEAD",
        attemptCount: 8,
        deadLetterAt: new Date(),
        lastErrorCode: "TEMPORARY_PROJECTION_FAILURE",
      },
    });

    const list = await request(app)
      .get("/api/reviews/admin/rating-outbox/dead")
      .set("Authorization", `Bearer ${adminToken}`);
    expect(list.status).toBe(200);
    expect(list.body.some((item: { eventId: string }) => item.eventId === deadEvent.eventId)).toBe(true);

    const denied = await request(app)
      .post(`/api/reviews/admin/rating-outbox/${deadEvent.eventId}/redrive`)
      .set("Authorization", `Bearer ${clientOneToken}`)
      .send({ reasonCode: "RETRY_AFTER_FIX" });
    expect(denied.status).toBe(403);

    const redrive = await request(app)
      .post(`/api/reviews/admin/rating-outbox/${deadEvent.eventId}/redrive`)
      .set("Authorization", `Bearer ${adminToken}`)
      .send({ reasonCode: "RETRY_AFTER_FIX", reasonText: "Se corrigió la falla transitoria." });
    expect(redrive.status).toBe(202);

    const [event, audit] = await Promise.all([
      prisma.reviewOutboxEvent.findUniqueOrThrow({ where: { id: deadEvent.id } }),
      prisma.reviewOutboxRedriveAudit.findUniqueOrThrow({
        where: { eventId_generation: { eventId: deadEvent.eventId, generation: 1 } },
      }),
    ]);
    expect(event).toMatchObject({ status: "PENDING", redriveCount: 1, attemptCount: 0 });
    expect(audit).toMatchObject({ actorRef: expect.stringMatching(/^admin:/), reasonCode: "RETRY_AFTER_FIX" });
  });

  it("drena un writer legacy antes del lock de Profile y fencea creaciones durante el reseed", async () => {
    let signalLegacyInserted!: () => void;
    let releaseLegacyWriter!: () => void;
    const legacyInserted = new Promise<void>((resolve) => { signalLegacyInserted = resolve; });
    const legacyGate = new Promise<void>((resolve) => { releaseLegacyWriter = resolve; });

    const legacyWriter = prisma.$transaction(async (tx) => {
      const review = await tx.review.create({
        data: {
          appointmentId: appointmentWithoutReview,
          professionalProfileId: profileA,
          tenantIdSnapshot: tenantA,
          clientUserId: clientOneUserId,
          rating: 2,
          comment: "Writer previo al reseed",
        },
      });
      signalLegacyInserted();
      await legacyGate;

      // The previous application version inserted Review before updating the profile aggregate.
      const profile = await tx.professionalProfile.findUniqueOrThrow({
        where: { id: profileA },
        select: { ratingAvg: true, ratingCount: true },
      });
      const ratingCount = profile.ratingCount + 1;
      await tx.professionalProfile.update({
        where: { id: profileA },
        data: {
          ratingAvg: (profile.ratingAvg * profile.ratingCount + review.rating) / ratingCount,
          ratingCount,
        },
      });
      return review;
    }, { timeout: 15_000 });
    await legacyInserted;
    const duringReseedAppointment = await createAppointment(clientOneProfile, 840);

    let signalLocksAcquired!: () => void;
    let signalMigrationStarted!: (pid: number) => void;
    let releaseReseed!: () => void;
    const locksAcquired = new Promise<void>((resolve) => { signalLocksAcquired = resolve; });
    const migrationStarted = new Promise<number>((resolve) => { signalMigrationStarted = resolve; });
    const reseedGate = new Promise<void>((resolve) => { releaseReseed = resolve; });

    const reseed = prisma.$transaction(async (tx) => {
      const [backend] = await tx.$queryRaw<Array<{ pid: number }>>`SELECT pg_backend_pid() AS pid`;
      signalMigrationStarted(backend.pid);
      await tx.$executeRaw`LOCK TABLE "Review" IN SHARE MODE`;
      await tx.$executeRaw`LOCK TABLE "ProfessionalProfile" IN EXCLUSIVE MODE`;
      signalLocksAcquired();
      await reseedGate;

      await tx.$executeRaw`
        WITH review_totals AS (
          SELECT "professionalProfileId", COUNT(*)::INTEGER AS "ratingCount",
            AVG("rating")::DOUBLE PRECISION AS "ratingAvg"
          FROM "Review"
          WHERE "professionalProfileId" IS NOT NULL
            AND "tenantIdSnapshot" IS NOT NULL
            AND "rating" BETWEEN 1 AND 5
          GROUP BY "professionalProfileId"
        ), totals_by_profile AS (
          SELECT pp."id", COALESCE(rt."ratingCount", 0) AS "ratingCount",
            COALESCE(rt."ratingAvg", 0) AS "ratingAvg"
          FROM "ProfessionalProfile" pp
          LEFT JOIN review_totals rt ON rt."professionalProfileId" = pp."id"
        )
        UPDATE "ProfessionalProfile" pp
        SET "ratingCount" = totals_by_profile."ratingCount",
          "ratingAvg" = totals_by_profile."ratingAvg"
        FROM totals_by_profile WHERE pp."id" = totals_by_profile."id"
      `;
      await tx.professionalReviewRatingProjection.deleteMany();
      await tx.$executeRaw`
        INSERT INTO "ProfessionalReviewRatingProjection"
          ("reviewId", "professionalProfileId", "lastAppliedVersion", "effectiveRating", "updatedAt")
        SELECT "id", "professionalProfileId", "aggregateVersion",
          CASE WHEN "tenantIdSnapshot" IS NOT NULL AND "rating" BETWEEN 1 AND 5 THEN "rating" ELSE NULL END,
          CURRENT_TIMESTAMP
        FROM "Review" WHERE "professionalProfileId" IS NOT NULL
      `;
    }, { timeout: 15_000 });

    const migrationPid = await migrationStarted;
    let waitingForLegacyWriter = false;
    for (let attempt = 0; attempt < 50 && !waitingForLegacyWriter; attempt += 1) {
      const locks = await prisma.$queryRaw<Array<{ waiting: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM pg_locks l
          JOIN pg_class c ON c.oid = l.relation
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE l.pid = ${migrationPid} AND n.nspname = 'public'
            AND c.relname = 'Review' AND NOT l.granted
        ) AS waiting
      `;
      waitingForLegacyWriter = locks[0]?.waiting ?? false;
      if (!waitingForLegacyWriter) await new Promise((resolve) => setTimeout(resolve, 50));
    }
    const profileLockState = await prisma.$queryRaw<Array<{ locked: boolean }>>`
      SELECT EXISTS (
        SELECT 1 FROM pg_locks l
        JOIN pg_class c ON c.oid = l.relation
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE l.pid = ${migrationPid} AND n.nspname = 'public'
          AND c.relname = 'ProfessionalProfile' AND l.mode = 'ExclusiveLock' AND l.granted
      ) AS locked
    `;

    // Release the old writer even if the lock-order assertion fails, avoiding a hanging test.
    releaseLegacyWriter();
    const [legacyResult, locksResult] = await Promise.allSettled([legacyWriter, locksAcquired]);
    expect(legacyResult.status).toBe("fulfilled");
    expect(locksResult.status).toBe("fulfilled");
    expect(waitingForLegacyWriter).toBe(true);
    expect(profileLockState[0]?.locked).toBe(false);

    let requestFinished = false;
    const creation = request(app)
      .post("/api/reviews")
      .set("Authorization", `Bearer ${clientOneToken}`)
      .send({ appointmentId: duringReseedAppointment, rating: 3, comment: "Durante el reseed" })
      .then((response) => { requestFinished = true; return response; });

    let blockedOnReview = false;
    for (let attempt = 0; attempt < 50 && !blockedOnReview; attempt += 1) {
      const locks = await prisma.$queryRaw<Array<{ blocked: boolean }>>`
        SELECT EXISTS (
          SELECT 1 FROM pg_locks l
          JOIN pg_class c ON c.oid = l.relation
          JOIN pg_namespace n ON n.oid = c.relnamespace
          WHERE n.nspname = 'public' AND c.relname = 'Review' AND NOT l.granted
        ) AS blocked
      `;
      blockedOnReview = locks[0]?.blocked ?? false;
      if (!blockedOnReview) await new Promise((resolve) => setTimeout(resolve, 50));
    }

    const finishedWhileLocked = requestFinished;
    releaseReseed();
    await reseed;
    const response = await creation;
    expect(blockedOnReview).toBe(true);
    expect(finishedWhileLocked).toBe(false);
    expect(response.status).toBe(201);

    await new ProfileReviewRatingOutboxConsumer(prisma).processBatch();
    const created = await prisma.review.findUniqueOrThrow({ where: { appointmentId: duringReseedAppointment } });
    const projection = await prisma.professionalReviewRatingProjection.findUniqueOrThrow({
      where: { reviewId: created.id },
    });
    expect(projection).toMatchObject({ lastAppliedVersion: 1, effectiveRating: 3 });
    const legacyReview = await prisma.review.findUniqueOrThrow({ where: { appointmentId: appointmentWithoutReview } });
    const legacyProjection = await prisma.professionalReviewRatingProjection.findUniqueOrThrow({
      where: { reviewId: legacyReview.id },
    });
    expect(legacyProjection).toMatchObject({ lastAppliedVersion: 1, effectiveRating: 2 });
  }, 60_000);
});
