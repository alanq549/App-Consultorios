import { Prisma, PrismaClient } from "@prisma/client";
import prisma from "@/shared/database/prisma";
import type { AppointmentReadDirection, AppointmentReadPage, AppointmentReadRepositoryPort } from "../../application/ports/appointment-read-repository.port";
import { decodeAppointmentReadCursor, encodeAppointmentReadCursor } from "../../application/use-cases/reads/appointment-read-cursor";
import { mapAppointmentReadToDTO } from "../../appointments-read.mapper";

const appointmentInclude = {
  service: true,
  professional: {
    include: {
      user: true,
      specialties: { where: { status: "APPROVED" as const }, include: { specialty: true } },
    },
  },
  clientProfile: { include: { user: true } },
  guest: true,
} satisfies Prisma.AppointmentInclude;

const startInstantSql = Prisma.raw(
  `COALESCE(a."startsAt", (a."date" AT TIME ZONE 'UTC') + (a."startMin" * INTERVAL '1 minute'))`,
);
const datableSql = Prisma.raw(`(
  (a."startsAt" IS NOT NULL AND a."endsAt" IS NOT NULL)
  OR (a."startsAt" IS NULL AND a."endsAt" IS NULL AND a."date" = date_trunc('day', a."date"))
)`);

interface AppointmentOrderRow {
  id: number;
  startsAt: Date;
}

export class PrismaAppointmentReadRepository implements AppointmentReadRepositoryPort {
  constructor(private readonly client: PrismaClient = prisma) {}

  async list(userId: number, direction: AppointmentReadDirection) {
    const scope = await this.scope(userId);
    if (!scope) return [];
    const rows = await this.selectOrder(scope, direction);
    const appointments = await this.loadAppointments(rows.map(({ id }) => id));
    return this.mapOrderedAppointments(appointments, rows, userId);
  }

  async page(input: {
    userId: number;
    direction: AppointmentReadDirection;
    limit: number;
    cursor?: string;
  }): Promise<AppointmentReadPage> {
    const scope = await this.scope(input.userId);
    if (!scope) return { items: [], nextCursor: null };
    const cursor = input.cursor
      ? decodeAppointmentReadCursor(input.cursor, input.direction)
      : undefined;
    const rows = await this.selectOrder(scope, input.direction, input.limit + 1, cursor);
    const hasMore = rows.length > input.limit;
    const pageRows = hasMore ? rows.slice(0, input.limit) : rows;
    const appointments = await this.loadAppointments(pageRows.map(({ id }) => id));
    const items = this.mapOrderedAppointments(appointments, pageRows, input.userId);
    const last = pageRows[pageRows.length - 1];
    return {
      items,
      nextCursor: hasMore && last
        ? encodeAppointmentReadCursor({ version: 1, direction: input.direction, startsAt: last.startsAt, id: last.id })
        : null,
    };
  }

  private async scope(userId: number): Promise<Prisma.Sql | null> {
    const [clientProfile, professionalProfile] = await Promise.all([
      this.client.clientProfile.findUnique({ where: { userId }, select: { id: true } }),
      this.client.professionalProfile.findUnique({ where: { userId }, select: { id: true } }),
    ]);
    const clauses: Prisma.Sql[] = [];
    if (clientProfile) clauses.push(Prisma.sql`a."clientProfileId" = ${clientProfile.id}`);
    if (professionalProfile) clauses.push(Prisma.sql`a."professionalProfileId" = ${professionalProfile.id}`);
    if (!clauses.length) return null;
    return Prisma.sql`(${Prisma.join(clauses, " OR ")})`;
  }

  private async selectOrder(
    scope: Prisma.Sql,
    direction: AppointmentReadDirection,
    limit?: number,
    cursor?: { startsAt: Date; id: number },
  ): Promise<AppointmentOrderRow[]> {
    const isUpcoming = direction === "UPCOMING";
    const comparison = isUpcoming ? Prisma.raw(">") : Prisma.raw("<");
    const order = isUpcoming ? Prisma.raw("ASC") : Prisma.raw("DESC");
    const cursorSql = cursor
      ? Prisma.sql`AND (${startInstantSql} ${comparison} ${cursor.startsAt}
          OR (${startInstantSql} = ${cursor.startsAt} AND a."id" ${comparison} ${cursor.id}))`
      : Prisma.empty;
    const now = new Date();
    const temporalStateSql = isUpcoming
      ? Prisma.sql`AND a."status" IN ('PENDING', 'CONFIRMED') AND ${startInstantSql} >= ${now}`
      : Prisma.sql`AND (${startInstantSql} < ${now} OR a."status" IN ('CANCELLED', 'COMPLETED'))`;
    const limitSql = limit === undefined ? Prisma.empty : Prisma.sql`LIMIT ${limit}`;
    return this.client.$queryRaw<AppointmentOrderRow[]>(Prisma.sql`
      SELECT a."id", ${startInstantSql} AS "startsAt"
      FROM "Appointment" a
      WHERE ${scope} AND ${datableSql}
        ${temporalStateSql}
        ${cursorSql}
      ORDER BY ${startInstantSql} ${order}, a."id" ${order}
      ${limitSql}
    `);
  }

  private async loadAppointments(ids: number[]) {
    if (!ids.length) return [];
    return this.client.appointment.findMany({ where: { id: { in: ids } }, include: appointmentInclude });
  }

  private mapOrderedAppointments(appointments: any[], orderRows: AppointmentOrderRow[], userId: number) {
    const byId = new Map(appointments.map((appointment) => [appointment.id, appointment]));
    return orderRows.flatMap(({ id }) => {
      const appointment = byId.get(id);
      if (!appointment) return [];
      const audience = appointment.professional.user.id === userId ? "PROFESSIONAL" : "CLIENT";
      return [mapAppointmentReadToDTO(appointment, audience, !!appointment.guest)];
    });
  }
}
