// src/core/prisma.ts
import { PrismaClient } from "@prisma/client";

/// Vitest debe conectarse siempre a la URL explícita de test. Pasarla al constructor evita que el
/// Prisma engine dependa de que `DATABASE_URL_psg` se propague al worker del runner y evita que una
/// prueba escriba en la base de la aplicación por una variable de entorno mal seleccionada.
const testDatabaseUrl = process.env.VITEST
  ? process.env.TEST_DATABASE_URL_PSG
  : undefined;
const prisma = new PrismaClient(
  testDatabaseUrl
    ? { datasources: { db: { url: testDatabaseUrl } } }
    : undefined,
);
export default prisma;
