import { afterAll, beforeAll, describe, expect, it } from "vitest";
import crypto from "node:crypto";
import { PrismaClient } from "@prisma/client";
import { PrismaBookingHoldRepository } from "@/modules/payments/infrastructure/prisma/prisma-booking-hold-repository";
import { PrismaBookingHoldSlotValidator } from "@/modules/payments/infrastructure/prisma/prisma-booking-hold-slot-validator";
import { PrismaPaymentUnitOfWork } from "@/modules/payments/infrastructure/prisma/prisma-payment-unit-of-work";
import { processBookingHoldExpirationsBatch } from "@/modules/payments/booking-hold.worker";
import { CreateBookingHoldUseCase } from "@/modules/payments/application/use-cases/create-booking-hold.use-case";
import { PrismaBookingHoldSlotLock } from "@/modules/payments/infrastructure/prisma/prisma-booking-hold-slot-lock";
import type { PaymentProviderPort } from "@/modules/payments/application/ports/payment-provider.port";
import { BookingHold } from "@/modules/payments/domain/booking-hold";
import { BookingHoldSlotOccupiedError, PaymentDomainError } from "@/modules/payments/domain/payment-errors";
import { assertIsolatedPostgresTestTarget } from "../support/postgres-test-database-guard";

const testUrl = process.env.TEST_DATABASE_URL_PSG;
const isIntegrationRun = process.env.RUN_POSTGRES_INTEGRATION === "1" && !!testUrl;

describe.skipIf(!isIntegrationRun)(
  "BookingHold PostgreSQL Integration & Exclusion",
  () => {
    let testPrisma: PrismaClient;
    let holdRepository: PrismaBookingHoldRepository;
    let slotValidator: PrismaBookingHoldSlotValidator;
    let unitOfWork: PrismaPaymentUnitOfWork;

    let fixtureProfileId: number;
    let fixtureServiceId: number;
    const createdHoldIds: string[] = [];

    beforeAll(async () => {
      assertIsolatedPostgresTestTarget({
        url: testUrl!,
        expectedHost: process.env.TEST_DATABASE_HOST,
        applicationHost: process.env.APP_DATABASE_HOST_FOR_TEST_GUARD,
      });

      testPrisma = new PrismaClient({ datasources: { db: { url: testUrl } } });
      holdRepository = new PrismaBookingHoldRepository();
      slotValidator = new PrismaBookingHoldSlotValidator();
      unitOfWork = new PrismaPaymentUnitOfWork(testPrisma);

      const suffix = crypto.randomUUID();
      const user = await testPrisma.user.create({
        data: {
          email: `booking-hold-owner-${suffix}@test.invalid`,
          password: "test",
          role: "PROFESSIONAL",
        },
      });

      const profile = await testPrisma.professionalProfile.create({
        data: {
          userId: user.id,
          name: "Dr. Concurrency Fixture",
          description: "Integration test fixture profile",
        },
      });
      fixtureProfileId = profile.id;

      const specialty = await testPrisma.specialty.create({
        data: { name: `Hold Spec ${suffix}` },
      });

      const service = await testPrisma.service.create({
        data: {
          name: "Consulta Fixture",
          description: "Integration test fixture",
          durationMin: 30,
          price: 500.0,
          profileId: profile.id,
          specialtyId: specialty.id,
        },
      });
      fixtureServiceId = service.id;
    });

    afterAll(async () => {
      if (testPrisma) {
        for (const id of createdHoldIds) {
          await testPrisma.bookingHold.deleteMany({ where: { id } });
        }
        await testPrisma.$disconnect();
      }
    });

    it("persiste un BookingHold y lo recupera por ID", async () => {
      const holdId = crypto.randomUUID();
      createdHoldIds.push(holdId);

      const baseTime = new Date("2032-01-01T10:00:00.000Z");
      const hold = BookingHold.create({
        id: holdId,
        slot: {
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          civilDate: "2032-01-01",
          appointmentDate: new Date("2032-01-01T00:00:00.000Z"),
          startMin: 600,
          endMin: 630,
          timeZone: "America/Mexico_City",
          startsAt: new Date("2032-01-01T16:00:00.000Z"),
          endsAt: new Date("2032-01-01T16:30:00.000Z"),
        },
        commercialSnapshot: {
          serviceName: "Consulta General",
          serviceDescription: "Desc",
          price: "500.00",
          currency: "MXN",
          durationMin: 30,
          snapshotStatus: "VERIFIED",
        },
        payeeScope: "PROFESSIONAL",
        payeeId: fixtureProfileId,
        collectionPolicy: {
          policyType: "PROFESSIONAL_COLLECTS",
          precedence: "OFFERING",
          policyVersion: 1,
          collectionAccountId: "coll-acc-prof-01",
          effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
        },
        now: baseTime,
      });

      await holdRepository.saveHold(hold);

      const retrieved = await holdRepository.findHoldById(holdId);
      expect(retrieved).not.toBeNull();
      expect(retrieved?.id).toBe(holdId);
      expect(retrieved?.status).toBe("HELD");
      expect(retrieved?.version).toBe(1);
    });

    it("updateHoldStatusWithCas actualiza atómicamente y crea registro en BookingHoldTransition", async () => {
      const holdId = crypto.randomUUID();
      createdHoldIds.push(holdId);

      const hold = BookingHold.create({
        id: holdId,
        slot: {
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          civilDate: "2032-01-02",
          appointmentDate: new Date("2032-01-02T00:00:00.000Z"),
          startMin: 600,
          endMin: 630,
          timeZone: "America/Mexico_City",
          startsAt: new Date("2032-01-02T16:00:00.000Z"),
          endsAt: new Date("2032-01-02T16:30:00.000Z"),
        },
        commercialSnapshot: {
          serviceName: "Consulta",
          serviceDescription: "Desc",
          price: "500.00",
          currency: "MXN",
          durationMin: 30,
          snapshotStatus: "VERIFIED",
        },
        payeeScope: "PROFESSIONAL",
        payeeId: fixtureProfileId,
        collectionPolicy: {
          policyType: "PROFESSIONAL_COLLECTS",
          precedence: "OFFERING",
          policyVersion: 1,
          collectionAccountId: "coll-acc-prof-01",
          effectiveFrom: new Date("2026-01-01T00:00:00.000Z"),
        },
      });

      await holdRepository.saveHold(hold);

      // 1. CAS exitoso de HELD a EXPIRY_PENDING
      const casSuccess = await holdRepository.updateHoldStatusWithCas({
        holdId,
        expectedStatus: "HELD",
        expectedVersion: 1,
        newStatus: "EXPIRY_PENDING",
        commandId: "cmd-cas-postgres-1",
        reasonCode: "GRACE_PERIOD",
      });

      expect(casSuccess).toBe(true);

      const updated = await holdRepository.findHoldById(holdId);
      expect(updated?.status).toBe("EXPIRY_PENDING");
      expect(updated?.version).toBe(2);

      // Verificar que se haya registrado la auditoría
      const transitions = await testPrisma.bookingHoldTransition.findMany({
        where: { holdId },
      });
      expect(transitions.length).toBe(1);
      expect(transitions[0].fromStatus).toBe("HELD");
      expect(transitions[0].toStatus).toBe("EXPIRY_PENDING");

      // 2. CAS fallido por version mismatch
      const casFailVersion = await holdRepository.updateHoldStatusWithCas({
        holdId,
        expectedStatus: "EXPIRY_PENDING",
        expectedVersion: 1, // Ya está en versión 2
        newStatus: "EXPIRED",
        commandId: "cmd-cas-fail",
        reasonCode: "EXPIRED",
      });
      expect(casFailVersion).toBe(false);

      // 3. CAS fallido por status mismatch
      const casFailStatus = await holdRepository.updateHoldStatusWithCas({
        holdId,
        expectedStatus: "HELD", // Ya está en EXPIRY_PENDING
        expectedVersion: 2,
        newStatus: "EXPIRED",
        commandId: "cmd-cas-fail",
        reasonCode: "EXPIRED",
      });
      expect(casFailStatus).toBe(false);
    });

    it("PrismaBookingHoldSlotValidator rechaza el slot si colisiona con una cita activa de PostgreSQL", async () => {
      // Sembrar un guest y una cita real en PostgreSQL cumpliendo Appointment_participant_xor_check
      const guest = await testPrisma.guestClient.create({
        data: { name: "Guest Appointment Fixture" },
      });
      const appointment = await testPrisma.appointment.create({
        data: {
          guestId: guest.id,
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          date: new Date("2032-01-03T00:00:00.000Z"),
          startMin: 600,
          endMin: 630,
          timeZone: "America/Mexico_City",
          startsAt: new Date("2032-01-03T16:00:00.000Z"),
          endsAt: new Date("2032-01-03T16:30:00.000Z"),
          status: "PENDING",
        },
      });

      // Validar un hold que se solapa exactamente con la cita
      await expect(
        unitOfWork.runInTransaction(async (tx) => {
          await slotValidator.validateSlot(
            {
              professionalProfileId: fixtureProfileId,
              serviceId: fixtureServiceId,
              civilDate: "2032-01-03",
              appointmentDate: new Date("2032-01-03T00:00:00.000Z"),
              startMin: 600,
              endMin: 630,
              timeZone: "America/Mexico_City",
              startsAt: new Date("2032-01-03T16:00:00.000Z"),
              endsAt: new Date("2032-01-03T16:30:00.000Z"),
            },
            tx,
          );
        }),
      ).rejects.toThrow(BookingHoldSlotOccupiedError);

      await testPrisma.appointment.delete({ where: { id: appointment.id } });
    });

    it("Garantía GiST de PostgreSQL: dos holds activos solapados fallan a nivel base de datos", async () => {
      const holdId1 = crypto.randomUUID();
      const holdId2 = crypto.randomUUID();
      createdHoldIds.push(holdId1, holdId2);

      const startsAt = new Date("2032-01-04T16:00:00.000Z");
      const endsAt = new Date("2032-01-04T16:30:00.000Z");

      // Insertar primer hold directo en DB
      await testPrisma.bookingHold.create({
        data: {
          id: holdId1,
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          civilDate: "2032-01-04",
          appointmentDate: new Date("2032-01-04T00:00:00.000Z"),
          startMin: 600,
          endMin: 630,
          timeZone: "America/Mexico_City",
          startsAt,
          endsAt,
          serviceNameSnapshot: "S1",
          serviceDescriptionSnapshot: "D1",
          servicePriceSnapshot: 500,
          serviceCurrencySnapshot: "MXN",
          serviceDurationMinSnapshot: 30,
          payeeScope: "PROFESSIONAL",
          payeeId: fixtureProfileId,
          collectionPolicyType: "PROFESSIONAL_COLLECTS",
          collectionPolicyPrecedence: "OFFERING",
          collectionPolicyVersion: 1,
          collectionAccountId: "acc-1",
          collectionEffectiveFrom: new Date(),
          status: "HELD",
          heldExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
          expiryPendingUntil: new Date(Date.now() + 25 * 60 * 1000),
        },
      });

      // Intentar insertar segundo hold solapado en PostgreSQL:
      // Debe violar BookingHold_no_overlap_per_professional (SQLSTATE 23P01)
      await expect(
        testPrisma.bookingHold.create({
          data: {
            id: holdId2,
            professionalProfileId: fixtureProfileId,
            serviceId: fixtureServiceId,
            civilDate: "2032-01-04",
            appointmentDate: new Date("2032-01-04T00:00:00.000Z"),
            startMin: 615,
            endMin: 645,
            timeZone: "America/Mexico_City",
            startsAt: new Date("2032-01-04T16:15:00.000Z"), // Solapado con el anterior
            endsAt: new Date("2032-01-04T16:45:00.000Z"),
            serviceNameSnapshot: "S2",
            serviceDescriptionSnapshot: "D2",
            servicePriceSnapshot: 500,
            serviceCurrencySnapshot: "MXN",
            serviceDurationMinSnapshot: 30,
            payeeScope: "PROFESSIONAL",
            payeeId: fixtureProfileId,
            collectionPolicyType: "PROFESSIONAL_COLLECTS",
            collectionPolicyPrecedence: "OFFERING",
            collectionPolicyVersion: 1,
            collectionAccountId: "acc-1",
            collectionEffectiveFrom: new Date(),
            status: "HELD",
            heldExpiresAt: new Date(Date.now() + 10 * 60 * 1000),
            expiryPendingUntil: new Date(Date.now() + 25 * 60 * 1000),
          },
        }),
      ).rejects.toThrow();
    });

    it("processBookingHoldExpirationsBatch procesa y expira holds vencidos en PostgreSQL", async () => {
      const holdId = crypto.randomUUID();
      createdHoldIds.push(holdId);

      const pastTime = new Date(Date.now() - 30 * 60 * 1000); // 30 min en el pasado

      await testPrisma.bookingHold.create({
        data: {
          id: holdId,
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          civilDate: "2032-01-05",
          appointmentDate: new Date("2032-01-05T00:00:00.000Z"),
          startMin: 600,
          endMin: 630,
          timeZone: "America/Mexico_City",
          startsAt: new Date("2032-01-05T16:00:00.000Z"),
          endsAt: new Date("2032-01-05T16:30:00.000Z"),
          serviceNameSnapshot: "S3",
          serviceDescriptionSnapshot: "D3",
          servicePriceSnapshot: 500,
          serviceCurrencySnapshot: "MXN",
          serviceDurationMinSnapshot: 30,
          payeeScope: "PROFESSIONAL",
          payeeId: fixtureProfileId,
          collectionPolicyType: "PROFESSIONAL_COLLECTS",
          collectionPolicyPrecedence: "OFFERING",
          collectionPolicyVersion: 1,
          collectionAccountId: "acc-1",
          collectionEffectiveFrom: new Date(),
          status: "EXPIRY_PENDING",
          heldExpiresAt: new Date(pastTime.getTime() + 10 * 60 * 1000),
          expiryPendingUntil: new Date(pastTime.getTime() + 25 * 60 * 1000), // Vencida
        },
      });

      const batchResult = await processBookingHoldExpirationsBatch(10, testPrisma, new Date());
      expect(batchResult.released).toBeGreaterThanOrEqual(1);

      const postHold = await testPrisma.bookingHold.findUnique({ where: { id: holdId } });
      expect(postHold?.status).toBe("EXPIRED");
      expect(postHold?.releasedAt).not.toBeNull();
    });

    it("recupera colisión concurrente P2002 de idempotencia en PostgreSQL real", async () => {
      const slotLock = new PrismaBookingHoldSlotLock();
      const useCase = new CreateBookingHoldUseCase(
        slotLock,
        {
          getBookableService: async () => ({
            id: fixtureServiceId,
            professionalProfileId: fixtureProfileId,
            affiliationId: 1,
            name: "Servicio Concurrente",
            description: "Test",
            durationMin: 30,
            price: "500.00",
            currency: "MXN",
            specialtyId: 1,
          }),
        },
        { getTimeZone: async () => "America/Mexico_City" },
        { validateSlot: async () => undefined },
        holdRepository,
        unitOfWork,
      );

      const idempotencyKey = `pg-concurrent-${crypto.randomUUID()}`;
      const [h1, h2] = await Promise.all([
        useCase.execute({
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          date: "2033-05-10",
          startMin: 600,
          tenantId: 999,
          idempotencyKey,
        }),
        useCase.execute({
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          date: "2033-05-10",
          startMin: 600,
          tenantId: 999,
          idempotencyKey,
        }),
      ]);

      createdHoldIds.push(h1.id);
      expect(h1.id).toBe(h2.id);
    });

    it("CreateBookingHoldUseCase rechaza colisión concurrente con la misma clave si los parámetros difieren", async () => {
      const slotLock = new PrismaBookingHoldSlotLock();
      const useCase = new CreateBookingHoldUseCase(
        slotLock,
        {
          getBookableService: async () => ({
            id: fixtureServiceId,
            professionalProfileId: fixtureProfileId,
            affiliationId: 1,
            name: "Servicio Concurrente Diff",
            description: "Test",
            durationMin: 30,
            price: "500.00",
            currency: "MXN",
            specialtyId: 1,
          }),
        },
        { getTimeZone: async () => "America/Mexico_City" },
        { validateSlot: async () => undefined },
        holdRepository,
        unitOfWork,
      );

      const diffKey = `pg-concurrent-diff-${crypto.randomUUID()}`;
      const [res1, res2] = await Promise.allSettled([
        useCase.execute({
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          date: "2033-05-15",
          startMin: 600,
          tenantId: 999,
          idempotencyKey: diffKey,
        }),
        useCase.execute({
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          date: "2033-05-15",
          startMin: 615, // Se solapa en horario pero difiere en parámetros
          tenantId: 999,
          idempotencyKey: diffKey,
        }),
      ]);

      const fulfilled = [res1, res2].filter((r) => r.status === "fulfilled");
      const rejected = [res1, res2].filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      if (fulfilled[0].status === "fulfilled") {
        createdHoldIds.push(fulfilled[0].value.id);
      }
      if (rejected[0].status === "rejected") {
        expect(rejected[0].reason).toBeInstanceOf(PaymentDomainError);
        expect(rejected[0].reason.message).toContain("parámetros de reserva diferentes");
      }
    });

    it("CreateBookingHoldUseCase rechaza reuso concurrente de clave con distinto guest para el mismo slot", async () => {
      const slotLock = new PrismaBookingHoldSlotLock();
      const useCase = new CreateBookingHoldUseCase(
        slotLock,
        {
          getBookableService: async () => ({
            id: fixtureServiceId,
            professionalProfileId: fixtureProfileId,
            affiliationId: 1,
            name: "Servicio Concurrente Guest Diff",
            description: "Test",
            durationMin: 30,
            price: "500.00",
            currency: "MXN",
            specialtyId: 1,
          }),
        },
        { getTimeZone: async () => "America/Mexico_City" },
        { validateSlot: async () => undefined },
        holdRepository,
        unitOfWork,
      );

      const diffGuestKey = `pg-concurrent-guest-${crypto.randomUUID()}`;
      const [res1, res2] = await Promise.allSettled([
        useCase.execute({
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          date: "2033-05-20",
          startMin: 600,
          tenantId: 999,
          idempotencyKey: diffGuestKey,
          guestIdentity: { name: "Guest Original", email: "original@test.invalid" },
        }),
        useCase.execute({
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          date: "2033-05-20",
          startMin: 600,
          tenantId: 999,
          idempotencyKey: diffGuestKey,
          guestIdentity: { name: "Guest Impostor", email: "impostor@test.invalid" },
        }),
      ]);

      const fulfilled = [res1, res2].filter((r) => r.status === "fulfilled");
      const rejected = [res1, res2].filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      if (fulfilled[0].status === "fulfilled") {
        createdHoldIds.push(fulfilled[0].value.id);
      }
      if (rejected[0].status === "rejected") {
        expect(rejected[0].reason).toBeInstanceOf(PaymentDomainError);
        expect(rejected[0].reason.message).toContain("parámetros de reserva diferentes");
      }
    });

    it("processBookingHoldExpirationsBatch consulta providerPort y consume hold si el pago fue APPROVED dentro de ventana", async () => {
      const holdId = crypto.randomUUID();
      const providerPaymentId = `mp-pay-approved-${crypto.randomUUID()}`;
      createdHoldIds.push(holdId);

      const now = new Date();
      const createdAt = new Date(now.getTime() - 12 * 60 * 1000); // hace 12 min (TTL 10m vencido, gracia 15m vigente)
      const heldExpiresAt = new Date(createdAt.getTime() + 10 * 60 * 1000);
      const expiryPendingUntil = new Date(heldExpiresAt.getTime() + 15 * 60 * 1000);
      const approvedAt = new Date(createdAt.getTime() + 5 * 60 * 1000); // aprobado a los 5 min (< heldExpiresAt)

      await testPrisma.bookingHold.create({
        data: {
          id: holdId,
          professionalProfileId: fixtureProfileId,
          serviceId: fixtureServiceId,
          civilDate: "2033-06-15",
          appointmentDate: new Date("2033-06-15T00:00:00.000Z"),
          startMin: 700,
          endMin: 730,
          timeZone: "America/Mexico_City",
          startsAt: new Date("2033-06-15T17:40:00.000Z"),
          endsAt: new Date("2033-06-15T18:10:00.000Z"),
          serviceNameSnapshot: "S4",
          serviceDescriptionSnapshot: "D4",
          servicePriceSnapshot: 500,
          serviceCurrencySnapshot: "MXN",
          serviceDurationMinSnapshot: 30,
          professionalNameSnapshot: "Dr. Test",
          professionalLastNameSnapshot: "Demo",
          guestName: "Guest Test",
          guestEmail: "guest@test.invalid",
          tenantId: 1,
          affiliationId: 1,
          payeeScope: "TENANT",
          payeeId: 1,
          collectionPolicyType: "TENANT_COLLECTS",
          collectionPolicyPrecedence: "TENANT",
          collectionPolicyVersion: 1,
          collectionAccountId: "mp-merchant-1",
          collectionEffectiveFrom: createdAt,
          status: "HELD",
          heldExpiresAt,
          expiryPendingUntil,
        },
      });

      const intent = await testPrisma.paymentIntent.create({
        data: {
          bookingHoldId: holdId,
          tenantId: 1,
          payeeScope: "TENANT",
          payeeId: 1,
          amount: 500,
          currency: "MXN",
        },
      });

      await testPrisma.paymentAttempt.create({
        data: {
          paymentIntentId: intent.id,
          provider: "MERCADO_PAGO",
          providerPaymentId,
          status: "PENDING",
        },
      });

      const providerMock: PaymentProviderPort = {
        createCheckout: async () => ({ status: "OUTCOME_UNKNOWN", message: "unused" }),
        cancelCheckout: async () => ({ status: "OUTCOME_UNKNOWN", message: "unused" }),
        getPayment: async () => ({
          providerPaymentId,
          status: "APPROVED",
          amount: "500.00",
          currency: "MXN",
          approvedAt,
          externalReference: holdId,
          merchantId: "mp-merchant-1",
          rawPayloadHash: "hash-123",
        }),
      };

      const result = await processBookingHoldExpirationsBatch(10, testPrisma, now, providerMock);
      expect(result.consumed).toBeGreaterThanOrEqual(1);

      const postHold = await testPrisma.bookingHold.findUnique({ where: { id: holdId } });
      expect(postHold?.status).toBe("CONSUMED");
      expect(postHold?.consumedAt).not.toBeNull();
      // PII limpiado a nivel PostgreSQL real tras consumirse el hold
      expect(postHold?.guestName).toBeNull();
      expect(postHold?.guestEmail).toBeNull();
      expect(postHold?.guestPhone).toBeNull();

      const postIntent = await testPrisma.paymentIntent.findUnique({
        where: { bookingHoldId: holdId },
      });
      expect(postIntent?.appointmentId).not.toBeNull();
      expect(postIntent?.eligibilityStatus).toBe("RESOLVED");

      const createdAppointment = await testPrisma.appointment.findUnique({
        where: { id: postIntent!.appointmentId! },
      });
      expect(createdAppointment?.status).toBe("CONFIRMED");
      expect(createdAppointment?.payment).toBe("CONFIRMED");
      expect(createdAppointment?.serviceNameSnapshot).toBe("S4");
      expect(createdAppointment?.professionalNameSnapshot).toBe("Dr. Test");
      expect(createdAppointment?.professionalLastNameSnapshot).toBe("Demo");
      expect(createdAppointment?.guestId).not.toBeNull();

      // Elegibilidad de retención registrada para el GuestClient creado
      const retention = await testPrisma.guestRetention.findUnique({
        where: { guestId: createdAppointment!.guestId! },
      });
      expect(retention).not.toBeNull();
      expect(retention?.status).toBe("PENDING");
      expect(retention?.eligibleAt).not.toBeNull();

      // Verificar invariante P2 en PostgreSQL: registrar una cita anterior no adelanta eligibleAt
      const { PrismaGuestRetentionRegistrar } = await import(
        "@/modules/payments/infrastructure/prisma/prisma-guest-retention-registrar"
      );
      const { createPrismaTransactionContext } = await import(
        "@/shared/database/prisma-transaction-context"
      );
      const originalEligibleAt = retention!.eligibleAt!;
      const registrar = new PrismaGuestRetentionRegistrar();
      const earlierDate = new Date(createdAppointment!.endsAt!.getTime() - 30 * 24 * 60 * 60 * 1000);
      await registrar.registerEligibility(
        createdAppointment!.guestId!,
        earlierDate,
        createPrismaTransactionContext(testPrisma as any),
      );
      const afterEarlier = await testPrisma.guestRetention.findUnique({
        where: { guestId: createdAppointment!.guestId! },
      });
      expect(afterEarlier?.eligibleAt?.toISOString()).toBe(originalEligibleAt.toISOString());
    });

    it("PrismaGuestRetentionRegistrar es atómico bajo concurrencia y preserva el máximo", async () => {
      const { PrismaGuestRetentionRegistrar } = await import(
        "@/modules/payments/infrastructure/prisma/prisma-guest-retention-registrar"
      );
      const { createPrismaTransactionContext } = await import(
        "@/shared/database/prisma-transaction-context"
      );
      const { calculateGuestEligibility } = await import(
        "@/shared/retention/guest-retention-calculator"
      );

      const guest = await testPrisma.guestClient.create({
        data: { name: "Guest Concurrent Retention" },
      });

      const registrar = new PrismaGuestRetentionRegistrar();
      const baseDate = new Date("2026-06-01T12:00:00.000Z");

      // 5 llamadas concurrentes con distintas fechas
      const dates = [
        new Date(baseDate.getTime() + 10 * 24 * 60 * 60 * 1000),
        new Date(baseDate.getTime() + 50 * 24 * 60 * 60 * 1000),
        new Date(baseDate.getTime() + 120 * 24 * 60 * 60 * 1000), // Fecha mayor
        new Date(baseDate.getTime() + 30 * 24 * 60 * 60 * 1000),
        new Date(baseDate.getTime() + 5 * 24 * 60 * 60 * 1000),
      ];

      // Ejecución simultánea en paralelo sin colisiones únicas ni adelantos
      await Promise.all(
        dates.map((d) =>
          registrar.registerEligibility(
            guest.id,
            d,
            createPrismaTransactionContext(testPrisma as any),
          ),
        ),
      );

      const savedRetention = await testPrisma.guestRetention.findUnique({
        where: { guestId: guest.id },
      });
      expect(savedRetention).not.toBeNull();
      // Debe preservar exactamente el máximo
      const expectedMax = calculateGuestEligibility(dates[2]);
      expect(savedRetention?.eligibleAt?.toISOString()).toBe(expectedMax.toISOString());
    });
  },
);
