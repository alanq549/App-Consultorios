"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaAppointmentReadRepository = void 0;
const client_1 = require("@prisma/client");
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const appointment_read_cursor_1 = require("../../application/use-cases/reads/appointment-read-cursor");
const appointments_read_mapper_1 = require("../../appointments-read.mapper");
const appointmentInclude = {
    service: true,
    professional: {
        include: {
            user: true,
            specialties: { where: { status: "APPROVED" }, include: { specialty: true } },
        },
    },
    clientProfile: { include: { user: true } },
    guest: true,
};
const startInstantSql = client_1.Prisma.raw(`COALESCE(a."startsAt", (a."date" AT TIME ZONE 'UTC') + (a."startMin" * INTERVAL '1 minute'))`);
const datableSql = client_1.Prisma.raw(`(
  (a."startsAt" IS NOT NULL AND a."endsAt" IS NOT NULL)
  OR (a."startsAt" IS NULL AND a."endsAt" IS NULL AND a."date" = date_trunc('day', a."date"))
)`);
class PrismaAppointmentReadRepository {
    constructor(client = prisma_1.default) {
        this.client = client;
    }
    async list(userId, direction) {
        const scope = await this.scope(userId);
        if (!scope)
            return [];
        const rows = await this.selectOrder(scope, direction);
        const appointments = await this.loadAppointments(rows.map(({ id }) => id));
        return this.mapOrderedAppointments(appointments, rows, userId);
    }
    async page(input) {
        const scope = await this.scope(input.userId);
        if (!scope)
            return { items: [], nextCursor: null };
        const cursor = input.cursor
            ? (0, appointment_read_cursor_1.decodeAppointmentReadCursor)(input.cursor, input.direction)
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
                ? (0, appointment_read_cursor_1.encodeAppointmentReadCursor)({ version: 1, direction: input.direction, startsAt: last.startsAt, id: last.id })
                : null,
        };
    }
    async scope(userId) {
        const [clientProfile, professionalProfile] = await Promise.all([
            this.client.clientProfile.findUnique({ where: { userId }, select: { id: true } }),
            this.client.professionalProfile.findUnique({ where: { userId }, select: { id: true } }),
        ]);
        const clauses = [];
        if (clientProfile)
            clauses.push(client_1.Prisma.sql `a."clientProfileId" = ${clientProfile.id}`);
        if (professionalProfile)
            clauses.push(client_1.Prisma.sql `a."professionalProfileId" = ${professionalProfile.id}`);
        if (!clauses.length)
            return null;
        return client_1.Prisma.sql `(${client_1.Prisma.join(clauses, " OR ")})`;
    }
    async selectOrder(scope, direction, limit, cursor) {
        const isUpcoming = direction === "UPCOMING";
        const comparison = isUpcoming ? client_1.Prisma.raw(">") : client_1.Prisma.raw("<");
        const order = isUpcoming ? client_1.Prisma.raw("ASC") : client_1.Prisma.raw("DESC");
        const cursorSql = cursor
            ? client_1.Prisma.sql `AND (${startInstantSql} ${comparison} ${cursor.startsAt}
          OR (${startInstantSql} = ${cursor.startsAt} AND a."id" ${comparison} ${cursor.id}))`
            : client_1.Prisma.empty;
        const now = new Date();
        const temporalStateSql = isUpcoming
            ? client_1.Prisma.sql `AND a."status" IN ('PENDING', 'CONFIRMED') AND ${startInstantSql} >= ${now}`
            : client_1.Prisma.sql `AND (${startInstantSql} < ${now} OR a."status" IN ('CANCELLED', 'COMPLETED'))`;
        const limitSql = limit === undefined ? client_1.Prisma.empty : client_1.Prisma.sql `LIMIT ${limit}`;
        return this.client.$queryRaw(client_1.Prisma.sql `
      SELECT a."id", ${startInstantSql} AS "startsAt"
      FROM "Appointment" a
      WHERE ${scope} AND ${datableSql}
        ${temporalStateSql}
        ${cursorSql}
      ORDER BY ${startInstantSql} ${order}, a."id" ${order}
      ${limitSql}
    `);
    }
    async loadAppointments(ids) {
        if (!ids.length)
            return [];
        return this.client.appointment.findMany({ where: { id: { in: ids } }, include: appointmentInclude });
    }
    mapOrderedAppointments(appointments, orderRows, userId) {
        const byId = new Map(appointments.map((appointment) => [appointment.id, appointment]));
        return orderRows.flatMap(({ id }) => {
            const appointment = byId.get(id);
            if (!appointment)
                return [];
            const audience = appointment.professional.user.id === userId ? "PROFESSIONAL" : "CLIENT";
            return [(0, appointments_read_mapper_1.mapAppointmentReadToDTO)(appointment, audience, !!appointment.guest)];
        });
    }
}
exports.PrismaAppointmentReadRepository = PrismaAppointmentReadRepository;
