export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds?: number;
}

export interface DistributedRateLimiterPort {
  /**
   * Consume un token de la ventana móvil distribuida.
   * Lanza `RateLimiterUnavailableError` si el almacenamiento distribuido falla (fail-closed).
   */
  consume(key: string, limit: number, windowSeconds: number): Promise<RateLimitResult>;
}

