"use strict";
/// ARCHIVO: src/modules/catalog/application/ports/catalog-reader.port.ts
/// Contrato público de lectura de ofertas reservables para consumo inter-módulos (Misión 5).
///
/// Desacopla Appointments de la infraestructura Prisma del catálogo: Appointments describe la
/// necesidad de reservar una oferta por identificadores y Catalog aporta el adaptador. La lectura
/// es tenant-aware y verifica la afiliación activa (D3) y la reservabilidad de la oferta (D6).
Object.defineProperty(exports, "__esModule", { value: true });
exports.BOOKABLE_SERVICE_CURRENCY = void 0;
/// Moneda base unificada de la plataforma (D0/D7). El soporte multimoneda queda diferido.
exports.BOOKABLE_SERVICE_CURRENCY = "MXN";
