import prisma from "@/shared/database/prisma";
import type { Prisma } from "@prisma/client";
import type { TransactionContext } from "@/shared/types/transaction-context";
import { extractPrismaClientFromContext } from "@/shared/database/prisma-transaction-context";
import { AppError } from "@/shared/errors/AppError";

export type PreferencesUpdate = {language?: "ES"|"EN"; theme?: "LIGHT"|"DARK"; layout?: "SIDEBAR"|"TOPBAR"; preferences?: Record<string, never>};
const allowedPreferenceKeys = new Set<string>();

function validate(input: PreferencesUpdate) {
  if (input.preferences && Object.keys(input.preferences).some(key => !allowedPreferenceKeys.has(key))) throw new AppError("La opción de preferencias no está permitida.", 400);
}

export class PreferencesService {
  static async provision(userId: number, txContext: TransactionContext) {
    const db = extractPrismaClientFromContext(txContext) as Prisma.TransactionClient;
    await db.personalPreferences.upsert({where: {userId}, create: {userId}, update: {}});
  }
  static async get(userId: number) {
    const result = await prisma.personalPreferences.findUnique({where: {userId}, select: {id:true,userId:true,language:true,theme:true,layout:true,preferences:true,schemaVersion:true,createdAt:true,updatedAt:true}});
    if (!result) throw new AppError("Preferencias no encontradas.", 404);
    return result;
  }
  static async update(userId: number, data: PreferencesUpdate, txContext?: TransactionContext) {
    validate(data);
    const db = txContext ? extractPrismaClientFromContext(txContext) : prisma;
    const existing = await db.personalPreferences.findUnique({where: {userId}, select: {userId:true}});
    if (!existing) throw new AppError("Preferencias no encontradas.", 404);
    return db.personalPreferences.update({where: {userId}, data: {...data, schemaVersion: 1}});
  }
}
