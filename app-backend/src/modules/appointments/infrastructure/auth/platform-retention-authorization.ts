import { RetentionAuthorizationPort } from "@/modules/appointments/application/ports/retention-authorization.port";
import { GUEST_RETENTION_CAPABILITIES } from "@/modules/appointments/domain/guest-retention";

export interface PlatformRetentionConfig {
  /** IDs de usuario con permiso explícito para GUEST_RETENTION_HOLD */
  holdAllowedUserIds?: number[];
  /** IDs de usuario con permiso explícito para GUEST_RETENTION_RETRY */
  retryAllowedUserIds?: number[];
}

export class PlatformRetentionAuthorization implements RetentionAuthorizationPort {
  private readonly holdAllowedUsers: Set<number>;
  private readonly retryAllowedUsers: Set<number>;

  constructor(config: PlatformRetentionConfig = {}) {
    this.holdAllowedUsers = new Set(config.holdAllowedUserIds ?? []);
    this.retryAllowedUsers = new Set(config.retryAllowedUserIds ?? []);

    // Cargar capacidades desde variables de entorno si existen (ej. GUEST_RETENTION_HOLD_USER_IDS="1,2,3")
    if (process.env.GUEST_RETENTION_HOLD_USER_IDS) {
      process.env.GUEST_RETENTION_HOLD_USER_IDS.split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
        .forEach((id) => this.holdAllowedUsers.add(id));
    }

    if (process.env.GUEST_RETENTION_RETRY_USER_IDS) {
      process.env.GUEST_RETENTION_RETRY_USER_IDS.split(",")
        .map((s) => Number(s.trim()))
        .filter((n) => Number.isInteger(n) && n > 0)
        .forEach((id) => this.retryAllowedUsers.add(id));
    }
  }

  async canHoldOrRelease(actorUserId: number): Promise<boolean> {
    // Rechazo estricto: no se asume por rol ADMIN ni OWNER
    return this.holdAllowedUsers.has(actorUserId);
  }

  async canRetryRetention(actorUserId: number): Promise<boolean> {
    // Rechazo estricto: no se asume por rol ADMIN ni OWNER
    return this.retryAllowedUsers.has(actorUserId);
  }

  grantCapability(userId: number, capability: "GUEST_RETENTION_HOLD" | "GUEST_RETENTION_RETRY"): void {
    if (capability === GUEST_RETENTION_CAPABILITIES.HOLD) {
      this.holdAllowedUsers.add(userId);
    } else if (capability === GUEST_RETENTION_CAPABILITIES.RETRY) {
      this.retryAllowedUsers.add(userId);
    }
  }

  revokeCapability(userId: number, capability: "GUEST_RETENTION_HOLD" | "GUEST_RETENTION_RETRY"): void {
    if (capability === GUEST_RETENTION_CAPABILITIES.HOLD) {
      this.holdAllowedUsers.delete(userId);
    } else if (capability === GUEST_RETENTION_CAPABILITIES.RETRY) {
      this.retryAllowedUsers.delete(userId);
    }
  }
}
