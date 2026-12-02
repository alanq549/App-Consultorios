import assert from "node:assert/strict";
import test from "node:test";
import {
  getCheckoutReturnDestination,
  getCheckoutReturnPresentation,
} from "./checkout-return-state.ts";

for (const status of ["EXPIRED", "CONSUMED"]) {
  test(`${status} con conciliación prioriza revisión y bloquea otro pago`, () => {
    const view = getCheckoutReturnPresentation({
      status,
      payment: { attemptStatus: "APPROVED", eligibilityStatus: "RECONCILIATION_REQUIRED" },
    }, false, null);

    assert.equal(view.title, "Pago en revisión");
    assert.match(view.message, /No vuelvas a pagar ni inicies otra reserva/);
    assert.equal(view.canRetry, false);
    assert.equal(view.canRefresh, true);
  });
}

test("hold expirado sin conciliación muestra expiración y no habilita acciones de pago", () => {
  const view = getCheckoutReturnPresentation({ status: "EXPIRED", payment: null }, false, null);
  assert.equal(view.title, "La retención venció");
  assert.equal(view.canRetry, false);
  assert.equal(view.canRefresh, false);
});

test("hold consumido sin conciliación muestra confirmación", () => {
  const view = getCheckoutReturnPresentation({ status: "CONSUMED", payment: null }, false, null);
  assert.equal(view.title, "Pago confirmado");
  assert.equal(view.canRetry, false);
  assert.equal(view.canRefresh, false);
});

test("pago rechazado en hold activo permite reintentar y consultar", () => {
  const view = getCheckoutReturnPresentation({
    status: "HELD",
    payment: { attemptStatus: "REJECTED", eligibilityStatus: "OPEN" },
  }, false, null);
  assert.equal(view.canRetry, true);
  assert.equal(view.canRefresh, true);
});

test("destino de regreso envía al panel o citas cuando hay sesión activa y a home en invitado", () => {
  assert.deepEqual(getCheckoutReturnDestination("CLIENT", "CONSUMED"), {
    to: "/client/appointments",
    label: "Ver mis citas",
  });
  assert.deepEqual(getCheckoutReturnDestination("CLIENT", "HELD"), {
    to: "/client/dashboard",
    label: "Ir a mi panel",
  });
  assert.deepEqual(getCheckoutReturnDestination("PROFESSIONAL", "CONSUMED"), {
    to: "/professional/dashboard",
    label: "Ir a mi panel",
  });
  assert.deepEqual(getCheckoutReturnDestination(null, "CONSUMED"), {
    to: "/",
    label: "Volver al inicio",
  });
});
