"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.AuthService = void 0;
/// src/modules/auth/auth.service.ts
const bcrypt_1 = __importDefault(require("bcrypt"));
const crypto_1 = __importDefault(require("crypto"));
const prisma_1 = __importDefault(require("../../src/shared/database/prisma"));
const client_1 = require("@prisma/client");
const auth_mail_1 = require("./auth.mail");
const media_1 = require("../../src/core/config/media");
const AppError_1 = require("../../src/shared/errors/AppError");
const prisma_transaction_context_1 = require("../../src/shared/database/prisma-transaction-context");
const safe_operational_error_code_1 = require("@/shared/observability/safe-operational-error-code");
class AuthService {
    /**
     * Inyecta dependencias desde el Composition Root de aplicación (src/app.wiring.ts).
     * Mantiene al módulo Auth desacoplado del wiring global y de implementaciones concretas.
     */
    static injectDependencies(deps) {
        AuthService.dependencies = deps;
    }
    static getCatalogTaxonomy(override) {
        const contract = override ?? AuthService.dependencies?.catalogTaxonomy;
        if (!contract) {
            throw new Error("[AuthService] CatalogTaxonomyContract no ha sido inyectado. " +
                "Asegúrese de conectar las dependencias desde el composition root.");
        }
        return contract;
    }
    static getNotificationPublisher() {
        const publisher = AuthService.dependencies?.notifications;
        if (!publisher)
            throw new Error("[AuthService] NotificationEventPublisherPort no ha sido inyectado.");
        return publisher;
    }
    // registro con creación de perfil y envío de email de verificación
    static async register(data, depsOverride) {
        const { email, password, role, profile } = data;
        const hashed = await bcrypt_1.default.hash(password, 10);
        const catalogTaxonomy = AuthService.getCatalogTaxonomy(depsOverride?.catalogTaxonomy);
        try {
            const { user, token } = await prisma_1.default.$transaction(async (tx) => {
                const user = await tx.user.create({
                    data: { email, password: hashed, role },
                });
                if (role === client_1.Role.CLIENT) {
                    await tx.clientProfile.create({
                        data: {
                            userId: user.id,
                            name: profile.name,
                            lastName: profile.lastName,
                            phone: profile.phone,
                            avatar: media_1.DEFAULT_AVATAR,
                        },
                    });
                }
                else if (role === client_1.Role.PROFESSIONAL) {
                    if (!profile.specialtyId)
                        throw new Error("Specialty requerida para profesionales");
                    const specialtyExists = await catalogTaxonomy.findActiveById(profile.specialtyId, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
                    if (!specialtyExists)
                        throw new Error("Specialty inválida");
                    await tx.professionalProfile.create({
                        data: {
                            userId: user.id,
                            name: profile.name,
                            lastName: profile.lastName,
                            phone: profile.phone,
                            avatar: media_1.DEFAULT_AVATAR,
                            description: profile.description ?? "",
                            specialties: {
                                create: {
                                    specialtyId: profile.specialtyId,
                                    status: "PENDING", // o APPROVED si decides
                                },
                            },
                        },
                    });
                }
                await AuthService.dependencies.preferences.provision(user.id, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
                const token = crypto_1.default.randomBytes(32).toString("hex");
                const tokenHash = crypto_1.default
                    .createHash("sha256")
                    .update(token)
                    .digest("hex");
                await tx.verificationAttempt.create({
                    data: {
                        userId: user.id,
                        token: tokenHash,
                        expiresAt: new Date(Date.now() + 10 * 60 * 1000),
                    },
                });
                await AuthService.getNotificationPublisher().notifyWelcome(user.id, (0, prisma_transaction_context_1.createPrismaTransactionContext)(tx));
                return { user, token };
            });
            /// enviar email de verificación (token plano, no hash)
            try {
                await (0, auth_mail_1.sendVerificationEmail)(user.email, token);
            }
            catch (err) {
                console.error("[Auth] verification email delivery failed", {
                    code: (0, safe_operational_error_code_1.safeOperationalErrorCode)(err, "UNKNOWN_EMAIL_DELIVERY_ERROR"),
                });
            }
            const response = {
                id: user.id,
                email: user.email,
                role: user.role,
                isVerified: user.isVerified,
                createdAt: user.createdAt,
                updatedAt: user.updatedAt,
            };
            return response;
        }
        catch (err) {
            // Atrapa errores de Prisma y los lanza como AppError
            if (err.code === "P2002") {
                throw new AppError_1.AppError("Correo ya registrado", 409);
            }
            throw err;
        }
    }
}
exports.AuthService = AuthService;
