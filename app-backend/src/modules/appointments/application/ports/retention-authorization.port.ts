export interface RetentionAuthorizationPort {
  /**
   * Verifica si el usuario tiene la capability explícita de plataforma `GUEST_RETENTION_HOLD`.
   * Un rol genérico ADMIN u OWNER sin esta capability explícita debe retornar `false`.
   */
  canHoldOrRelease(actorUserId: number): Promise<boolean>;

  /**
   * Verifica si el usuario tiene la capability explícita de plataforma `GUEST_RETENTION_RETRY`.
   * Un rol genérico ADMIN u OWNER sin esta capability explícita debe retornar `false`.
   */
  canRetryRetention(actorUserId: number): Promise<boolean>;
}

