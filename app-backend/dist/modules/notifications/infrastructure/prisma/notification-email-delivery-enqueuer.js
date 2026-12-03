"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.enqueueApprovedEmailDelivery = enqueueApprovedEmailDelivery;
async function enqueueApprovedEmailDelivery(tx, input) {
    const approved = new Set((process.env.NOTIFICATION_EMAIL_APPROVED_TYPES ?? "").split(",").map((value) => value.trim()).filter(Boolean));
    if (!approved.has(input.type))
        return false;
    const preference = await tx.notificationPreference.findUnique({
        where: { userId_channel_type: { userId: input.userId, channel: "EMAIL", type: input.type } },
        select: { enabled: true, consentAt: true },
    });
    if (!preference?.enabled || !preference.consentAt)
        return false;
    await tx.notificationDelivery.createMany({
        data: [{ sourceEventId: input.sourceEventId, userId: input.userId, notificationId: input.notificationId, channel: "EMAIL", template: input.type, templateVersion: 1 }],
        skipDuplicates: true,
    });
    return true;
}
