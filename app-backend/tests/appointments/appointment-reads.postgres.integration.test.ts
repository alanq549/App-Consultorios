import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import express from "express";
import request from "supertest";
import { PrismaClient } from "@prisma/client";
import { AppointmentsController } from "@/modules/appointments/appointments.controller";
import { GetAppointmentHistoryUseCase } from "@/modules/appointments/application/use-cases/reads/get-appointment-history.use-case";
import { GetUpcomingAppointmentsUseCase } from "@/modules/appointments/application/use-cases/reads/get-upcoming-appointments.use-case";
import { PrismaAppointmentReadRepository } from "@/modules/appointments/infrastructure/prisma/prisma-appointment-read-repository";
import { authMiddleware } from "@/middlewares/auth.middleware";
import { errorHandler } from "@/shared/http/errorHandler";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const testUrl = process.env.TEST_DATABASE_URL_PSG;
const enabled = process.env.RUN_POSTGRES_INTEGRATION === "1" && !!testUrl;
const testPrisma = enabled
  ? new PrismaClient({ datasources: { db: { url: testUrl } } })
  : null;

describe.skipIf(!enabled)("Appointment read pagination PostgreSQL integration", () => {
  const repository = new PrismaAppointmentReadRepository(testPrisma!);
  const historyUseCase = new GetAppointmentHistoryUseCase(repository);
  const upcomingUseCase = new GetUpcomingAppointmentsUseCase(repository);
  const httpApp = express();
  const userIds: number[] = [];
  const appointmentIds: number[] = [];
  let clientUserId = 0;
  let professionalUserId = 0;
  let otherTenantMemberUserId = 0;
  let specialtyId = 0;
  let tenantId = 0;
  let affiliationId = 0;
  let guestId = 0;
  let clientProfileId = 0;
  let professionalProfileId = 0;
  let serviceId = 0;
  let upcomingAppointmentId = 0;
  let verifiedSnapshotAppointmentId = 0;
  let cancelledFutureAppointmentId = 0;
  let connectedToGuardedTestDatabase = false;

  beforeAll(async () => {
    const target = assertIsolatedPostgresTestTarget({
      url: testUrl!,
      expectedHost: process.env.TEST_DATABASE_HOST,
      applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
    });
    const rows = await testPrisma!.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
    if (rows[0]?.database !== target.databaseName) {
      throw new Error("Prisma no está conectado a la base PostgreSQL de pruebas fijada.");
    }
    connectedToGuardedTestDatabase = true;
    AppointmentsController.injectDependencies({
      getAppointmentHistoryUseCase: historyUseCase,
      getUpcomingAppointmentsUseCase: upcomingUseCase,
    } as never);
    httpApp.get("/v2/history", authMiddleware, AppointmentsController.historyV2);
    httpApp.get("/v2/upcoming", authMiddleware, AppointmentsController.upcomingV2);
    httpApp.use(errorHandler);

    const suffix = crypto.randomUUID();
    const clientUser = await testPrisma!.user.create({ data: { email: `read-client-${suffix}@test.invalid`, password: "test", role: "CLIENT" } });
    const professionalUser = await testPrisma!.user.create({ data: { email: `read-professional-${suffix}@test.invalid`, password: "test", role: "PROFESSIONAL" } });
    userIds.push(clientUser.id, professionalUser.id);
    clientUserId = clientUser.id;
    professionalUserId = professionalUser.id;
    const client = await testPrisma!.clientProfile.create({ data: { userId: clientUser.id, name: "Read fixture client", lastName: "Private", phone: "5550001" } });
    const professional = await testPrisma!.professionalProfile.create({ data: { userId: professionalUser.id, name: "Read fixture professional", lastName: "Owner", phone: "5550002", description: "Integration fixture" } });
    clientProfileId = client.id;
    professionalProfileId = professional.id;
    const specialty = await testPrisma!.specialty.create({ data: { name: `Read fixture ${suffix}` } });
    specialtyId = specialty.id;
    const tenant = await testPrisma!.tenant.create({ data: { name: `Read fixture ${suffix}`, slug: `read-${suffix}` } });
    tenantId = tenant.id;
    const otherTenantMember = await testPrisma!.user.create({ data: { email: `read-other-member-${suffix}@test.invalid`, password: "test", role: "CLIENT" } });
    userIds.push(otherTenantMember.id);
    otherTenantMemberUserId = otherTenantMember.id;
    await testPrisma!.clientProfile.create({ data: { userId: otherTenantMember.id, name: "Other tenant member" } });
    await testPrisma!.tenantMembership.create({ data: { userId: otherTenantMember.id, tenantId: tenant.id, role: "MEMBER", status: "ACTIVE" } });
    const affiliation = await testPrisma!.professionalTenantAffiliation.create({ data: { professionalProfileId: professional.id, tenantId: tenant.id, status: "ACTIVE" } });
    affiliationId = affiliation.id;
    const service = await testPrisma!.service.create({ data: { name: `Read fixture ${suffix}`, description: "Fixture service", durationMin: 30, price: 100, profileId: professional.id, specialtyId: specialty.id } });
    serviceId = service.id;
    const startsAt = new Date("2024-04-02T16:00:00.000Z");

    // Cancelled rows can share an instant and let the fixture exercise the id tie-breaker without
    // violating the active-appointment exclusion constraint.
    for (let ordinal = 0; ordinal < 3; ordinal += 1) {
      const appointment = await testPrisma!.appointment.create({ data: {
        clientProfileId: client.id,
        professionalProfileId: professional.id,
        serviceId: service.id,
        date: new Date("2024-04-02T00:00:00.000Z"),
        startMin: 600,
        endMin: 630,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
        status: ordinal === 0 ? "PENDING" : "CANCELLED",
        notes: `read fixture ${suffix} ${ordinal}`,
      } });
      appointmentIds.push(appointment.id);
    }

    const guest = await testPrisma!.guestClient.create({ data: { name: "Private guest", email: `guest-${suffix}@test.invalid`, phone: "5550003" } });
    guestId = guest.id;
    const guestAppointment = await testPrisma!.appointment.create({ data: {
      guestId: guest.id,
      professionalProfileId: professional.id,
      serviceId: service.id,
      date: new Date("2024-04-03T00:00:00.000Z"),
      startMin: 600,
      endMin: 630,
      startsAt: new Date("2024-04-03T16:00:00.000Z"),
      endsAt: new Date("2024-04-03T16:30:00.000Z"),
      status: "CANCELLED",
    } });
    appointmentIds.push(guestAppointment.id);

    // The civil day crosses the America/New_York spring-forward gap. Store the two valid
    // authoritative instants on either side and ensure history sorts by UTC instant, not minutes.
    for (const [startMin, startsAt] of [
      [90, new Date("2024-03-10T06:30:00.000Z")], // 01:30 EST
      [210, new Date("2024-03-10T07:30:00.000Z")], // 03:30 EDT
    ] as const) {
      const dstAppointment = await testPrisma!.appointment.create({ data: {
        clientProfileId: client.id,
        professionalProfileId: professional.id,
        serviceId: service.id,
        date: new Date("2024-03-10T00:00:00.000Z"),
        startMin,
        endMin: startMin + 30,
        startsAt,
        endsAt: new Date(startsAt.getTime() + 30 * 60_000),
        status: "CANCELLED",
      } });
      appointmentIds.push(dstAppointment.id);
    }

    const upcomingAppointment = await testPrisma!.appointment.create({ data: {
      clientProfileId: client.id,
      professionalProfileId: professional.id,
      serviceId: service.id,
      date: new Date("2034-05-10T00:00:00.000Z"),
      startMin: 600,
      endMin: 630,
      startsAt: new Date("2034-05-10T16:00:00.000Z"),
      endsAt: new Date("2034-05-10T16:30:00.000Z"),
      status: "PENDING",
    } });
    appointmentIds.push(upcomingAppointment.id);
    upcomingAppointmentId = upcomingAppointment.id;

    const verifiedSnapshotAppointment = await testPrisma!.appointment.create({ data: {
      clientProfileId: client.id,
      professionalProfileId: professional.id,
      serviceId: service.id,
      date: new Date("2024-05-11T00:00:00.000Z"),
      startMin: 600,
      endMin: 630,
      startsAt: new Date("2024-05-11T16:00:00.000Z"),
      endsAt: new Date("2024-05-11T16:30:00.000Z"),
      status: "CANCELLED",
      snapshotStatus: "VERIFIED",
      tenantIdSnapshot: tenant.id,
      affiliationIdSnapshot: affiliation.id,
      serviceNameSnapshot: "Historical consultation",
      serviceDescriptionSnapshot: "Historical description",
      servicePriceSnapshot: 275.5,
      serviceCurrencySnapshot: "USD",
      serviceDurationMinSnapshot: 45,
      professionalNameSnapshot: "Former name",
      professionalLastNameSnapshot: "At booking",
    } });
    appointmentIds.push(verifiedSnapshotAppointment.id);
    verifiedSnapshotAppointmentId = verifiedSnapshotAppointment.id;

    const cancelledFutureAppointment = await testPrisma!.appointment.create({ data: {
      clientProfileId: client.id,
      professionalProfileId: professional.id,
      serviceId: service.id,
      date: new Date("2034-05-20T00:00:00.000Z"),
      startMin: 600,
      endMin: 630,
      startsAt: new Date("2034-05-20T16:00:00.000Z"),
      endsAt: new Date("2034-05-20T16:30:00.000Z"),
      status: "CANCELLED",
    } });
    appointmentIds.push(cancelledFutureAppointment.id);
    cancelledFutureAppointmentId = cancelledFutureAppointment.id;
  });

  afterAll(async () => {
    if (!testPrisma) return;
    if (connectedToGuardedTestDatabase) {
      if (appointmentIds.length) await testPrisma.appointment.deleteMany({ where: { id: { in: appointmentIds } } });
      if (guestId) await testPrisma.guestClient.delete({ where: { id: guestId } });
      await testPrisma.service.deleteMany({ where: { profile: { userId: professionalUserId } } });
      if (specialtyId) await testPrisma.specialty.delete({ where: { id: specialtyId } });
      if (affiliationId) await testPrisma.professionalTenantAffiliation.delete({ where: { id: affiliationId } });
      await testPrisma.professionalProfile.deleteMany({ where: { userId: professionalUserId } });
      await testPrisma.clientProfile.deleteMany({ where: { userId: clientUserId } });
      if (tenantId) await testPrisma.tenant.delete({ where: { id: tenantId } });
      if (userIds.length) await testPrisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
    await testPrisma.$disconnect();
  });

  it("keyset-pages equal instants stably across inserts and scopes/redacts history by actor", async () => {
    const initial = await repository.page({ userId: clientUserId, direction: "HISTORY", limit: 100 });
    expect(initial.items.some((item) => item.id === upcomingAppointmentId)).toBe(false);
    expect(initial.items.some((item) => item.id === cancelledFutureAppointmentId)).toBe(true);
    expect(initial.items.some((item) => item.id === appointmentIds[0])).toBe(true);
    const first = await repository.page({ userId: clientUserId, direction: "HISTORY", limit: 1 });
    expect(first.items).toHaveLength(1);
    expect(first.nextCursor).toBeTruthy();
    expect(first.items[0].client?.name).toBe("Read fixture client");
    expect(first.items[0].professional.user).not.toHaveProperty("email");
    expect(first.items[0].professional).not.toHaveProperty("phone");
    const tiedIds = initial.items.filter((item) => appointmentIds.slice(0, 3).includes(item.id)).map((item) => item.id);
    expect(tiedIds).toEqual([...appointmentIds.slice(0, 3)].reverse());

    const inserted = await testPrisma!.appointment.create({ data: {
      clientProfileId,
      professionalProfileId,
      serviceId,
      date: new Date("2034-05-21T00:00:00.000Z"),
      startMin: 600,
      endMin: 630,
      startsAt: new Date("2034-05-21T16:00:00.000Z"),
      endsAt: new Date("2034-05-21T16:30:00.000Z"),
      status: "CANCELLED",
      notes: "inserted after first keyset page",
    } });
    appointmentIds.push(inserted.id);

    const pagedIds = [first.items[0].id];
    let cursor = first.nextCursor;
    while (cursor) {
      const page = await repository.page({ userId: clientUserId, direction: "HISTORY", limit: 1, cursor });
      pagedIds.push(...page.items.map((item) => item.id));
      cursor = page.nextCursor;
    }
    expect(pagedIds).toEqual(initial.items.map((item) => item.id));
    expect(pagedIds).not.toContain(inserted.id);

    const clientGuestPage = await repository.page({ userId: clientUserId, direction: "HISTORY", limit: 100 });
    const fullLimit25 = await repository.page({ userId: clientUserId, direction: "HISTORY", limit: 25 });
    const fullLimit100 = await repository.page({ userId: clientUserId, direction: "HISTORY", limit: 100 });
    expect(fullLimit25.items.length).toBe(clientGuestPage.items.length);
    expect(fullLimit100.items.length).toBe(clientGuestPage.items.length);
    const verifiedSnapshot = clientGuestPage.items.find((item) => item.id === verifiedSnapshotAppointmentId);
    expect(verifiedSnapshot).toMatchObject({
      snapshotStatus: "VERIFIED",
      service: { name: "Historical consultation", price: "275.50", currency: "USD", valueSource: "HISTORICAL_SNAPSHOT" },
      professional: { name: "Former name", lastName: "At booking" },
    });
    const legacy = clientGuestPage.items.find((item) => item.id === appointmentIds[0]);
    expect(legacy).toMatchObject({ snapshotStatus: "LEGACY_UNVERIFIED", service: { valueSource: "CURRENT_REFERENCE" } });
    expect(clientGuestPage.items.some((item) => item.id === appointmentIds[3])).toBe(false);
    expect((await repository.page({ userId: otherTenantMemberUserId, direction: "HISTORY", limit: 100 })).items).toHaveLength(0);
    const dstAppointments = clientGuestPage.items.filter((item) => item.date === "2024-03-10T00:00:00.000Z");
    expect(dstAppointments.map((item) => item.startMin)).toEqual([210, 90]);
    await testPrisma!.professionalTenantAffiliation.update({ where: { id: affiliationId }, data: { status: "WITHDRAWN" } });
    const professionalPage = await repository.page({ userId: professionalUserId, direction: "HISTORY", limit: 100 });
    const privateClientDTO = professionalPage.items.find((item) => appointmentIds.slice(0, 3).includes(item.id));
    expect(privateClientDTO?.client).not.toHaveProperty("name");
    expect(privateClientDTO?.client?.user).not.toHaveProperty("email");
    const guestDTO = professionalPage.items.find((item) => item.id === appointmentIds[3]);
    expect(guestDTO?.client?.name).toBe("Private guest");
    expect(guestDTO?.client?.user).not.toHaveProperty("email");
  });

  it("serves the paginated HTTP contract only to the authenticated actor and rejects invalid limits", async () => {
    const tokenService = new JwtAccessTokenService();
    const token = tokenService.sign({ id: clientUserId, role: "CLIENT" });
    const unauthorized = await request(httpApp).get("/v2/history?limit=1");
    expect(unauthorized.status).toBe(401);
    const invalidLimit = await request(httpApp).get("/v2/history?limit=101").set("Authorization", `Bearer ${token}`);
    expect(invalidLimit.status).toBe(400);
    const invalidCursor = await request(httpApp).get("/v2/history?cursor=invalid").set("Authorization", `Bearer ${token}`);
    expect(invalidCursor.status).toBe(400);
    const response = await request(httpApp).get("/v2/history?limit=1").set("Authorization", `Bearer ${token}`);
    expect(response.status).toBe(200);
    expect(response.body.items).toHaveLength(1);
    expect(typeof response.body.nextCursor).toBe("string");
    const upcoming = await request(httpApp).get("/v2/upcoming?limit=25").set("Authorization", `Bearer ${token}`);
    expect(upcoming.status).toBe(200);
    expect(upcoming.body.items.map((item: { id: number }) => item.id)).toContain(upcomingAppointmentId);
  });
});
