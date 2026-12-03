"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.NodemailerNotificationChannel = void 0;
const nodemailer_1 = __importDefault(require("nodemailer"));
class NodemailerNotificationChannel {
    async send(email) {
        const { MAIL_USER, MAIL_PASS } = process.env;
        if (!MAIL_USER || !MAIL_PASS)
            throw new Error("NOTIFICATION_SMTP_NOT_CONFIGURED");
        const port = Number(process.env.SMTP_PORT) || 587;
        const transporter = nodemailer_1.default.createTransport({
            host: process.env.SMTP_HOST || "smtp.gmail.com",
            port,
            secure: port === 465,
            auth: { user: MAIL_USER, pass: MAIL_PASS },
            connectionTimeout: 10000,
            greetingTimeout: 10000,
            socketTimeout: 15000,
        });
        const safeText = email.text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]);
        try {
            await transporter.sendMail({
                from: process.env.MAIL_FROM || '"Impulsa Suite" <no-reply@impulsa.com>',
                to: email.to,
                subject: email.subject,
                text: email.text,
                html: `<p>${safeText.replace(/\n/g, "<br>")}</p>`,
                headers: { "X-Notification-Idempotency-Key": email.idempotencyKey },
            });
        }
        finally {
            transporter.close();
        }
    }
}
exports.NodemailerNotificationChannel = NodemailerNotificationChannel;
