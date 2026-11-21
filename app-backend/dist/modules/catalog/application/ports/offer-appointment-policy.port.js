"use strict";
/// ARCHIVO: src/modules/catalog/application/ports/offer-appointment-policy.port.ts
/// Puerto de lectura de citas para la política de inmutabilidad y desactivación (D5).
///
/// Catalog no importa el módulo Appointments ni su Prisma: declara la necesidad de lectura y el
/// Composition Root provee el adaptador (sondeo temporal read-only hasta que Appointments exponga
/// su contrato en una fase posterior).
Object.defineProperty(exports, "__esModule", { value: true });
