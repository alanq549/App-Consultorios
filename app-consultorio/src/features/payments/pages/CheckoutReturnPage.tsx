import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  createBookingHoldCheckout,
  recoverBookingHoldFromReturn,
  type BookingHoldResponse,
  type BookingHoldStatusResponse,
} from "@/api/payments.api";
import { useAppSelector } from "@/hooks/auth/useRedux";
import {
  getCheckoutReturnDestination,
  getCheckoutReturnPresentation,
} from "./checkout-return-state";

type CheckoutReturnState = {
  hold: BookingHoldResponse;
  current: BookingHoldStatusResponse;
};

export default function CheckoutReturnPage() {
  const [searchParams] = useSearchParams();
  const holdId = searchParams.get("hold_id");
  const user = useAppSelector((state) => state.auth.user);
  const authStatus = useAppSelector((state) => state.auth.status);
  const scope = useMemo(() => user ? `${user.role}:${user.id}` : "guest", [user]);
  const [state, setState] = useState<CheckoutReturnState | null>(null);
  const [loading, setLoading] = useState(true);
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (authStatus === "checking" || authStatus === "loading") {
      setLoading(true);
      return;
    }
    if (!holdId) {
      setError("No encontramos la referencia de esta reserva.");
      setLoading(false);
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const result = await recoverBookingHoldFromReturn(holdId, scope);
      setState(result);
    } catch {
      setError("No pudimos consultar el estado con el servidor. Conservamos tu intento para que puedas volver a consultar.");
    } finally {
      setLoading(false);
    }
  }, [authStatus, holdId, scope]);

  useEffect(() => { void refresh(); }, [refresh]);

  const retryPayment = async () => {
    if (!state) return;
    setRetrying(true);
    setError(null);
    try {
      const checkout = await createBookingHoldCheckout(state.hold.id, state.hold.holdToken);
      window.location.assign(checkout.checkoutUrl);
    } catch {
      setError("No se pudo reabrir el pago. El intento de reserva se conserva para que puedas volver a intentarlo.");
      setRetrying(false);
    }
  };

  const hold = state?.current;
  const payment = hold?.payment;
  const { title, message, canRetry, canRefresh } = getCheckoutReturnPresentation(hold ?? null, loading, error);
  const destination = getCheckoutReturnDestination(user?.role, hold?.status);

  return (
    <main className="min-h-screen flex items-center justify-center bg-slate-50 dark:bg-neutral-950 px-4 py-12">
      <section className="w-full max-w-xl rounded-3xl border border-slate-200 dark:border-white/10 bg-white dark:bg-neutral-900 p-8 shadow-xl">
        <p className="text-xs font-bold uppercase tracking-widest text-blue-600 dark:text-blue-400">Mercado Pago</p>
        <h1 className="mt-3 text-2xl font-black text-slate-900 dark:text-white">{title}</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600 dark:text-neutral-300">{message}</p>
        {hold && (
          <p className="mt-4 text-xs text-slate-500 dark:text-neutral-400">
            Estado del servidor: reserva {hold.status.toLowerCase()}{payment ? ` · pago ${payment.attemptStatus.toLowerCase()}` : " · pago aún no iniciado"}.
          </p>
        )}
        <div className="mt-7 flex flex-wrap gap-3">
          {canRetry && (
            <button onClick={retryPayment} disabled={retrying} className="rounded-xl bg-blue-600 px-5 py-3 text-sm font-bold text-white disabled:opacity-50">
              {retrying ? "Abriendo Mercado Pago…" : "Reintentar pago"}
            </button>
          )}
          {canRefresh && (
            <button onClick={() => void refresh()} disabled={loading} className="rounded-xl border border-slate-300 dark:border-white/15 px-5 py-3 text-sm font-bold text-slate-700 dark:text-white">
              Consultar estado
            </button>
          )}
          <Link to={destination.to} className="rounded-xl border border-slate-300 dark:border-white/15 px-5 py-3 text-sm font-bold text-slate-700 dark:text-white">
            {destination.label}
          </Link>
        </div>
      </section>
    </main>
  );
}
