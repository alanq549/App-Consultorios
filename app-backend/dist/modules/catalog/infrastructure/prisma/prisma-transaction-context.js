"use strict";
/// ARCHIVO: src/modules/catalog/infrastructure/prisma/prisma-transaction-context.ts
/// Adaptador de persistencia de Catalog que utiliza la abstracción transversal
/// compartida en `@/shared/database/prisma-transaction-context`.
///
/// Mantiene la compatibilidad interna del contexto Catalog sin exponer
/// adaptadores de persistencia en la API pública del módulo.
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrismaTransactionRunner = exports.CatalogTransactionError = exports.extractPrismaClient = exports.createPrismaTransactionContext = void 0;
var prisma_transaction_context_1 = require("../../../../src/shared/database/prisma-transaction-context");
Object.defineProperty(exports, "createPrismaTransactionContext", { enumerable: true, get: function () { return prisma_transaction_context_1.createPrismaTransactionContext; } });
Object.defineProperty(exports, "extractPrismaClient", { enumerable: true, get: function () { return prisma_transaction_context_1.extractPrismaClientFromContext; } });
Object.defineProperty(exports, "CatalogTransactionError", { enumerable: true, get: function () { return prisma_transaction_context_1.InvalidTransactionContextError; } });
Object.defineProperty(exports, "PrismaTransactionRunner", { enumerable: true, get: function () { return prisma_transaction_context_1.PrismaTransactionRunner; } });
