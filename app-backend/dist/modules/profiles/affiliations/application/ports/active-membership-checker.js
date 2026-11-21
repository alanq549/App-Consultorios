"use strict";
/// ARCHIVO: src/modules/profiles/affiliations/application/ports/active-membership-checker.ts
/// 
/// Propósito: Definir la interfaz (contrato) para consultar la membresía activa y el rol de un usuario en un tenant.
/// 
/// ¿Qué es y para qué sirve?
/// Es un puerto de integración especializado entre el módulo de Afiliaciones y el módulo de Membresías/Tenancy.
/// Permite conocer no solo si un usuario tiene acceso activo a una sede o consultorio, sino también
/// su rol específico (OWNER o MEMBER), dato indispensable para resolver el nivel de autoridad en las transiciones.
Object.defineProperty(exports, "__esModule", { value: true });
