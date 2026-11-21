"use strict";
/// ARCHIVO: src/modules/catalog/application/ports/offer-write-context.port.ts
/// Puerto de autorización de escritura de ofertas (D4).
/// Catalog delega en Profiles la resolución del estado del perfil, la membresía del usuario en el
/// tenant y la afiliación activa, sin conocer sus tablas.
///
/// Se resuelve todo el contexto en una sola llamada porque las tres condiciones proceden del mismo
/// agregado (Profiles) y deben evaluarse de forma coherente dentro de la misma unidad de trabajo.
Object.defineProperty(exports, "__esModule", { value: true });
