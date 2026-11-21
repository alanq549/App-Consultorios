"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.seedClients = seedClients;
const client_1 = require("@prisma/client");
const bcrypt_1 = __importDefault(require("bcrypt"));
const media_1 = require("../src/core/config/media");
const prisma_1 = __importDefault(require("../shared/database/prisma"));
const prisma_catalog_reader_1 = require("../modules/catalog/infrastructure/prisma/prisma-catalog-reader");
const seed_demo_appointment_1 = require("./seed-demo-appointment");
const catalogReader = new prisma_catalog_reader_1.PrismaCatalogReader();
function utcMidnightInDays(days) {
    const target = new Date(Date.now() + days * 86400000);
    return new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth(), target.getUTCDate()));
}
async function seedClients() {
    const clients = [
        {
            email: "maria.cliente@test.com",
            password: "Cliente123",
            name: "Maria",
            lastName: "Lopez",
            phone: "555111222",
            appointments: [
                {
                    serviceName: "Consulta Cardiológica",
                    professionalEmail: "juan.cardiologo@test.com",
                    date: utcMidnightInDays(1),
                    startMin: 600,
                    status: client_1.AppointmentStatus.CONFIRMED,
                    payment: client_1.PaymentStatus.CONFIRMED,
                },
            ],
        },
        {
            email: "carlos.cliente@test.com",
            password: "Cliente123",
            name: "Carlos",
            lastName: "Ramirez",
            phone: "555333444",
            appointments: [
                {
                    serviceName: "Consulta Pediátrica",
                    professionalEmail: "ana.pediatra@test.com",
                    date: utcMidnightInDays(2),
                    startMin: 540,
                    status: client_1.AppointmentStatus.PENDING,
                    payment: client_1.PaymentStatus.PENDING,
                },
            ],
        },
    ];
    for (const client of clients) {
        const hashedPassword = await bcrypt_1.default.hash(client.password, 10);
        await prisma_1.default.$transaction(async (tx) => {
            const user = await tx.user.upsert({
                where: { email: client.email },
                update: {},
                create: {
                    email: client.email,
                    password: hashedPassword,
                    role: "CLIENT",
                    isVerified: true,
                },
            });
            if (user.role !== "CLIENT") {
                throw new Error(`[SEED] ${client.email} existe con un rol distinto de CLIENT.`);
            }
            const clientProfile = await tx.clientProfile.upsert({
                where: { userId: user.id },
                update: {},
                create: {
                    userId: user.id,
                    name: client.name,
                    lastName: client.lastName,
                    phone: client.phone,
                    avatar: media_1.DEFAULT_AVATAR,
                },
            });
            await tx.customConfig.upsert({
                where: { userId: user.id },
                update: {},
                create: {
                    userId: user.id,
                    theme: "LIGHT",
                    language: "ES",
                    layout: "SIDEBAR",
                    notificationsEnabled: true,
                },
            });
            for (const app of client.appointments) {
                const professional = await tx.professionalProfile.findFirst({
                    where: { user: { email: app.professionalEmail } },
                });
                if (!professional) {
                    throw new Error(`[SEED] Profesional no encontrado: ${app.professionalEmail}`);
                }
                if (!professional.timeZone) {
                    throw new Error(`[SEED] El profesional ${app.professionalEmail} no tiene zona horaria IANA.`);
                }
                const service = await tx.service.findFirst({
                    where: { name: app.serviceName, profileId: professional.id },
                    include: { affiliation: { select: { tenantId: true } } },
                });
                if (!service) {
                    throw new Error(`[SEED] Servicio no encontrado: ${app.serviceName}`);
                }
                const appointment = await (0, seed_demo_appointment_1.createOrReuseDemoAppointment)(tx, catalogReader, {
                    clientProfileId: clientProfile.id,
                    professional: {
                        id: professional.id,
                        name: professional.name,
                        lastName: professional.lastName,
                        timeZone: professional.timeZone,
                    },
                    service: {
                        id: service.id,
                        durationMin: service.durationMin,
                        affiliationTenantId: service.affiliation?.tenantId ?? null,
                    },
                    skipIfUnbookable: true,
                    date: app.date,
                    startMin: app.startMin,
                    status: app.status,
                    payment: app.payment,
                    notes: app.notes,
                });
                if (!appointment) {
                    console.warn(`[SEED] Se omitió la cita demo de ${client.email}: el servicio ${service.id} no está reservable en un tenant activo.`);
                    continue;
                }
                const existingNotification = await tx.notification.findFirst({
                    where: {
                        userId: user.id,
                        appointmentId: appointment.id,
                        type: "APPOINTMENT_CREATED",
                    },
                });
                if (!existingNotification) {
                    if (!appointment.startsAt || !appointment.timeZone) {
                        throw new Error(`[SEED] La cita ${appointment.id} no tiene instantes temporales autoritativos.`);
                    }
                    const appointmentTime = new Intl.DateTimeFormat("es-MX", {
                        dateStyle: "short",
                        timeStyle: "short",
                        timeZone: appointment.timeZone,
                    }).format(appointment.startsAt);
                    await tx.notification.create({
                        data: {
                            userId: user.id,
                            appointmentId: appointment.id,
                            title: `Nueva cita ${appointment.status}`,
                            message: `Tienes una cita con ${professional.name} ${professional.lastName} el ${appointmentTime}`,
                            type: "APPOINTMENT_CREATED",
                        },
                    });
                }
            }
        });
        console.log(`[SEED] Cliente creado o reparado con citas y config: ${client.email} ✅`);
    }
}
