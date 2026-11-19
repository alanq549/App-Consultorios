import { AppointmentStatus, PaymentStatus } from "@prisma/client";
import bcrypt from "bcrypt";
import { DEFAULT_AVATAR } from "@/core/config/media";
import {
  localMinutesOfDay,
  parseCivilDate,
  resolveZonedInstant,
} from "../shared/time/zoned-datetime";
import prisma from "../shared/database/prisma";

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

function appointmentInstants(date: Date, startMin: number, durationMin: number, timeZone: string) {
  const civil = parseCivilDate(date.toISOString().slice(0, 10));
  const startsAt = resolveZonedInstant(civil, startMin, timeZone);
  const endsAt = new Date(startsAt.getTime() + durationMin * 60_000);

  return {
    startsAt,
    endsAt,
    endMin: localMinutesOfDay(endsAt, timeZone),
  };
}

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
        });
        if (!service) {
          throw new Error(`[SEED] Servicio no encontrado: ${app.serviceName}`);
        }

        const existingAppointment = await tx.appointment.findFirst({
          where: {
            clientProfileId: clientProfile.id,
            professionalProfileId: professional.id,
            serviceId: service.id,
            startMin: app.startMin,
            status: { not: AppointmentStatus.CANCELLED },
          },
          orderBy: { date: "asc" },
        });

        let appointment: {
          id: number;
          date: Date;
          startsAt: Date | null;
          endsAt: Date | null;
          timeZone: string | null;
          status: AppointmentStatus;
        };

        if (existingAppointment) {
          appointment = existingAppointment;
          if (existingAppointment.startsAt === null && existingAppointment.endsAt === null) {
            const legacyInstants = appointmentInstants(
              existingAppointment.date,
              existingAppointment.startMin,
              service.durationMin,
              existingAppointment.timeZone ?? "UTC",
            );
            appointment = await tx.appointment.update({
              where: { id: existingAppointment.id },
              data: {
                timeZone: existingAppointment.timeZone ?? "UTC",
                startsAt: legacyInstants.startsAt,
                endsAt: legacyInstants.endsAt,
                endMin: legacyInstants.endMin,
              },
              select: {
                id: true,
                date: true,
                startsAt: true,
                endsAt: true,
                timeZone: true,
                status: true,
              },
            });
          } else if (
            existingAppointment.startsAt === null ||
            existingAppointment.endsAt === null ||
            existingAppointment.timeZone === null
          ) {
            throw new Error(
              `[SEED] La cita existente ${existingAppointment.id} tiene datos temporales incompletos.`,
            );
          }
        } else {
          const instants = appointmentInstants(
            app.date,
            app.startMin,
            service.durationMin,
            professional.timeZone,
          );
          appointment = await tx.appointment.create({
            data: {
              clientProfileId: clientProfile.id,
              professionalProfileId: professional.id,
              serviceId: service.id,
              date: app.date,
              startMin: app.startMin,
              endMin: instants.endMin,
              timeZone: professional.timeZone,
              startsAt: instants.startsAt,
              endsAt: instants.endsAt,
              status: app.status,
              payment: app.payment,
              notes: app.notes ?? null,
            },
            select: {
              id: true,
              date: true,
              startsAt: true,
              endsAt: true,
              timeZone: true,
              status: true,
            },
          });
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
