import { config as loadEnv } from 'dotenv';
import { openDatabase } from './db/client.js';
import { resolveLlmProvider } from './ai/from-env.js';
import { GameService } from './service.js';
import { PlayService } from './play/play-service.js';
import { createApp } from './api/app.js';

loadEnv();

const port = Number(process.env.PORT ?? 3000);
const host = process.env.HOST ?? '0.0.0.0';
const databasePath = process.env.DATABASE_PATH ?? './data/westworld.db';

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
});

const shutdown = async () => {
  await app.close();
  service.close();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown());
process.on('SIGTERM', () => void shutdown());

try {
  await app.listen({ port, host });
  app.log.info(
    `Westworld listening on http://${host}:${port}  db=${databasePath}  llm=${llm.name}${llm.model ? `/${llm.model}` : ''}`,
  );
} catch (err) {
  app.log.error(err);
  service.close();
  process.exit(1);
}
