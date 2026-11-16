/// ARCHIVO: src/modules/profiles/application/dtos/professional-profile.dto.ts
import { ProfessionalStatus, SpecialtyStatus } from "@prisma/client";

export interface ProfessionalSpecialtySummaryDTO {
  id: number;
  name: string;
  description: string | null;
  status: SpecialtyStatus;
}

export interface ProfessionalSocialLinkDTO {
  id?: number;
  type: string;
  url: string;
}

export interface ProfessionalCertificateDTO {
  id: number;
  name: string;
  issuedBy: string;
  issuedDate: Date;
  fileUrl: string;
}

/// DTO privado para /api/users/me (conserva verificationStatus, phone, certificates, etc.)
export interface ProfessionalProfileMeDTO {
  id: number;
  name: string;
  lastName: string | null;
  phone: string | null;
  avatar: string | null;
  description: string;
  /// Zona horaria IANA de la agenda (D0-1). `null` = "no configurada": sin ella no se ofrece
  /// disponibilidad ni se permite reservar. Se fija por `PUT /api/professionals/me/time-zone`.
  timeZone: string | null;
  ratingAvg: number;
  ratingCount: number;
  verificationStatus: ProfessionalStatus;
  specialties: ProfessionalSpecialtySummaryDTO[];
  socialLinks: ProfessionalSocialLinkDTO[];
  certificates: ProfessionalCertificateDTO[];
}

/// DTO público para /api/professionals/:id y /Allprofiles
/// ATENCIÓN: Decisión D2 intencional — NO serializa verificationStatus
export interface PublicProfessionalProfileDTO {
  id: number;
  name: string;
  lastName: string | null;
  avatar: string | null;
  description: string;
  ratingAvg: number;
  ratingCount: number;
  socialLinks: ProfessionalSocialLinkDTO[];
  certificates: unknown[];
  specialties: unknown[];
}

export interface UpdateProfessionalProfileInput {
  name?: string;
  lastName?: string;
  phone?: string;
}

/// Entrada del flujo dedicado de zona horaria (D0-9). Solo el titular `PROFESSIONAL` la usa.
/// La validación de que `timeZone` sea un identificador IANA real ocurre en el caso de uso.
export interface SetProfessionalTimeZoneInput {
  timeZone: string;
}

