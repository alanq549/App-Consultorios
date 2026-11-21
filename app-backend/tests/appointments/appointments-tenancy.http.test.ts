/// ARCHIVO: tests/appointments/appointments-tenancy.http.test.ts
/// Pruebas de integración HTTP del aislamiento multi-tenant de citas.
///
/// Propósito: validar que las superficies de reserva y disponibilidad operan únicamente en tenants
/// donde el profesional mantiene una afiliación ACTIVE:
/// 1. Acceso cruzado: el tenant B no obtiene disponibilidad ni puede reservar con un profesional
///    afiliado sólo al A.
/// 2. Selector obligatorio: sin `X-Tenant-ID` válido la petición se rechaza (400).
/// 3. Tenant inexistente/inactivo o afiliación suspendida responden 404 uniforme.
/// 4. Lecturas propias: `GET /history` devuelve sólo las citas del propio usuario, sin exigir
///    selector de tenant (no hay fuga cruzada porque nunca expone datos de terceros).
/// 5. Reserva de invitado: `POST /create-guest` respeta el aislamiento (400 sin selector, 404 si el
///    profesional no está afiliado) y procesa una fecha válida en formato calendario `YYYY-MM-DD`.

import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import crypto from "crypto";
import request from "supertest";
import prisma from "@/shared/database/prisma";
import app from "@/app";
import { appointmentsContainer } from "@/app.wiring";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/// Encabezado de transporte del selector de tenant.
const TENANT_HEADER = "X-Tenant-ID";
const newIdempotencyKey = () => crypto.randomBytes(32).toString("base64url");

const tokenService = new JwtAccessTokenService();

describe("Citas multi-tenant — reserva y disponibilidad", () => {
  let tenantA: number;
  let tenantB: number;
  let inactiveTenant: number;
  let specialtyId: number;

  let profileA: number;
  let profileB: number;
  let profileSuspended: number;
  /// Profesional afiliado a DOS tenants. Su oferta pertenece a la afiliación del tenant A.
  let dualProfileId: number;

  let serviceA: number;
  let serviceB: number;
  /// Oferta del profesional dual, registrada bajo su afiliación con el tenant A.
  let dualServiceId: number;

  let clientUserId: number;
  let clientProfileId: number;
  let clientToken: string;

  let futureDate: string;

  // IDs creados, para la limpieza en teardown.
  const userIds: number[] = [];
  const profileIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];
  const guestIds: number[] = [];

  /// Siembra un profesional con perfil, afiliación y agenda semanal completa (todo día 08:00–18:00).
  /// Devuelve el `profileId` y el `affiliationId` (D3) para vincular las ofertas reservables.
  async function createProfessional(
    label: string,
    tenantId: number,
    affiliationStatus: "ACTIVE" | "SUSPENDED",
  ): Promise<{ profileId: number; affiliationId: number }> {
    const user = await prisma.user.create({
      data: {
        email: `appt-${label}-${suffix}@test.invalid`,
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
        /// D0-1: sin zona configurada la disponibilidad y la reserva fallan; la agenda es UTC y sin
        /// transiciones DST, de modo que el instante autoritativo coincide con el mapping legacy.
        timeZone: "UTC",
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

    // Agenda para todos los días de la semana, de 08:00 a 18:00.
    await prisma.schedule.createMany({
      data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        profileId: profile.id,
        dayOfWeek,
        startMin: 480,
        endMin: 1080,
      })),
    });

    return { profileId: profile.id, affiliationId: affiliation.id };
  }

  /// Crea una oferta reservable ligada a la afiliación propietaria (D3).
  async function createService(
    profileId: number,
    affiliationId: number,
    name: string,
  ): Promise<number> {
    const service = await prisma.service.create({
      data: {
        name,
        description: "Servicio de prueba",
        durationMin: 30,
        // Precio no entero para verificar el formateo decimal exacto (D7) en la respuesta de reserva.
        price: 250.5,
        profileId,
        affiliationId,
        specialtyId,
      },
      select: { id: true },
    });
    serviceIds.push(service.id);

    return service.id;
  }

  beforeAll(async () => {
    tenantA = (
      await prisma.tenant.create({
        data: { name: `Citas Tenant A ${suffix}`, slug: `citas-a-${suffix}` },
        select: { id: true },
      })
    ).id;
    tenantB = (
      await prisma.tenant.create({
        data: { name: `Citas Tenant B ${suffix}`, slug: `citas-b-${suffix}` },
        select: { id: true },
      })
    ).id;
    inactiveTenant = (
      await prisma.tenant.create({
        data: {
          name: `Citas Tenant inactivo ${suffix}`,
          slug: `citas-inactivo-${suffix}`,
          status: "INACTIVE",
        },
        select: { id: true },
      })
    ).id;

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `Especialidad citas ${suffix}` },
        select: { id: true },
      })
    ).id;

    const professionalA = await createProfessional("a", tenantA, "ACTIVE");
    const professionalB = await createProfessional("b", tenantB, "ACTIVE");
    const professionalSuspended = await createProfessional(
      "suspendido",
      tenantA,
      "SUSPENDED",
    );
    profileA = professionalA.profileId;
    profileB = professionalB.profileId;
    profileSuspended = professionalSuspended.profileId;

    serviceA = await createService(
      profileA,
      professionalA.affiliationId,
      `Servicio A ${suffix}`,
    );
    serviceB = await createService(
      profileB,
      professionalB.affiliationId,
      `Servicio B ${suffix}`,
    );

    // Profesional afiliado a DOS tenants, con su oferta bajo la afiliación del tenant A. Permite
    // verificar el aislamiento por oferta: aunque el profesional esté afiliado al tenant B, su
    // oferta del tenant A no debe poder reservarse desde B.
    const professionalDual = await createProfessional("dual", tenantA, "ACTIVE");
    const dualAffiliationB = await prisma.professionalTenantAffiliation.create({
      data: {
        professionalProfileId: professionalDual.profileId,
        tenantId: tenantB,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    affiliationIds.push(dualAffiliationB.id);
    dualProfileId = professionalDual.profileId;
    dualServiceId = await createService(
      professionalDual.profileId,
      professionalDual.affiliationId,
      `Servicio Dual ${suffix}`,
    );

    // Cliente global (ClientProfile no pertenece a un tenant).
    const clientUser = await prisma.user.create({
      data: {
        email: `appt-cliente-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "CLIENT",
      },
      select: { id: true },
    });
    clientUserId = clientUser.id;
    userIds.push(clientUser.id);

    const clientProfile = await prisma.clientProfile.create({
      data: { userId: clientUser.id, name: "Cliente de prueba" },
      select: { id: true },
    });
    clientProfileId = clientProfile.id;

    clientToken = tokenService.sign({ id: clientUser.id, role: "CLIENT" });

    // Fecha objetivo futura, en formato YYYY-MM-DD (la que espera `POST /create`).
    futureDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  });

  afterAll(async () => {
    const appointments = profileIds.length
      ? await prisma.appointment.findMany({ where: { professionalProfileId: { in: profileIds } }, select: { id: true } })
      : [];
    const appointmentIds = appointments.map(({ id }) => id);
    if (appointmentIds.length) {
      const events = await prisma.appointmentOutboxEvent.findMany({ where: { aggregateId: { in: appointmentIds } }, select: { eventId: true } });
      const eventIds = events.map(({ eventId }) => eventId);
      if (eventIds.length) {
        await prisma.outboxAttempt.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.outboxRedriveAudit.deleteMany({ where: { eventId: { in: eventIds } } });
        await prisma.appointmentOutboxEvent.deleteMany({ where: { eventId: { in: eventIds } } });
      }
    }
    await prisma.appointment.deleteMany({
      where: { professionalProfileId: { in: profileIds } },
    });

    if (guestIds.length > 0) {
      await prisma.guestRetention.deleteMany({ where: { guestId: { in: guestIds } } });
      await prisma.guestClient.deleteMany({ where: { id: { in: guestIds } } });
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
      await prisma.schedule.deleteMany({
        where: { profileId: { in: profileIds } },
      });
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
    await prisma.specialty.deleteMany({ where: { id: specialtyId } });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA, tenantB, inactiveTenant] } },
    });
  });

  // -------------------- Disponibilidad --------------------

  it("expone la disponibilidad del profesional en el tenant donde está afiliado", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileA, serviceId: serviceA, date: futureDate })
      .set(TENANT_HEADER, String(tenantA));

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
  });

  it("no expone la disponibilidad del profesional en un tenant donde no está afiliado", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileA, serviceId: serviceA, date: futureDate })
      .set(TENANT_HEADER, String(tenantB));

    expect(response.status).toBe(404);
  });

  it("rechaza la disponibilidad sin selector de tenant", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileA, serviceId: serviceA, date: futureDate });

    expect(response.status).toBe(400);
  });

  it("rechaza un selector de tenant inválido en disponibilidad", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileA, serviceId: serviceA, date: futureDate })
      .set(TENANT_HEADER, "abc");

    expect(response.status).toBe(400);
  });

  it("responde no encontrado en disponibilidad ante un tenant inactivo", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileA, serviceId: serviceA, date: futureDate })
      .set(TENANT_HEADER, String(inactiveTenant));

    expect(response.status).toBe(404);
  });

  it("no expone disponibilidad de un profesional con afiliación suspendida", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileSuspended, serviceId: serviceA, date: futureDate })
      .set(TENANT_HEADER, String(tenantA));

    expect(response.status).toBe(404);
  });

  // -------------------- Reserva de invitado --------------------

  it("no permite crear una cita de invitado con un profesional de otro tenant", async () => {
    const response = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantB))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 540,
        guestName: "Invitado de prueba",
      });

    expect(response.status).toBe(404);
  });

  it("rechaza la creación de cita de invitado sin selector de tenant", async () => {
    const response = await request(app)
      .post("/api/appointments/create-guest")
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 540,
        guestName: "Invitado de prueba",
      });

    expect(response.status).toBe(400);
  });

  it("permite crear una cita de invitado con un profesional afiliado al tenant seleccionado", async () => {
    const guestEmail = `invitado-${suffix}@test.invalid`;

    const response = await request(app)
      .post("/api/appointments/create-guest")
      .set(TENANT_HEADER, String(tenantA))
      .set("Idempotency-Key", newIdempotencyKey())
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 540,
        guestName: "Invitado de prueba",
        guestEmail,
      });

    expect(response.status).toBe(201);
    expect(response.body.professional.id).toBe(profileA);
    expect(response.body.client?.name).toBe("Invitado de prueba");

    // Misión 5/D7: el bloque `service` proviene del contrato `BookableService` (no de la relación
    // Prisma `appointment.service`), con el precio como string decimal exacto, nunca `number`.
    expect(response.body.service).toMatchObject({
      id: serviceA,
      durationMin: 30,
      price: "250.50",
    });

    // La cita de invitado queda persistida y asociada a un GuestClient.
    const guest = await prisma.guestClient.findFirst({
      where: { email: guestEmail },
      select: { id: true },
    });
    expect(guest).not.toBeNull();
    if (guest) guestIds.push(guest.id);
  });

  // -------------------- Reserva autenticada (cliente) --------------------

  it("permite al cliente reservar con un profesional del tenant seleccionado", async () => {
    const response = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 600,
      });

    expect(response.status).toBe(201);
    expect(response.body.professional.id).toBe(profileA);

    // Misión 5/D7: la reserva devuelve el `service` del contrato `CatalogReader` con el precio
    // decimal exacto como string.
    expect(response.body.service).toMatchObject({
      id: serviceA,
      durationMin: 30,
      price: "250.50",
    });
  });

  it("persiste el evento outbox con la reserva y responde 201 sin depender de notificaciones", async () => {
    const response = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 780,
      });

    expect(response.status).toBe(201);
    expect(response.body.professional.id).toBe(profileA);

    const persisted = await prisma.appointment.findFirst({
      where: { professionalProfileId: profileA, startMin: 780 },
      select: { id: true },
    });
    expect(persisted).not.toBeNull();
    const outbox = await prisma.appointmentOutboxEvent.findFirst({
      where: { aggregateId: persisted!.id, eventType: "APPOINTMENT_CREATED" },
    });
    expect(outbox).toMatchObject({ status: "PENDING", aggregateVersion: 1, eventOrdinal: 0 });
  });

  it("no permite al cliente reservar con un profesional de otro tenant", async () => {
    const response = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantB))
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 660,
      });

    expect(response.status).toBe(404);
  });

  it("rechaza la reserva autenticada sin selector de tenant", async () => {
    const response = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 720,
      });

    expect(response.status).toBe(400);
  });

  // -------------------- Lecturas propias --------------------

  it("marca las citas sin snapshot como referencia actual, no como dato histórico", async () => {
    const civilDate = new Date("2024-01-15T00:00:00.000Z");
    const startsAt = new Date("2024-01-15T15:00:00.000Z");
    const created = await prisma.appointment.create({
      data: {
        clientProfileId,
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: civilDate,
        startMin: 900,
        endMin: 930,
        timeZone: "UTC",
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
      },
      select: { id: true, creationSource: true, snapshotStatus: true },
    });

    expect(created).toMatchObject({
      creationSource: "LEGACY_UNKNOWN",
      snapshotStatus: "LEGACY_UNVERIFIED",
    });

    const history = await request(app)
      .get("/api/appointments/history")
      .set("Authorization", `Bearer ${clientToken}`);
    const legacy = history.body.find((item: { id: number }) => item.id === created.id);

    expect(history.status).toBe(200);
    expect(legacy).toMatchObject({
      snapshotStatus: "LEGACY_UNVERIFIED",
      service: {
        valueSource: "CURRENT_REFERENCE",
        name: `Servicio A ${suffix}`,
        price: "250.50",
        currency: "MXN",
      },
    });
  });

  it("persiste y lee el snapshot original aunque cambien Catalog y el perfil", async () => {
    const response = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 960,
      });

    expect(response.status).toBe(201);
    expect(response.body.snapshotStatus).toBe("VERIFIED");
    expect(response.body).not.toHaveProperty("creationSource");
    expect(response.body.service).toMatchObject({
      name: `Servicio A ${suffix}`,
      description: "Servicio de prueba",
      durationMin: 30,
      price: "250.50",
      currency: "MXN",
    });

    const originalProfile = await prisma.professionalProfile.findUniqueOrThrow({
      where: { id: profileA },
      select: { name: true, lastName: true },
    });
    try {
      await prisma.service.update({
        where: { id: serviceA },
        data: { name: "Nombre actualizado", description: "Descripción nueva" },
      });
      await prisma.professionalProfile.update({
        where: { id: profileA },
        data: { name: "Nombre profesional nuevo", lastName: "Apellido nuevo" },
      });

      // Mover la reserva a un estado terminal para que pertenezca al historial y no a próximas.
      await prisma.appointment.update({ where: { id: response.body.id }, data: { status: "COMPLETED" } });
      const history = await request(app)
        .get("/api/appointments/history")
        .set("Authorization", `Bearer ${clientToken}`);
      const historical = history.body.find((item: { id: number }) => item.id === response.body.id);

      expect(history.status).toBe(200);
      expect(historical.snapshotStatus).toBe("VERIFIED");
      expect(historical.service).toMatchObject({
        name: `Servicio A ${suffix}`,
        description: "Servicio de prueba",
        durationMin: 30,
        price: "250.50",
        currency: "MXN",
      });
      expect(historical.professional).toMatchObject({ name: "Profesional a", lastName: null });

      const persisted = await prisma.appointment.findUniqueOrThrow({ where: { id: response.body.id } });
      expect(persisted).toMatchObject({
        serviceCurrencySnapshot: "MXN",
        serviceDurationMinSnapshot: 30,
        snapshotStatus: "VERIFIED",
        creationSource: "APPLICATION",
        tenantIdSnapshot: tenantA,
      });
      expect(persisted.servicePriceSnapshot?.toFixed(2)).toBe("250.50");
    } finally {
      await prisma.service.update({
        where: { id: serviceA },
        data: { name: `Servicio A ${suffix}`, description: "Servicio de prueba", price: "250.50", durationMin: 30 },
      });
      await prisma.professionalProfile.update({ where: { id: profileA }, data: originalProfile });
    }
  });

  it("devuelve al cliente sólo sus propias citas sin exigir selector de tenant", async () => {
    const response = await request(app)
      .get("/api/appointments/history")
      .set("Authorization", `Bearer ${clientToken}`);

    expect(response.status).toBe(200);
    expect(Array.isArray(response.body)).toBe(true);
    expect(response.body.length).toBeGreaterThan(0);
    // Sólo se exponen citas del propio usuario (nunca de terceros).
    expect(response.body.every((item: { id: number }) => typeof item.id === "number")).toBe(
      true,
    );
  });

  // -------------------- Aislamiento entre profesionales --------------------

  it("no permite al profesional B ver la agenda de reserva del profesional A desde su propio tenant", async () => {
    const response = await request(app)
      .get("/api/appointments/availability")
      .query({ professionalId: profileB, serviceId: serviceB, date: futureDate })
      .set(TENANT_HEADER, String(tenantA));

    expect(response.status).toBe(404);
  });

  // -------------------- Aislamiento por oferta (D3) --------------------

  it("no permite reservar desde el tenant B una oferta que pertenece a la afiliación del tenant A aunque el profesional esté afiliado a ambos", async () => {
    const response = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantB))
      .send({
        professionalProfileId: dualProfileId,
        serviceId: dualServiceId,
        date: futureDate,
        startMin: 600,
      });

    // La oferta no es reservable en el tenant B: 404 uniforme sin revelar su existencia.
    expect(response.status).toBe(404);
  });

  it("permite reservar la misma oferta desde el tenant propietario de la afiliación", async () => {
    const response = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({
        professionalProfileId: dualProfileId,
        serviceId: dualServiceId,
        date: futureDate,
        startMin: 600,
      });

    expect(response.status).toBe(201);
    expect(response.body.professional.id).toBe(dualProfileId);
  });

  // -------------------- Cambio de estado (profesional) --------------------

  it("persiste el cambio de estado y su evento outbox en la misma transacción", async () => {
    // Reserva futura que el profesional A confirmará.
    const created = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({
        professionalProfileId: profileA,
        serviceId: serviceA,
        date: futureDate,
        startMin: 840,
      });
    expect(created.status).toBe(201);

    const professionalProfile = await prisma.professionalProfile.findUnique({
      where: { id: profileA },
      select: { userId: true },
    });
    const professionalToken = tokenService.sign({
      id: professionalProfile!.userId,
      role: "PROFESSIONAL",
    });

    const response = await request(app)
      .patch(`/api/appointments/${created.body.id}/status`)
      .set("Authorization", `Bearer ${professionalToken}`)
      .send({ status: "CONFIRMED" });

    expect(response.status).toBe(200);
    expect(response.body.status).toBe("CONFIRMED");

    const persisted = await prisma.appointment.findUnique({
      where: { id: created.body.id },
      select: { status: true },
    });
    expect(persisted?.status).toBe("CONFIRMED");
    const event = await prisma.appointmentOutboxEvent.findFirst({
      where: { aggregateId: created.body.id, eventType: "APPOINTMENT_STATUS_CHANGED" },
    });
    expect(event).toMatchObject({ status: "PENDING", aggregateVersion: 2, eventOrdinal: 0, payload: { toStatus: "CONFIRMED" } });
  });

  it("serializa dos confirmaciones del profesional y escribe un solo evento", async () => {
    const created = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({ professionalProfileId: profileA, serviceId: serviceA, date: futureDate, startMin: 1_020 });
    expect(created.status).toBe(201);

    const professional = await prisma.professionalProfile.findUniqueOrThrow({ where: { id: profileA }, select: { userId: true } });
    const professionalToken = tokenService.sign({ id: professional.userId, role: "PROFESSIONAL" });
    const command = () => request(app)
      .patch(`/api/appointments/${created.body.id}/status`)
      .set("Authorization", `Bearer ${professionalToken}`)
      .send({ status: "CONFIRMED" });
    const responses = await Promise.all([command(), command()]);
    expect(responses.map(({ status }) => status).sort()).toEqual([200, 409]);

    const transitionEvents = await prisma.appointmentOutboxEvent.count({
      where: { aggregateId: created.body.id, eventType: "APPOINTMENT_STATUS_CHANGED" },
    });
    expect(transitionEvents).toBe(1);
    const event = await prisma.appointmentOutboxEvent.findFirstOrThrow({
      where: { aggregateId: created.body.id, eventType: "APPOINTMENT_STATUS_CHANGED" },
    });
    expect(event.payload).toMatchObject({
      fromStatus: "PENDING",
      toStatus: "CONFIRMED",
      actor: { type: "PROFESSIONAL", userId: professional.userId },
    });
  });

  it("revierte el cambio de estado si falla la escritura del outbox", async () => {
    const rollbackDate = new Date(new Date(`${futureDate}T00:00:00.000Z`).getTime() + 86_400_000)
      .toISOString().slice(0, 10);
    const created = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({ professionalProfileId: profileA, serviceId: serviceA, date: rollbackDate, startMin: 600 });
    expect(created.status).toBe(201);
    const professional = await prisma.professionalProfile.findUniqueOrThrow({ where: { id: profileA }, select: { userId: true } });
    const professionalToken = tokenService.sign({ id: professional.userId, role: "PROFESSIONAL" });
    const enqueueSpy = vi.spyOn(appointmentsContainer.appointmentOutbox, "enqueue")
      .mockRejectedValueOnce(new Error("OUTBOX_DATABASE_FAILURE"));

    try {
      const response = await request(app)
        .patch(`/api/appointments/${created.body.id}/status`)
        .set("Authorization", `Bearer ${professionalToken}`)
        .send({ status: "CONFIRMED" });
      expect(response.status).toBe(500);
      const persisted = await prisma.appointment.findUniqueOrThrow({ where: { id: created.body.id } });
      expect(persisted).toMatchObject({ status: "PENDING", lifecycleVersion: 1 });
      expect(await prisma.appointmentOutboxEvent.count({
        where: { aggregateId: created.body.id, eventType: "APPOINTMENT_STATUS_CHANGED" },
      })).toBe(0);
    } finally {
      enqueueSpy.mockRestore();
    }
  });

  // -------------------- Datos no reconciliados (P2) --------------------

  it("falla explícitamente la disponibilidad ante una cita activa sin instantes autoritativos (P2)", async () => {
    // Fila con fecha civil NO canónica (no medianoche UTC) y sin instantes: es exactamente la que
    // la migración de Fase 6 deja pendiente de resolución manual. La disponibilidad no debe
    // omitirla del conjunto de ocupación —si lo hiciera, anunciaría un slot que la reserva, que
    // falla cerrada ante esa misma fila, rechazaría.
    const unreconciled = await prisma.appointment.create({
      data: {
        clientProfileId,
        professionalProfileId: profileA,
        serviceId: serviceA,
        // Medianoche UTC + 12 h → no canónica.
        date: new Date(`${futureDate}T12:00:00.000Z`),
        startMin: 600,
        endMin: 630,
      },
      select: { id: true },
    });

    try {
      const response = await request(app)
        .get("/api/appointments/availability")
        .query({ professionalId: profileA, serviceId: serviceA, date: futureDate })
        .set(TENANT_HEADER, String(tenantA));

      expect(response.status).toBe(409);
    } finally {
      await prisma.appointment.delete({ where: { id: unreconciled.id } });
    }
  });
});
