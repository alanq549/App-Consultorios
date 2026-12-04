import { runSeeds } from '@/seed';
import app, {  } from '../app';
import "../modules/appointments/appointment.worker"; // 👈 importa tu cron aquí
import "../modules/notifications/notifications.worker";
import "../modules/profiles/infrastructure/certificate-file-cleanup.worker";
import prisma from '@/shared/database/prisma';
import { startBookingHoldCron } from "../modules/payments/booking-hold.worker"; // cron de expiración de BookingHolds
import { MercadoPagoPaymentProviderAdapter } from "../modules/payments/infrastructure/providers/mercado-pago-payment-provider.adapter";


export const startServer = async () => {
  const PORT = process.env.PORT || 3000;
  await runSeeds(); // 👈 todos los seeds aquí

  // Arrancar el cron de expiración de BookingHolds con el adaptador real del proveedor
  const paymentProvider = new MercadoPagoPaymentProviderAdapter();
  startBookingHoldCron(prisma, paymentProvider);

  app.listen(PORT, () => {
    console.log(`🚀 Servidor corriendo en http://localhost:${PORT}`);
    console.log("front: " + process.env.FRONTEND_URL);
  });

};

