// src/api/appointments.api.ts
import api from "./axios";
import type {
  CreateAppointmentDTO,
  CreateGuestAppointmentDTO,
  AppointmentResponseDTO,
} from "@/types/appointments.types"; // definimos types para TS

export const createAppointment = async (data: CreateAppointmentDTO) => {
  const { data: res } = await api.post<AppointmentResponseDTO>("/appointments/create", data);
  return res;
};

export const createGuestAppointment = async (data: CreateGuestAppointmentDTO) => {
  const { data: res } = await api.post<AppointmentResponseDTO>("/appointments/create-guest", data);
  return res;
};

export const getAppointmentsHistory = async () => {
  return getAllAppointmentPages("history");
};

export const getUpcomingAppointments = async () => {
  return getAllAppointmentPages("upcoming");
};

type AppointmentReadPage = {
  items: AppointmentResponseDTO[];
  nextCursor: string | null;
};

/** Consume la API paginada manteniendo el contrato de array que usa la UI actual. */
async function getAllAppointmentPages(direction: "history" | "upcoming") {
  const items: AppointmentResponseDTO[] = [];
  let cursor: string | undefined;
  const seenCursors = new Set<string>();

  do {
    const { data } = await api.get<AppointmentReadPage>(`/appointments/v2/${direction}`, {
      params: { limit: 100, ...(cursor ? { cursor } : {}) },
    });
    items.push(...data.items);
    cursor = data.nextCursor ?? undefined;
    if (cursor && seenCursors.has(cursor)) {
      throw new Error("La paginación de citas devolvió un cursor repetido.");
    }
    if (cursor) seenCursors.add(cursor);
  } while (cursor);

  return items;
}

export const getAvailability = async (
  professionalId: number,
  serviceId: number,
  date: string
) => {
  const { data } = await api.get("/appointments/availability", {
    params: {
      professionalId,
      serviceId,
      date,
    },
  });

  return data; // array de slots [{ startMin, endMin }]
};



/// actualizar el estado de una cita (cancelar, confirmar, etc)
export const updateAppointmentStatus = async (
  appointmentId: number,
  status: "CONFIRMED" | "CANCELLED"
) => {
  const { data } = await api.patch<AppointmentResponseDTO>(
    `/appointments/${appointmentId}/status`,
    { status }
  );

  return data;
};
