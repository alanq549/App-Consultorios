"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaProfessionalProfileRepository = void 0;
/// ARCHIVO: src/modules/profiles/infrastructure/prisma/prisma-professional-profile-repository.ts
const prisma_1 = __importDefault(require("../../../../src/shared/database/prisma"));
const prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
const professional_status_machine_1 = require("../../domain/professional-status-machine");
const profile_errors_1 = require("../../domain/profile-errors");
class PrismaProfessionalProfileRepository {
    async findByUserId(userId) {
        const profile = await prisma_1.default.professionalProfile.findUnique({
            where: { userId },
            include: {
                specialties: {
                    include: { specialty: true },
                },
                socialLinks: {
                    where: {
                        type: {
                            in: ["FACEBOOK", "INSTAGRAM", "LINKEDIN", "WEBSITE"],
                        },
                    },
                },
                certificates: true,
            },
        });
        if (!profile)
            return null;
        return {
            id: profile.id,
            name: profile.name,
            lastName: profile.lastName,
            phone: profile.phone,
            avatar: profile.avatar,
            description: profile.description,
            ratingAvg: profile.ratingAvg,
            ratingCount: profile.ratingCount,
            verificationStatus: profile.verificationStatus,
            timeZone: profile.timeZone,
            specialties: profile.specialties.map((ps) => ({
                id: ps.specialty.id,
                name: ps.specialty.name,
                description: ps.specialty.description,
                status: ps.status,
            })),
            socialLinks: profile.socialLinks.map((link) => ({
                id: link.id,
                type: link.type,
                url: link.url,
            })),
            certificates: profile.certificates.map((cert) => ({
                id: cert.id,
                name: cert.name,
                issuedBy: cert.issuedBy,
                issuedDate: cert.issuedDate,
                fileUrl: cert.fileUrl,
            })),
        };
    }
    async findById(id, txClient) {
        const db = txClient ?? prisma_1.default;
        const profile = await db.professionalProfile.findUnique({
            where: { id },
            include: {
                specialties: {
                    include: { specialty: true },
                },
                socialLinks: {
                    where: {
                        type: {
                            in: ["FACEBOOK", "INSTAGRAM", "LINKEDIN", "WEBSITE"],
                        },
                    },
                },
                certificates: true,
            },
        });
        if (!profile)
            return null;
        return {
            id: profile.id,
            name: profile.name,
            lastName: profile.lastName,
            phone: profile.phone,
            avatar: profile.avatar,
            description: profile.description,
            ratingAvg: profile.ratingAvg,
            ratingCount: profile.ratingCount,
            verificationStatus: profile.verificationStatus,
            timeZone: profile.timeZone,
            specialties: profile.specialties.map((ps) => ({
                id: ps.specialty.id,
                name: ps.specialty.name,
                description: ps.specialty.description,
                status: ps.status,
            })),
            socialLinks: profile.socialLinks.map((link) => ({
                id: link.id,
                type: link.type,
                url: link.url,
            })),
            certificates: profile.certificates.map((cert) => ({
                id: cert.id,
                name: cert.name,
                issuedBy: cert.issuedBy,
                issuedDate: cert.issuedDate,
                fileUrl: cert.fileUrl,
            })),
        };
    }
    async updateByUserId(userId, data) {
        const updateData = {};
        if (data.name !== undefined)
            updateData.name = data.name;
        if (data.lastName !== undefined)
            updateData.lastName = data.lastName;
        if (data.phone !== undefined)
            updateData.phone = data.phone;
        const profile = await prisma_1.default.professionalProfile.update({
            where: { userId },
            data: updateData,
        });
        return {
            id: profile.id,
            name: profile.name,
            lastName: profile.lastName,
            phone: profile.phone,
            description: profile.description,
        };
    }
    async updateAvatar(userId, avatar) {
        await prisma_1.default.professionalProfile.update({
            where: { userId },
            data: { avatar },
        });
    }
    /**
     * Obtiene la proyección pública del profesional.
     * Criterios de visibilidad aprobados en Fase 4 (D2):
     * 1. Afiliación activa con el tenant activo.
     * 2. Membresía activa del usuario en el tenant.
     * 3. Al menos una revisión aprobada en la afiliación (de la cual se toma bio y links).
     * 4. Estado de verificación global APPROVED.
     * 5. Al menos una especialidad con estado global APPROVED.
     * 6. NO serializa verificationStatus en la respuesta pública.
     */
    async getPublicById(profileId, tenantId) {
        const affiliation = await prisma_1.default.professionalTenantAffiliation.findFirst({
            where: {
                professionalProfileId: profileId,
                tenantId,
                status: "ACTIVE",
                tenant: {
                    is: { status: "ACTIVE" },
                },
                professionalProfile: {
                    is: {
                        verificationStatus: "APPROVED",
                        specialties: {
                            some: { status: "APPROVED" },
                        },
                        user: {
                            is: {
                                tenantMemberships: {
                                    some: {
                                        tenantId,
                                        status: "ACTIVE",
                                    },
                                },
                            },
                        },
                    },
                },
                revisions: {
                    some: { status: "APPROVED" },
                },
            },
            select: {
                professionalProfile: {
                    select: {
                        id: true,
                        name: true,
                        lastName: true,
                        avatar: true,
                    },
                },
                revisions: {
                    where: { status: "APPROVED" },
                    orderBy: { revisionNumber: "desc" },
                    take: 1,
                    select: {
                        description: true,
                        socialLinks: {
                            select: {
                                type: true,
                                url: true,
                            },
                        },
                    },
                },
            },
        });
        if (!affiliation || affiliation.revisions.length === 0) {
            return null;
        }
        const profile = affiliation.professionalProfile;
        const revision = affiliation.revisions[0];
        return {
            id: profile.id,
            name: profile.name,
            lastName: profile.lastName,
            avatar: profile.avatar,
            description: revision.description,
            ratingAvg: 0,
            ratingCount: 0,
            socialLinks: revision.socialLinks.map((link) => ({
                type: link.type,
                url: link.url,
            })),
            certificates: [],
            specialties: [],
        };
    }
    async getAllPublic(tenantId) {
        const affiliations = await prisma_1.default.professionalTenantAffiliation.findMany({
            where: {
                tenantId,
                status: "ACTIVE",
                tenant: {
                    is: { status: "ACTIVE" },
                },
                professionalProfile: {
                    is: {
                        verificationStatus: "APPROVED",
                        specialties: {
                            some: { status: "APPROVED" },
                        },
                        user: {
                            is: {
                                tenantMemberships: {
                                    some: {
                                        tenantId,
                                        status: "ACTIVE",
                                    },
                                },
                            },
                        },
                    },
                },
                revisions: {
                    some: { status: "APPROVED" },
                },
            },
            select: {
                professionalProfile: {
                    select: {
                        id: true,
                        name: true,
                        lastName: true,
                        avatar: true,
                    },
                },
                revisions: {
                    where: { status: "APPROVED" },
                    orderBy: { revisionNumber: "desc" },
                    take: 1,
                    select: {
                        description: true,
                        socialLinks: {
                            select: {
                                type: true,
                                url: true,
                            },
                        },
                    },
                },
            },
        });
        return affiliations
            .filter((affiliation) => affiliation.revisions.length > 0)
            .map((affiliation) => {
            const profile = affiliation.professionalProfile;
            const revision = affiliation.revisions[0];
            return {
                id: profile.id,
                name: profile.name,
                lastName: profile.lastName,
                avatar: profile.avatar,
                description: revision.description,
                ratingAvg: 0,
                ratingCount: 0,
                socialLinks: revision.socialLinks.map((link) => ({
                    type: link.type,
                    url: link.url,
                })),
                certificates: [],
                specialties: [],
            };
        });
    }
    async getAllProfiles() {
        return prisma_1.default.professionalProfile.findMany({
            include: {
                specialties: {
                    include: { specialty: true },
                },
                socialLinks: true,
            },
        });
    }
    async getPendingProfiles() {
        return prisma_1.default.professionalProfile.findMany({
            where: { verificationStatus: "PENDING" },
            include: {
                specialties: {
                    where: { status: "APPROVED" },
                    include: { specialty: true },
                },
            },
        });
    }
    async setStatus(profileId, status, txClient) {
        const db = txClient ?? prisma_1.default;
        const updated = await db.professionalProfile.update({
            where: { id: profileId },
            data: { verificationStatus: status },
            select: {
                id: true,
                userId: true,
                verificationStatus: true,
            },
        });
        return updated;
    }
    /**
     * Ejecuta una transición de estado de forma atómica:
     * 1. Adquiere un bloqueo a nivel de fila (`FOR UPDATE`) en PostgreSQL para serializar cualquier revisión concurrente.
     * 2. Relee el estado actual del perfil bajo el lock.
     * 3. Si el estado es igual al solicitado, retorna de forma idempotente.
     * 4. Si el estado solicitado es APPROVED, valida la cantidad de especialidades aprobadas dentro de la misma transacción.
     * 5. Evalúa la máquina de estados de dominio (ProfessionalStatusMachine).
     * 6. Actualiza el estado con compare-and-set atómico.
     *
     * Si se pasa un `txClient` externo (ej. Catalog al revocar especialidades), opera sobre dicho contexto
     * sin abrir transacciones independientes.
     */
    async executeTransition(profileId, targetStatus, specialtyChecker, txClient, afterTransition) {
        const run = async (tx) => {
            // Row lock FOR UPDATE obligatorio: serializa transiciones concurrentes
            const rows = await tx.$queryRaw `
        SELECT id, "userId", "verificationStatus"
        FROM "ProfessionalProfile"
        WHERE id = ${profileId}
        FOR UPDATE
      `;
            const profile = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
            if (!profile) {
                throw new profile_errors_1.ProfessionalProfileNotFoundError("Perfil profesional no encontrado");
            }
            if (profile.verificationStatus === targetStatus) {
                const unchanged = {
                    id: profile.id,
                    userId: profile.userId,
                    verificationStatus: profile.verificationStatus,
                    previousStatus: profile.verificationStatus,
                };
                if (afterTransition)
                    await afterTransition(unchanged, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
                return unchanged;
            }
            let approvedSpecialtiesCount = 0;
            if (targetStatus === "APPROVED") {
                approvedSpecialtiesCount =
                    await specialtyChecker.countApprovedSpecialties(profileId, tx);
            }
            // Validar según las reglas de la máquina de estados
            professional_status_machine_1.ProfessionalStatusMachine.validateTransition(profile.verificationStatus, targetStatus, approvedSpecialtiesCount);
            // Compare-and-Set atómico
            const updated = await tx.professionalProfile.update({
                where: { id: profileId },
                data: { verificationStatus: targetStatus },
                select: {
                    id: true,
                    userId: true,
                    verificationStatus: true,
                },
            });
            const result = {
                id: updated.id,
                userId: updated.userId,
                verificationStatus: updated.verificationStatus,
                previousStatus: profile.verificationStatus,
            };
            if (afterTransition)
                await afterTransition(result, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
            return result;
        };
        if (txClient) {
            return run(txClient);
        }
        return prisma_1.default.$transaction((tx) => run(tx));
    }
    /**
     * Reconcilia de manera atómica bajo row-level lock (FOR UPDATE) la revocación de especialidades:
     * 1. Adquiere el bloqueo pesimista en PostgreSQL para serializar aprobaciones o revisiones concurrentes.
     * 2. Relee el estado bajo el lock.
     * 3. Si el estado es REJECTED (terminal), PENDING o ya SUSPENDED, no transiciona a SUSPENDED.
     * 4. Si el estado es APPROVED y no quedan especialidades aprobadas, actualiza a SUSPENDED.
     */
    async reconcileSpecialtyRevocation(profileId, specialtyChecker, txClient) {
        const tx = txClient || prisma_1.default;
        // Row lock FOR UPDATE obligatorio: serializa la reconciliación con transiciones concurrentes
        const rows = await tx.$queryRaw `
      SELECT id, "verificationStatus"
      FROM "ProfessionalProfile"
      WHERE id = ${profileId}
      FOR UPDATE
    `;
        const profile = Array.isArray(rows) && rows.length > 0 ? rows[0] : null;
        if (!profile) {
            return { profileSuspended: false, previousStatus: "PENDING" };
        }
        if (profile.verificationStatus !== "APPROVED") {
            return {
                profileSuspended: false,
                previousStatus: profile.verificationStatus,
            };
        }
        const remainingApproved = await specialtyChecker.countApprovedSpecialties(profileId, tx);
        if (remainingApproved === 0) {
            await tx.professionalProfile.update({
                where: { id: profileId },
                data: { verificationStatus: "SUSPENDED" },
            });
            return {
                profileSuspended: true,
                previousStatus: profile.verificationStatus,
            };
        }
        return {
            profileSuspended: false,
            previousStatus: profile.verificationStatus,
        };
    }
    // ───────────────────────────────────────────────────────────────────────────
    // Flujo dedicado de zona horaria (Fase 6, D0-9)
    // ───────────────────────────────────────────────────────────────────────────
    /// Lookup del id de perfil por usuario. Lectura simple: admite ejecutarse fuera de transacción.
    async findProfileIdByUserId(userId, txContext) {
        const db = (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
        const profile = await db.professionalProfile.findUnique({
            where: { userId },
            select: { id: true },
        });
        return profile ? profile.id : null;
    }
    /// Cuenta las citas activas (`PENDING`/`CONFIRMED`) cuyo instante de fin es posterior a `at`.
    ///
    /// Prefiere el instante autoritativo `endsAt`; para filas legacy sin instantes replica el mapping
    /// de D0-1 **solo si la fecha es canónica** (medianoche UTC). Las filas no canónicas o con
    /// instantes mixtos NO se evalúan aquí —no pueden datarse— y se reportan por
    /// `countUnresolvedActiveAppointments`, en coherencia con `appointmentInstants` (P2). Se ejecuta
    /// dentro de la transacción protegida por el row lock del perfil.
    async countActiveAppointmentsEndingAfter(profileId, at, txContext) {
        const db = this.requireTransactionalClient(txContext, "countActiveAppointmentsEndingAfter");
        const rows = await db.$queryRaw `
      SELECT COUNT(*)::int AS count
      FROM "Appointment"
      WHERE "professionalProfileId" = ${profileId}
        AND "status" IN ('PENDING', 'CONFIRMED')
        AND (
              "endsAt" > ${at}
              OR (
                "endsAt" IS NULL
                AND "startsAt" IS NULL
                AND "date" = date_trunc('day', "date")
                AND ("date" + ("endMin" * INTERVAL '1 minute')) AT TIME ZONE 'UTC' > ${at}
              )
            )
    `;
        return rows[0]?.count ?? 0;
    }
    /// Cuenta las citas activas (`PENDING`/`CONFIRMED`) cuyos instantes no pueden datarse: filas sin
    /// `startsAt`/`endsAt` cuya fecha no es canónica (no medianoche UTC), o con un solo instante
    /// presente (mixto). Son las mismas filas que la migración de Fase 6 dejó pendientes de
    /// resolución manual; bloquear el cambio de zona evita reinterpretarlas. Se ejecuta dentro de la
    /// transacción protegida por el row lock del perfil.
    async countUnresolvedActiveAppointments(profileId, txContext) {
        const db = this.requireTransactionalClient(txContext, "countUnresolvedActiveAppointments");
        const rows = await db.$queryRaw `
      SELECT COUNT(*)::int AS count
      FROM "Appointment"
      WHERE "professionalProfileId" = ${profileId}
        AND "status" IN ('PENDING', 'CONFIRMED')
        AND (
              (("startsAt" IS NULL) <> ("endsAt" IS NULL))
              OR (
                "startsAt" IS NULL
                AND "endsAt" IS NULL
                AND "date" <> date_trunc('day', "date")
              )
            )
    `;
        return rows[0]?.count ?? 0;
    }
    /// Fija la zona horaria IANA del perfil. Debe ejecutarse bajo el row lock (D0-9).
    async setTimeZone(profileId, timeZone, txContext) {
        const db = this.requireTransactionalClient(txContext, "setTimeZone");
        return db.professionalProfile.update({
            where: { id: profileId },
            data: { timeZone },
            select: { id: true, timeZone: true },
        });
    }
    /// Exige un `TransactionContext` válido y extrae su cliente transaccional. No permite el
    /// fallback al cliente global: el `FOR UPDATE` debe ejecutarse dentro de la unidad de trabajo.
    requireTransactionalClient(txContext, operation) {
        if (!txContext) {
            throw new prisma_transaction_context_1.InvalidTransactionContextError(`[Profiles] ${operation} requiere un TransactionContext activo. ` +
                "Se rechazó el fallback al cliente Prisma global para no ejecutar la operación fuera de la transacción prevista.");
        }
        return (0, prisma_transaction_context_1.extractPrismaClientFromContext)(txContext);
    }
}
exports.PrismaProfessionalProfileRepository = PrismaProfessionalProfileRepository;
