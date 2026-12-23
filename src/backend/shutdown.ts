import type { FastifyInstance } from 'fastify';
import { closeAllSseConnections } from './play/sse-connections.js';

export interface ShutdownDeps {
  app: FastifyInstance;
  /** Closes the SQLite database (checkpoints WAL). */
  closeDb: () => void;
  /** Force-exit fallback if closing hangs (default 10 s). */
  timeoutMs?: number;
  exit?: (code: number) => void;
  log?: (msg: string) => void;
}

/**
 * Build an idempotent graceful-shutdown handler for SIGTERM/SIGINT.
 * Order: end SSE streams -> close HTTP server -> close DB -> exit 0.
 */
export function createShutdown(deps: ShutdownDeps): (signal?: string) => Promise<void> {
  let started: Promise<void> | null = null;
  const exit = deps.exit ?? ((code: number) => process.exit(code));
  const log = deps.log ?? (() => {});
  return (signal?: string) => {
    if (started) return started;
    started = (async () => {
      log(`Shutting down${signal ? ` (${signal})` : ''}…`);
      const timer = setTimeout(() => {
        log('Shutdown timed out; forcing exit');
        exit(1);
      }, deps.timeoutMs ?? 10_000);
      timer.unref?.();
      let code = 0;
      try {
        closeAllSseConnections();
        await deps.app.close();
      } catch (err) {
        code = 1;
        log(`Error while closing server: ${(err as Error).message}`);
      }
      try {
        deps.closeDb();
      } catch (err) {
        code = 1;
        log(`Error while closing database: ${(err as Error).message}`);
      }
      clearTimeout(timer);
      exit(code);
    })();
    return started;
  };
}

/** Parse TRUST_PROXY (true/false). Defaults to true in production, false otherwise. */
export function parseTrustProxy(value: string | undefined, nodeEnv: string | undefined): boolean {
  const v = (value ?? '').trim().toLowerCase();
  if (['true', '1', 'yes', 'on'].includes(v)) return true;
  if (['false', '0', 'no', 'off'].includes(v)) return false;
  return nodeEnv === 'production';
}
