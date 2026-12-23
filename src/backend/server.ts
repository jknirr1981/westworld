import { config as loadEnv } from 'dotenv';
import { openDatabase } from './db/client.js';
import { resolveLlmProvider } from './ai/from-env.js';
import { GameService } from './service.js';
import { PlayService } from './play/play-service.js';
import { createApp } from './api/app.js';
import { createShutdown, parseTrustProxy } from './shutdown.js';

loadEnv();

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const databasePath = process.env.DATABASE_PATH ?? './data/westworld.db';
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY, process.env.NODE_ENV);
const sseHeartbeatMs = process.env.SSE_HEARTBEAT_MS ? Number(process.env.SSE_HEARTBEAT_MS) : undefined;

const llm = resolveLlmProvider();
const db = openDatabase({ filePath: databasePath });
const service = new GameService({ db, llm });
const play = new PlayService(service);

const app = await createApp({
  service,
  play,
  logger: true,
  adminApiKey: process.env.ADMIN_API_KEY || undefined,
  corsOrigin: process.env.CORS_ORIGIN || undefined,
  trustProxy,
  sseHeartbeatMs,
});

const shutdown = createShutdown({
  app,
  closeDb: () => service.close(),
  log: (msg) => app.log.info(msg),
});
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port, host });
  app.log.info(
    `Westworld listening on http://${host}:${port}  db=${databasePath}  llm=${llm.name}${llm.model ? `/${llm.model}` : ''}  trustProxy=${trustProxy}`,
  );
} catch (err) {
  app.log.error(err);
  service.close();
  process.exit(1);
}
