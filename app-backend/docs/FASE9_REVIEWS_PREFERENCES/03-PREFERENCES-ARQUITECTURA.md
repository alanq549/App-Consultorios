# Fase 9 — Preferences: plano arquitectónico

## Contexto y propiedad

`preferences` es dueño de configuración de experiencia personal por usuario. El modelo actual `CustomConfig` con `userId` único respalda este alcance. Preferences no es Identity ni un contenedor para toda configuración del sistema.

La configuración organizacional de tenant no se agrega a `CustomConfig`: requiere un futuro agregado independiente con ownership, membership, permisos, precedencia y retención definidos. `notificationsEnabled` no debe duplicar las preferencias/consentimiento por canal o categoría que D8-5 asigna al bounded context Notifications.

## Agregado e invariantes propuestos

- Un `PersonalPreferences` por `userId`; el actor solo puede leer/modificar su propia configuración salvo permiso administrativo explícito aprobado.
- La identidad se representa por ID/contrato, no por cargar la entidad Prisma `User`.
- Defaults deterministas para usuarios nuevos. Lecturas de preferencias ausentes siguen la regla aprobada (crear default idempotente o devolver default sin persistir); no ocultar errores de infraestructura con fallback.
- `language`, `theme`, `layout` y settings de experiencia usan value objects/enums propios del dominio, no enums generados por Prisma en DTOs públicos.
- No aceptar JSON arbitrario ni `any`. Mantener solo claves de preferencias permitidas, tipadas, con versión de esquema; campos desconocidos se conservan temporalmente en migración o se reportan, no se borran silenciosamente.
- Preferences no guarda credenciales, roles, permisos, tenant resolution, política comercial ni consentimiento de notificaciones.
- Updates son parciales, validados, idempotentes cuando aplique y no pueden alterar `userId`, ownership ni scope.

## Capas hexagonales sugeridas

```text
preferences/
  domain/
    personal-preferences.ts
    preferences-schema-version.ts
    value-objects/
    repositories/personal-preferences.repository.ts
  application/
    use-cases/get-my-preferences.use-case.ts
    use-cases/update-my-preferences.use-case.ts
    use-cases/ensure-default-preferences.use-case.ts
    ports/personal-preferences.repository.ts
    ports/preferences-provisioning.port.ts
    dto/
  infrastructure/
    prisma/prisma-personal-preferences.repository.ts
  http/
    preferences.controller.ts
    preferences.routes.ts
    preferences.schemas.ts
    preferences.presenter.ts
```

La capa HTTP autentica y entrega actor ID al caso de uso. El caso de uso decide ownership. Infrastructure es la única capa que importa Prisma. Composition root integra routers y provisioning.

El middleware `requireRole` puede aplicar restricciones gruesas por rol, pero no sustituye la autorización de propiedad: los casos de uso siempre derivan el `userId` objetivo del actor autenticado y no aceptan un usuario arbitrario del body o query.

## Onboarding y transacción

- El registro actual crea `CustomConfig` junto a otros modelos. La extracción no debe romper atomicidad ni hacer que Identity conozca la implementación de Preferences.
- Definir un `PreferencesProvisioningPort` para inicializar defaults, invocado por el coordinador de onboarding con un contexto de transacción abstracto según ADR_REGISTRATION_ONBOARDING.
- No exportar `Prisma.TransactionClient` por puertos públicos ni iniciar una transacción anidada. Si el coordinador compartido no es viable, documentar una alternativa idempotente/reparable antes de cambiar el comportamiento.
- `ensure-default-preferences` es idempotente y nunca sobrescribe preferencias existentes al reintentar un onboarding.

## Migración de `CustomConfig`

1. Mapear campos actuales de `CustomConfig` a preferencias personales preservando `userId`, valor y timestamp.
2. Resolver D9-10 para `notificationsEnabled` con backfill conservador a la autoridad de Notifications: en el alcance actual, `false` migra a opt-out explícito de email opcional; no afecta in-app ni habilita push/SMS. `true` migra a estado neutral sin consentimiento de email; nunca se interpreta como opt-in. La evidencia de origen/backfill queda auditable hasta validar el cutover; después Notifications es la única autoridad y el booleano legacy deja de leerse/escribirse.
3. Inventariar JSON existente, validar contra esquema versionado y clasificar claves desconocidas; no eliminar datos sin una decisión explícita.
4. Añadir adaptador de compatibilidad para `/api/config/me` y para el composer `/users/me` durante transición, con response DTO explícito.
5. Backfill idempotente, validar conteos/valores y ejecutar cutover/rollback documentado. Retirar tabla/columnas legacy solo con evidencia y aprobación de migración.

## Fuera de alcance

- Preferencias/configuración a nivel tenant.
- Consentimiento de email, push o SMS; opt-out y categorías de Notifications siguen en Notifications.
- Feature flags globales, credenciales, configuración de providers y políticas de negocio.
- Arbitrary JSON, custom scripts y estructura configurable por cliente sin esquema.

