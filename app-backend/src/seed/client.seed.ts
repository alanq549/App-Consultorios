import { AppointmentStatus, PaymentStatus } from "@prisma/client";
import bcrypt from "bcrypt";
import { DEFAULT_AVATAR } from "@/core/config/media";
import prisma from "../shared/database/prisma";
import { PrismaCatalogReader } from "../modules/catalog/infrastructure/prisma/prisma-catalog-reader";
import { createOrReuseDemoAppointment } from "./seed-demo-appointment";

const catalogReader = new PrismaCatalogReader();

function utcMidnightInDays(days: number): Date {
  const target = new Date(Date.now() + days * 86_400_000);
  return new Date(
    Date.UTC(
      target.getUTCFullYear(),
      target.getUTCMonth(),
      target.getUTCDate(),
    ),
  );
}

type SeedAppointment = {
  serviceName: string;
  professionalEmail: string;
  date: Date;
  startMin: number;
  status: AppointmentStatus;
  payment: PaymentStatus;
  notes?: string;
};

type SeedClient = {
  email: string;
  password: string;
  name: string;
  lastName: string;
  phone: string;
  appointments: SeedAppointment[];
};

export async function seedClients() {
  const clients: SeedClient[] = [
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
          status: AppointmentStatus.CONFIRMED,
          payment: PaymentStatus.CONFIRMED,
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
          status: AppointmentStatus.PENDING,
          payment: PaymentStatus.PENDING,
        },
      ],
    },
  ];

  for (const client of clients) {
    const hashedPassword = await bcrypt.hash(client.password, 10);

    await prisma.$transaction(async (tx) => {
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
          avatar: DEFAULT_AVATAR,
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

        const appointment = await createOrReuseDemoAppointment(tx, catalogReader, {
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
