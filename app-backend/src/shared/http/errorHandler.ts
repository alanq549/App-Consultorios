/// ARCHIVO: src/shared/http/errorHandler.ts
/// Middleware global de Express para capturar y formatear todos los errores del sistema.

import { Request, Response, NextFunction } from "express";
import { ZodError } from "zod";
import { AppError } from "../errors/AppError";
import { MulterError } from "multer";
import { safeOperationalErrorCode } from "@/shared/observability/safe-operational-error-code";
import { currentRequestId } from "@/shared/observability/request-context";

export function errorHandler(
  err: any,
  req: Request,
  res: Response,
  next: NextFunction,
) {
  // Maneja fallos de validación de esquemas Zod (datos enviados por el cliente)
  if (err instanceof ZodError) {
    return res.status(400).json({
      message: "Datos inválidos",
      errors: err.issues,
    });
  }

  // Maneja errores de negocio conocidos creados con nuestra clase AppError
  if (err instanceof AppError) {
    if ("retryAfterSeconds" in err && typeof (err as any).retryAfterSeconds === "number") {
      res.setHeader("Retry-After", String((err as any).retryAfterSeconds));
    }
    return res.status(err.statusCode).json({
      message: err.message,
    });
  }

  // Maneja registros duplicados en la base de datos desde Prisma (ej. email ya registrado)
  if (err?.code === "P2002") {
    return res.status(409).json({
      message: "Recurso duplicado",
    });
  }

  // Maneja fallos en la carga o procesamiento de archivos cargados con Multer
  if (err instanceof MulterError) {
    return res.status(400).json({
      message: "Error al subir archivo",
    });
  }

  // Registra en consola cualquier error inesperado o no controlado (bugs, caídas de BD)
  console.error("[HTTP] Unhandled request failure", {
    requestId: currentRequestId(),
    code: safeOperationalErrorCode(err, "UNKNOWN_HTTP_ERROR"),
  });

  // Respuesta genérica de seguridad para no exponer detalles internos al cliente
  return res.status(500).json({
    message: "Error interno del servidor",
  });
}
