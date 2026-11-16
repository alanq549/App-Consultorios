/// ARCHIVO: tests/scheduling/interclinic-overlap.integration.test.ts
/// Prueba de integración HTTP/DB real del ownership global de la agenda (Fase 6, Misión 2, D0-3).
///
/// Propósito: demostrar que, como la agenda es del perfil y su ocupación se evalúa globalmente,
/// **dos citas del mismo profesional en clínicas distintas no pueden solaparse**. La reserva
/// resuelve la oferta por afiliación del tenant seleccionado, pero el solapamiento se decide por
/// `professionalProfileId` (agenda global), sin importar la clínica de origen.
///
/// Se reservan dos citas del mismo profesional con servicios de afiliaciones distintas (tenant A y
/// tenant B) y horas de inicio diferentes que se solapan: la segunda debe rechazarse con 409.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import request from "supertest";
import prisma from "@/shared/database/prisma";
import app from "@/app";
import { JwtAccessTokenService } from "@/modules/identity/infrastructure/jwt-access-token-service";

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;

/// Encabezado de transporte del selector de tenant.
const TENANT_HEADER = "X-Tenant-ID";

const tokenService = new JwtAccessTokenService();

describe("Agenda global — solapamiento inter-clínica del mismo profesional (DB real)", () => {
  let tenantA: number;
  let tenantB: number;
  let specialtyId: number;
  let profileId: number;
  let serviceA: number;
  let serviceB: number;
  let clientToken: string;
  let futureDate: string;

  const userIds: number[] = [];
  const affiliationIds: number[] = [];
  const serviceIds: number[] = [];

  beforeAll(async () => {
    tenantA = (
      await prisma.tenant.create({
        data: { name: `Overlap Tenant A ${suffix}`, slug: `overlap-a-${suffix}` },
        select: { id: true },
      })
    ).id;
    tenantB = (
      await prisma.tenant.create({
        data: { name: `Overlap Tenant B ${suffix}`, slug: `overlap-b-${suffix}` },
        select: { id: true },
      })
    ).id;

    specialtyId = (
      await prisma.specialty.create({
        data: { name: `Especialidad overlap ${suffix}` },
        select: { id: true },
      })
    ).id;

    // Profesional único, afiliado ACTIVE a AMBAS clínicas, con su agenda global (todos los días).
    const professional = await prisma.user.create({
      data: {
        email: `overlap-prof-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "PROFESSIONAL",
      },
      select: { id: true },
    });
    userIds.push(professional.id);

    const profile = await prisma.professionalProfile.create({
      data: {
        userId: professional.id,
        name: "Profesional overlap",
        description: "Biografía de prueba",
        // D0-1: UTC sin transiciones DST; el instante autoritativo coincide con el mapping legacy.
        timeZone: "UTC",
      },
      select: { id: true },
    });
    profileId = profile.id;

    const affiliationA = await prisma.professionalTenantAffiliation.create({
      data: {
        professionalProfileId: profileId,
        tenantId: tenantA,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    const affiliationB = await prisma.professionalTenantAffiliation.create({
      data: {
        professionalProfileId: profileId,
        tenantId: tenantB,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    affiliationIds.push(affiliationA.id, affiliationB.id);

    // Agenda global única del profesional: 08:00–18:00 todos los días.
    await prisma.schedule.createMany({
      data: [1, 2, 3, 4, 5, 6, 7].map((dayOfWeek) => ({
        profileId,
        dayOfWeek,
        startMin: 480,
        endMin: 1080,
      })),
    });

    // Una oferta por clínica, ligada a la afiliación de su tenant (D3).
    async function createService(
      affiliationId: number,
      name: string,
    ): Promise<number> {
      const service = await prisma.service.create({
        data: {
          name,
          description: "Servicio de prueba",
          durationMin: 30,
          price: 250,
          profileId,
          affiliationId,
          specialtyId,
        },
        select: { id: true },
      });
      serviceIds.push(service.id);
      return service.id;
    }

    serviceA = await createService(affiliationA.id, `Servicio A ${suffix}`);
    serviceB = await createService(affiliationB.id, `Servicio B ${suffix}`);

    // Cliente global (ClientProfile no pertenece a un tenant).
    const clientUser = await prisma.user.create({
      data: {
        email: `overlap-cliente-${suffix}@test.invalid`,
        password: "test-password-hash",
        role: "CLIENT",
      },
      select: { id: true },
    });
    userIds.push(clientUser.id);
    await prisma.clientProfile.create({
      data: { userId: clientUser.id, name: "Cliente de prueba" },
    });
    clientToken = tokenService.sign({ id: clientUser.id, role: "CLIENT" });

    futureDate = new Date(Date.now() + 14 * 24 * 60 * 60 * 1000)
      .toISOString()
      .slice(0, 10);
  });

  afterAll(async () => {
    await prisma.appointment.deleteMany({
      where: { professionalProfileId: profileId },
    });

    if (serviceIds.length > 0) {
      await prisma.service.deleteMany({ where: { id: { in: serviceIds } } });
    }
    if (affiliationIds.length > 0) {
      await prisma.professionalTenantAffiliation.deleteMany({
        where: { id: { in: affiliationIds } },
      });
    }
    await prisma.schedule.deleteMany({ where: { profileId } });
    await prisma.professionalProfile.deleteMany({ where: { id: profileId } });

    if (userIds.length > 0) {
      await prisma.clientProfile.deleteMany({
        where: { userId: { in: userIds } },
      });
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }

    await prisma.specialty.deleteMany({ where: { id: specialtyId } });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantA, tenantB] } },
    });
  });

  it("rechaza con 409 una reserva en otra clínica que solapa la cita del mismo profesional", async () => {
    // Primera reserva: clínica A, 10:00 (600) — dura 30 min (600–630).
    const first = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantA))
      .send({
        professionalProfileId: profileId,
        serviceId: serviceA,
        date: futureDate,
        startMin: 600,
      });

    expect(first.status).toBe(201);

    // Segunda reserva: clínica B, 10:15 (615) — distinto inicio, pero solapa 615–645 con la anterior.
    // El solapamiento se decide por `professionalProfileId` (agenda global), no por el tenant de la
    // oferta, de modo que la segunda debe rechazarse aunque provenga de otra clínica.
    const second = await request(app)
      .post("/api/appointments/create")
      .set("Authorization", `Bearer ${clientToken}`)
      .set(TENANT_HEADER, String(tenantB))
      .send({
        professionalProfileId: profileId,
        serviceId: serviceB,
        date: futureDate,
        startMin: 615,
      });

    expect(second.status).toBe(409);

    // Sólo quedó persistida la primera cita: no se creó una cita solapada en la otra clínica.
    const count = await prisma.appointment.count({
      where: { professionalProfileId: profileId },
    });
    expect(count).toBe(1);
  });
});
