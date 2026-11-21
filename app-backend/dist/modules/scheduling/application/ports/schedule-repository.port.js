"use strict";
/// ARCHIVO: src/modules/scheduling/application/ports/schedule-repository.port.ts
/// Puerto transaccional de gestión de bloques de agenda (contexto Scheduling, Fase 6 Misión 3).
///
/// Todas las operaciones exigen un `TransactionContext` activo: el CRUD de horarios se ejecuta bajo
/// el mismo lock de perfil (`lockProfessionalProfileForUpdate`) que las reservas y las mutaciones de
/// horario/zonas, de modo que ninguna lectura/escritura quede fuera de la unidad serializada. La
/// agenda es profile-owned y tenant-neutral (D0-3): no se particiona por tenant.
Object.defineProperty(exports, "__esModule", { value: true });
