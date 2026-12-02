import nodemailer from "nodemailer";

export interface NotificationEmail {
  to: string;
  subject: string;
  text: string;
  idempotencyKey: string;
}

export class NodemailerNotificationChannel {
  async send(email: NotificationEmail): Promise<void> {
    const { MAIL_USER, MAIL_PASS } = process.env;
    if (!MAIL_USER || !MAIL_PASS) throw new Error("NOTIFICATION_SMTP_NOT_CONFIGURED");
    const port = Number(process.env.SMTP_PORT) || 587;
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST || "smtp.gmail.com",
      port,
      secure: port === 465,
      auth: { user: MAIL_USER, pass: MAIL_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000,
    });
    const safeText = email.text.replace(/[&<>"']/g, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
    try {
      await transporter.sendMail({
        from: process.env.MAIL_FROM || '"Impulsa Suite" <no-reply@impulsa.com>',
        to: email.to,
        subject: email.subject,
        text: email.text,
        html: `<p>${safeText.replace(/\n/g, "<br>")}</p>`,
        headers: { "X-Notification-Idempotency-Key": email.idempotencyKey },
      });
    } finally {
      transporter.close();
    }
  }
}
