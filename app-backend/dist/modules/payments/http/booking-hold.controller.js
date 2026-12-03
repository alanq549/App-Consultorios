"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.BookingHoldController = exports.CreateBookingHoldSchema = void 0;
const zod_1 = require("zod");
const guest_hold_token_1 = require("./guest-hold-token");
const IDEMPOTENCY_KEY_PATTERN = /^[A-Za-z0-9_-]{43}$/;
exports.CreateBookingHoldSchema = zod_1.z.object({
    professionalProfileId: zod_1.z.number().int().positive(),
    serviceId: zod_1.z.number().int().positive(),
    date: zod_1.z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Formato de fecha inválido (YYYY-MM-DD)"),
    startMin: zod_1.z.number().int().min(0).max(1439),
    // La clave es también una credencial de recuperación: el cliente debe generarla con CSPRNG.
    idempotencyKey: zod_1.z.string().regex(IDEMPOTENCY_KEY_PATTERN).refine((key) => {
        const decoded = Buffer.from(key, "base64url");
        return decoded.toString("base64url") === key && new Set(decoded).size >= 16;
    }),
    guestName: zod_1.z.string().trim().min(1).max(120).optional(),
    guestEmail: zod_1.z.string().trim().email().optional(),
    guestPhone: zod_1.z.string().trim().min(7).max(30).optional(),
});
class BookingHoldController {
    constructor(createHoldUseCase, holdRepository, checkoutUseCase, paymentCheckoutRepository) {
        this.createHoldUseCase = createHoldUseCase;
        this.holdRepository = holdRepository;
        this.checkoutUseCase = checkoutUseCase;
        this.paymentCheckoutRepository = paymentCheckoutRepository;
        this.create = async (req, res, next) => {
            try {
                const tenantId = res.locals.tenantId;
                if (!tenantId) {
                    res.status(400).json({
                        success: false,
                        message: "Se requiere un tenant válido especificado en X-Tenant-ID.",
                    });
                    return;
                }
                const body = exports.CreateBookingHoldSchema.parse(req.body);
                const clientUserId = req.user?.id ?? null;
                if (clientUserId === null && !body.guestName) {
                    res.status(400).json({
                        success: false,
                        message: "Se requiere guestName para crear un BookingHold de invitado.",
                    });
                    return;
                }
                // Token opaco independiente para holds guest, derivado de forma determinista
                // y criptográficamente segura (HMAC-SHA256) a partir de la idempotencyKey y el tenantId.
                // Solo se persiste su hash SHA-256 en base de datos.
                const guestTokens = clientUserId === null
                    ? (0, guest_hold_token_1.getGuestHoldTokenCandidates)(tenantId, body.idempotencyKey)
                    : null;
                const guestAccessTokenHash = guestTokens ? (0, guest_hold_token_1.hashGuestHoldToken)(guestTokens.activeToken) : null;
                const hold = await this.createHoldUseCase.execute({
                    professionalProfileId: body.professionalProfileId,
                    serviceId: body.serviceId,
                    date: body.date,
                    startMin: body.startMin,
                    tenantId,
                    clientUserId,
                    guestIdentity: clientUserId === null && body.guestName
                        ? {
                            name: body.guestName,
                            email: body.guestEmail ?? null,
                            phone: body.guestPhone ?? null,
                        }
                        : null,
                    guestAccessTokenHash,
                    idempotencyKey: body.idempotencyKey,
                });
                // Recuperación segura del acceso guest: el cliente que posee la idempotencyKey legítima
                // y reproduce la misma reserva puede recuperar de forma segura su holdToken si se perdió
                // la respuesta HTTP inicial, sin exponerlo a terceros que no posean dicha clave.
                const expectedGuestTokenHash = hold.guestAccessTokenHash;
                const recoveredHoldToken = guestTokens !== null &&
                    expectedGuestTokenHash !== null &&
                    guestTokens.candidates.find((token) => (0, guest_hold_token_1.guestHoldTokenMatchesHash)(token, expectedGuestTokenHash));
                res.status(201).json({
                    success: true,
                    data: {
                        id: hold.id,
                        ...(recoveredHoldToken ? { holdToken: recoveredHoldToken } : {}),
                        status: hold.status,
                        heldExpiresAt: hold.heldExpiresAt.toISOString(),
                        expiryPendingUntil: hold.expiryPendingUntil.toISOString(),
                        version: hold.version,
                        slot: hold.slot,
                        commercialSnapshot: hold.commercialSnapshot,
                    },
                });
            }
            catch (err) {
                next(err);
            }
        };
        this.getById = async (req, res, next) => {
            try {
                const { id } = req.params;
                const tenantId = res.locals.tenantId;
                const clientUserId = req.user?.id;
                // Token opaco que el cliente recibe al crear el hold (devuelto en el POST).
                // Permite que un flujo guest lea su propio hold sin sesión de usuario.
                const holdToken = req.headers["x-hold-token"];
                const hold = await this.holdRepository.findHoldById(id);
                if (!hold) {
                    res.status(404).json({ success: false, message: "BookingHold no encontrado" });
                    return;
                }
                // P1-aislamiento tenant: el hold debe pertenecer al tenant de la solicitud
                if (tenantId !== undefined && hold.tenantId !== tenantId) {
                    res.status(403).json({ success: false, message: "No autorizado para acceder a este BookingHold" });
                    return;
                }
                // P1-aislamiento titular:
                // Caso A — hold de usuario autenticado: debe haber sesión con el mismo userId
                if (hold.clientUserId !== null) {
                    if (clientUserId === undefined) {
                        // Hold de usuario pero la solicitud es anónima
                        res.status(401).json({ success: false, message: "Se requiere autenticación para acceder a este BookingHold" });
                        return;
                    }
                    if (clientUserId !== hold.clientUserId) {
                        res.status(403).json({ success: false, message: "No autorizado para acceder a este BookingHold" });
                        return;
                    }
                }
                else {
                    // Caso B — hold guest: siempre se requiere un X-Hold-Token válido cuyo hash SHA-256
                    // coincida con el guestAccessTokenHash almacenado en el hold.
                    if (!holdToken ||
                        !hold.guestAccessTokenHash ||
                        !(0, guest_hold_token_1.guestHoldTokenMatchesHash)(holdToken, hold.guestAccessTokenHash)) {
                        res.status(401).json({
                            success: false,
                            message: "Se requiere X-Hold-Token válido para acceder a un BookingHold guest",
                        });
                        return;
                    }
                }
                const paymentAttempt = await this.paymentCheckoutRepository?.findLatestForBookingHold(hold.id);
                res.status(200).json({
                    success: true,
                    data: {
                        id: hold.id,
                        status: hold.status,
                        heldExpiresAt: hold.heldExpiresAt.toISOString(),
                        expiryPendingUntil: hold.expiryPendingUntil.toISOString(),
                        version: hold.version,
                        consumedAt: hold.consumedAt?.toISOString() ?? null,
                        releasedAt: hold.releasedAt?.toISOString() ?? null,
                        slot: hold.slot,
                        commercialSnapshot: hold.commercialSnapshot,
                        payment: paymentAttempt ? {
                            attemptStatus: paymentAttempt.attemptStatus,
                            eligibilityStatus: paymentAttempt.eligibilityStatus,
                        } : null,
                    },
                });
            }
            catch (err) {
                next(err);
            }
        };
        this.createCheckout = async (req, res, next) => {
            try {
                if (!this.checkoutUseCase) {
                    throw new Error("BookingHold checkout no está configurado.");
                }
                const tenantId = res.locals.tenantId;
                if (!tenantId) {
                    res.status(400).json({
                        success: false,
                        message: "Se requiere un tenant válido especificado en X-Tenant-ID.",
                    });
                    return;
                }
                const result = await this.checkoutUseCase.execute({
                    holdId: req.params.id,
                    tenantId,
                    clientUserId: req.user?.id ?? null,
                    holdToken: typeof req.headers["x-hold-token"] === "string"
                        ? req.headers["x-hold-token"]
                        : undefined,
                });
                res.status(result.replayed ? 200 : 201).json({
                    success: true,
                    data: {
                        checkoutUrl: result.checkoutUrl,
                        expiresAt: result.expiresAt.toISOString(),
                    },
                });
            }
            catch (err) {
                next(err);
            }
        };
    }
}
exports.BookingHoldController = BookingHoldController;
