"use strict";
/// ARCHIVO: src/modules/profiles/application/ports/professional-time-zone-repository.port.ts
/// Puerto focalizado del flujo dedicado de zona horaria (Fase 6, D0-9).
///
/// Se separa de `ProfessionalProfileRepository` (interfaz amplia) por segregación de interfaces:
/// el caso de uso solo necesita localizar el perfil, contar citas activas y fijar la zona.
///
/// Los métodos que participan de la unidad de trabajo exigen un `TransactionContext` activo: el
/// row lock de `ProfessionalProfile` (`FOR UPDATE`) se adquiere en el caso de uso y protege la
/// lectura de citas activas y la escritura de la zona contra concurrencia con reservas y CRUD de
/// agenda (D0-9). Degradar al cliente global anularía el bloqueo.
Object.defineProperty(exports, "__esModule", { value: true });
