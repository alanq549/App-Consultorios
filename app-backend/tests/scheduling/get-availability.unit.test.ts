/// ARCHIVO: tests/scheduling/get-availability.unit.test.ts
/// Pruebas unitarias del caso de uso `GetAvailabilityUseCase` (Fase 6, Misión 4 — D0-1/D0-3/D0-4/D0-7).
///
/// Los puertos se sustituyen por dobles para fijar de forma determinista: la visibilidad por tenant
/// (oferta reservable o 404 uniforme), el fallo explícito sin zona horaria, el filtro por día ISO
/// (domingo), la exclusión de inicios ya transcurridos "hoy", la ventana de lectura de citas de
/// ±1 día, la ocupación por instantes reales, el uso de la duración de la oferta y el fallo cerrado
/// ante citas no datables (P2).

import { describe, it, expect } from "vitest";
import {
  GetAvailabilityUseCase,
  AvailabilityTimeZoneUnavailableError,
  AvailabilityUnresolvedAppointmentError,
  type ActiveAppointmentReader,
  type ActiveAppointmentView,
  type AvailabilitySlot,
  type ProfessionalTimeZoneReader,
  type ScheduleReader,
  type WeeklyScheduleBlock,
} from "@/modules/scheduling";
import type { BookableService, CatalogReader } from "@/modules/catalog";
import type { CivilDate } from "@/shared/time/zoned-datetime";

const PROFILE_ID = 11;
const TENANT_ID = 5;
const SERVICE_ID = 7;
const TZ_UTC = "UTC";
/// Domingo (ISO 7) de referencia (`2026-11-15`): permite probar el filtro por día de la semana.
const SUNDAY: CivilDate = { year: 2026, month: 11, day: 15 };
/// Reloj inyectado por defecto, muy anterior a `SUNDAY`: no hay citas "hoy" ni filtro de pasado.
const FAR_PAST = (): Date => new Date(Date.UTC(2026, 0, 1));

function bookableService(durationMin: number): BookableService {
  return {
    id: SERVICE_ID,
    professionalProfileId: PROFILE_ID,
    affiliationId: 3,
    name: "Consulta",
    description: "Descripción de prueba",
    durationMin,
    price: "250.00",
    currency: "MXN",
    specialtyId: 2,
  };
}

function block(
  dayOfWeek: number,
  startMin: number,
  endMin: number,
): WeeklyScheduleBlock {
  return {
    id: dayOfWeek,
    profileId: PROFILE_ID,
    dayOfWeek,
    startMin,
    endMin,
    isActive: true,
    createdAt: new Date(0),
    updatedAt: new Date(0),
  };
}

/// Fila de cita ocupante. Por defecto canónica (medianoche UTC) sin instantes → datable por el
/// mapping legacy aprobado (D0-1).
function occupiedRow(
  overrides: Partial<ActiveAppointmentView> = {},
): ActiveAppointmentView {
  return {
    id: 1,
    date: new Date(Date.UTC(2026, 10, 15)),
    startMin: 570,
    endMin: 600,
    startsAt: null,
    endsAt: null,
    timeZone: TZ_UTC,
    ...overrides,
  };
}

class FakeCatalogReader implements CatalogReader {
  public result: BookableService | null = null;
  public readonly calls: {
    serviceId: number;
    professionalId: number;
    tenantId: number;
  }[] = [];

  async getBookableService(
    serviceId: number,
    professionalId: number,
    tenantId: number,
  ): Promise<BookableService | null> {
    this.calls.push({ serviceId, professionalId, tenantId });
    return this.result;
  }
}

class FakeTimeZoneReader implements ProfessionalTimeZoneReader {
  public zone: string | null = TZ_UTC;

  async findTimeZone(): Promise<string | null> {
    return this.zone;
  }
}

class FakeScheduleReader implements ScheduleReader {
  public blocks: WeeklyScheduleBlock[] = [];

  async listActiveBlocks(): Promise<WeeklyScheduleBlock[]> {
    return this.blocks;
  }
}

class FakeActiveAppointmentReader implements ActiveAppointmentReader {
  public rows: ActiveAppointmentView[] = [];
  public readonly windows: { from: Date; to: Date }[] = [];

  async listFutureActiveByProfile(): Promise<ActiveAppointmentView[]> {
    return [];
  }

  async listOccupiedByProfileWindow(
    _profileId: number,
    from: Date,
    to: Date,
  ): Promise<ActiveAppointmentView[]> {
    this.windows.push({ from, to });
    return this.rows;
  }
}

function buildUseCase(now: () => Date = FAR_PAST) {
  const catalogReader = new FakeCatalogReader();
  const timeZones = new FakeTimeZoneReader();
  const schedules = new FakeScheduleReader();
  const appointments = new FakeActiveAppointmentReader();
  const useCase = new GetAvailabilityUseCase({
    catalogReader,
    timeZones,
    schedules,
    appointments,
    now,
  });
  return { useCase, catalogReader, timeZones, schedules, appointments };
}

type Context = ReturnType<typeof buildUseCase>;

function run(ctx: Context, civil: CivilDate = SUNDAY): Promise<AvailabilitySlot[] | null> {
  return ctx.useCase.execute({
    professionalProfileId: PROFILE_ID,
    serviceId: SERVICE_ID,
    tenantId: TENANT_ID,
    civil,
  });
}

describe("GetAvailabilityUseCase — proyección de disponibilidad (Misión 4)", () => {
  it("devuelve null (404 uniforme) cuando la oferta no es reservable en el tenant", async () => {
    const ctx = buildUseCase();
    ctx.catalogReader.result = null;

    const result = await run(ctx);

    expect(result).toBeNull();
    // La visibilidad por tenant se delega al contrato de Catalog (oferta reservable o inexistente).
    expect(ctx.catalogReader.calls).toEqual([
      { serviceId: SERVICE_ID, professionalId: PROFILE_ID, tenantId: TENANT_ID },
    ]);
  });

  it("falla explícitamente si el profesional no tiene zona horaria configurada (D0-1)", async () => {
    const ctx = buildUseCase();
    ctx.catalogReader.result = bookableService(30);
    ctx.timeZones.zone = null;

    await expect(run(ctx)).rejects.toBeInstanceOf(
      AvailabilityTimeZoneUnavailableError,
    );
  });

  it("filtra los bloques por el día ISO solicitado (domingo = 7)", async () => {
    const ctx = buildUseCase();
    ctx.catalogReader.result = bookableService(30);
    ctx.schedules.blocks = [
      block(1, 540, 660), // lunes: no aplica al domingo
      block(7, 600, 660), // domingo
    ];

    const result = await run(ctx, SUNDAY);

    expect(result!.map((slot) => slot.startMin)).toEqual([600, 615, 630]);
  });

  it("no ofrece nada para un día ya concluido", async () => {
    // Reloj posterior a `SUNDAY`: ese día civil ya pasó por completo.
    const ctx = buildUseCase(() => new Date(Date.UTC(2026, 10, 20, 12)));
    ctx.catalogReader.result = bookableService(30);
    ctx.schedules.blocks = [block(7, 540, 660)];

    const result = await run(ctx, SUNDAY);

    expect(result).toEqual([]);
  });

  it("hoy: excluye los inicios ya transcurridos, incluido el inicio igual a la hora actual", async () => {
    // Reloj: domingo 09:30 UTC (minuto local 570) en `UTC`.
    const ctx = buildUseCase(() => new Date(Date.UTC(2026, 10, 15, 9, 30)));
    ctx.catalogReader.result = bookableService(30);
    ctx.schedules.blocks = [block(7, 540, 660)];

    const result = await run(ctx, SUNDAY);

    // 540 y 555 ya transcurrieron; 570 (== ahora) se excluye por ser `<= ahora`.
    expect(result!.map((slot) => slot.startMin)).toEqual([585, 600, 615, 630]);
  });

  it("consulta las citas en una ventana de ±1 día de la fecha civil solicitada", async () => {
    const ctx = buildUseCase();
    ctx.catalogReader.result = bookableService(30);
    ctx.schedules.blocks = [block(7, 540, 660)];

    await run(ctx, SUNDAY);

    expect(ctx.appointments.windows).toHaveLength(1);
    const [window] = ctx.appointments.windows;
    expect(window.from.toISOString()).toBe("2026-11-14T00:00:00.000Z");
    expect(window.to.toISOString()).toBe("2026-11-16T00:00:00.000Z");
  });

  it("excluye los inicios que se solapan con una cita existente por sus instantes reales", async () => {
    const ctx = buildUseCase();
    ctx.catalogReader.result = bookableService(30);
    ctx.schedules.blocks = [block(7, 540, 660)];
    ctx.appointments.rows = [occupiedRow({ startMin: 570, endMin: 600 })];

    const result = await run(ctx, SUNDAY);

    expect(result!.map((slot) => slot.startMin)).toEqual([540, 600, 615, 630]);
  });

  it("usa la duración de la oferta (BookableService.durationMin) para exigir la duración completa", async () => {
    const ctx = buildUseCase();
    ctx.catalogReader.result = bookableService(60);
    ctx.schedules.blocks = [block(7, 540, 660)];

    const result = await run(ctx, SUNDAY);

    expect(result!.map((slot) => slot.startMin)).toEqual([
      540, 555, 570, 585, 600,
    ]);
  });

  it("falla cerrado si una cita activa no puede datarse (P2)", async () => {
    const ctx = buildUseCase();
    ctx.catalogReader.result = bookableService(30);
    ctx.schedules.blocks = [block(7, 540, 660)];
    // Fecha no canónica (no medianoche UTC) sin instantes: no puede reinterpretarse.
    ctx.appointments.rows = [
      occupiedRow({ date: new Date(Date.UTC(2026, 10, 15, 12)) }),
    ];

    await expect(run(ctx, SUNDAY)).rejects.toBeInstanceOf(
      AvailabilityUnresolvedAppointmentError,
    );
  });
});
