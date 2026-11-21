"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/ports/affiliation-revision-repository.ts
/// 
/// Propósito: Definir la interfaz (contrato) para la persistencia de revisiones/propuestas de contenido de afiliaciones.
/// 
/// ¿Qué es y para qué sirve?
/// Es el puerto responsable de gestionar el almacenamiento de las versiones de contenido enviadas por profesionales.
/// Garantiza dos principios clave de la arquitectura:
/// 1. Tenant Scope obligatorio: Todas las consultas y operaciones requieren `tenantId` para evitar fuga de datos entre sedes.
/// 2. Control de Concurrencia (Compare-and-Set): Evita evaluaciones simultáneas en conflicto usando `updateStatusIfCurrent`.
Object.defineProperty(exports, "__esModule", { value: true });
