export type CheckoutReturnPayment = {
  attemptStatus: string;
  eligibilityStatus: string;
};

export type CheckoutReturnHold = {
  status: string;
  payment?: CheckoutReturnPayment | null;
} | null;

export function getCheckoutReturnPresentation(
  hold: CheckoutReturnHold,
  loading: boolean,
  error: string | null,
) {
  const reconciliationRequired = hold?.payment?.eligibilityStatus === "RECONCILIATION_REQUIRED";
  const terminal = hold?.status === "CONSUMED" || hold?.status === "EXPIRED";
  const canRetry = !loading && !error && !reconciliationRequired && hold?.status === "HELD" &&
    (!hold.payment || ["REJECTED", "CANCELLED", "EXPIRED"].includes(hold.payment.attemptStatus)) &&
    (!hold.payment || hold.payment.eligibilityStatus === "OPEN");
  const canRefresh = !loading && !!hold && (!terminal || reconciliationRequired);

  let title = "Consultando el pago";
  let message = "Estamos verificando el estado de tu reserva directamente con el servidor.";
  if (error) {
    title = "No pudimos consultar el pago";
    message = error;
  } else if (!loading && reconciliationRequired) {
    title = "Pago en revisión";
    message = "El servidor está conciliando el resultado. No vuelvas a pagar ni inicies otra reserva mientras se revisa.";
  } else if (!loading && hold?.status === "CONSUMED") {
    title = "Pago confirmado";
    message = "El servidor confirmó el pago y registró tu reserva.";
  } else if (!loading && hold?.status === "EXPIRED") {
    title = "La retención venció";
    message = "El horario ya no está reservado. Inicia una nueva reserva para revisar su disponibilidad.";
  } else if (!loading && hold?.payment?.attemptStatus === "APPROVED") {
    title = "Pago aprobado";
    message = "El servidor registró la aprobación. Estamos terminando de actualizar la reserva.";
  } else if (!loading && hold?.payment?.attemptStatus === "PENDING") {
    title = "Pago pendiente";
    message = "Mercado Pago aún no ha confirmado el resultado. Puedes consultar de nuevo en unos momentos.";
  } else if (!loading && canRetry) {
    title = hold.payment ? "El pago no se completó" : "Reserva retenida";
    message = "El horario sigue retenido. Puedes reintentar el pago de esta misma reserva.";
  } else if (!loading && hold?.payment?.attemptStatus === "OUTCOME_UNKNOWN") {
    title = "Pago en conciliación";
    message = "El resultado requiere revisión del servidor. Conservamos el intento para no crear otro cobro.";
  } else if (!loading && hold?.status === "EXPIRY_PENDING") {
    title = "Reserva en conciliación";
    message = "El servidor está cerrando la retención de forma segura. No vuelvas a pagar por ahora.";
  }

  return { title, message, canRetry, canRefresh };
}

export function getCheckoutReturnDestination(
  role?: string | null,
  holdStatus?: string | null,
): { to: string; label: string } {
  if (role === "CLIENT") {
    return holdStatus === "CONSUMED"
      ? { to: "/client/appointments", label: "Ver mis citas" }
      : { to: "/client/dashboard", label: "Ir a mi panel" };
  }
  if (role === "PROFESSIONAL") {
    return { to: "/professional/dashboard", label: "Ir a mi panel" };
  }
  if (role === "ADMIN") {
    return { to: "/admin/dashboard", label: "Ir al panel" };
  }
  return { to: "/", label: "Volver al inicio" };
}
