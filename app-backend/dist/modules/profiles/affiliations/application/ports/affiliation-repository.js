"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/ports/affiliation-repository.ts
/// 
/// Propósito: Definir la interfaz (contrato) para la persistencia de afiliaciones en la base de datos.
/// 
/// ¿Qué es y para qué sirve?
/// Es el puerto que define cómo interactuar con el almacenamiento de afiliaciones. 
/// Garantiza dos principios clave de la arquitectura:
/// 1. Tenant Scope obligatorio: Todas las búsquedas requieren `tenantId` para evitar fuga de datos entre sedes.
/// 2. Control de Concurrencia (Compare-and-Set): Previene condiciones de carrera al actualizar estados.
Object.defineProperty(exports, "__esModule", { value: true });
