# Resolución de checkout incierto

El endpoint administrativo permite recuperar un intento `OUTCOME_UNKNOWN` solo después de confirmar en la cuenta de Mercado Pago que no se creó la preferencia ni existe un pago asociado.

```http
POST /api/payments/admin/attempts/{attemptId}/resolve-unknown
Authorization: Bearer <token de ADMIN>
Content-Type: application/json

{"evidence":"Ticket MP-123: soporte confirmó que la preferencia no fue creada; revisado el 2026-12-01"}
```

La evidencia debe tener entre 12 y 1000 caracteres. El backend verifica que el intento no tenga `providerPreferenceId` ni `providerPaymentId`, adquiere el lock compartido del slot y registra actor, intento, intent, acción, evidencia y fecha en `PaymentAttemptResolutionAudit`. PostgreSQL impide modificar o borrar esos registros.

Si el hold continúa `HELD` y vigente, el intento se marca `REJECTED` y la elegibilidad vuelve a `OPEN`, de modo que el siguiente checkout puede crear un intento nuevo. Si el hold ya venció o fue consumido, la elegibilidad queda `RESOLVED` y no se habilita otro checkout. Si Mercado Pago muestra una preferencia o pago, el endpoint rechaza la operación: no se debe afirmar que no fue creado; debe investigarse y reconciliarse por el flujo del webhook.

La ruta requiere rol `ADMIN`. No registra credenciales ni tokens del proveedor.
