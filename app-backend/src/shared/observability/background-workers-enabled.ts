/** Workers default on outside tests; tests must explicitly opt in to background execution. */
export function backgroundWorkersEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  if (env.WORKERS_ENABLED === "true") return true;
  if (env.WORKERS_ENABLED === "false") return false;
  return env.NODE_ENV !== "test" && env.VITEST !== "true";
}
