import crypto from 'node:crypto';
import Fastify, { type FastifyInstance, type FastifyPluginAsync, type FastifyRequest } from 'fastify';
import { GameError } from '../types.js';
import path from 'node:path';
import fastifyStatic from '@fastify/static';
import type { GameService } from '../service.js';
import { PlayService } from '../play/play-service.js';
import { playRoutes } from './play-routes.js';
import { SRD_LICENSE } from '../../characters/attribution.js';

export interface AppOptions {
  service: GameService;
  play?: PlayService;
  logger?: boolean;
  publicDir?: string;
  /** Optional admin API key required to access raw engine /api/worlds, /api/sessions, /api/characters, /api/players routes. When unset, those routes return 401. */
  adminApiKey?: string;
  /** Optional Access-Control-Allow-Origin value. Omitted (same-origin) by default. */
  corsOrigin?: string;
  /** Trust X-Forwarded-* headers from a reverse proxy (Cloudflare Tunnel, Railway, Fly.io). */
  trustProxy?: boolean;
  /** SSE keep-alive comment interval in ms (default 25000). */
  sseHeartbeatMs?: number;
}

function timingSafeEquals(a: string, b: string): boolean {
  const ab = Buffer.from(a, 'utf8');
  const bb = Buffer.from(b, 'utf8');
  if (ab.length !== bb.length) return false;
  return crypto.timingSafeEqual(ab, bb);
}

function verifyAdminKey(req: FastifyRequest, expected?: string): void {
  if (!expected) {
    throw new GameError(
      'UNAUTHORIZED',
      'Engine API is disabled unless ADMIN_API_KEY is configured; use /api/play/* endpoints',
      undefined,
      401,
    );
  }
  const header = req.headers['x-admin-key'];
  const bearer = typeof req.headers.authorization === 'string' && req.headers.authorization.startsWith('Bearer ')
    ? req.headers.authorization.slice(7).trim()
    : '';
  const provided = typeof header === 'string' ? header.trim() : bearer;
  if (!provided || !timingSafeEquals(provided, expected)) {
    throw new GameError('UNAUTHORIZED', 'Invalid or missing admin API key', undefined, 401);
  }
}

const api: FastifyPluginAsync<{ service: GameService; adminApiKey?: string }> = async (app, opts) => {
  const { service, adminApiKey } = opts;

  // --- Public read-only metadata routes ---
  app.get('/health', async (_req, reply) => {
    let dbOk = false;
    try {
      const row = service.db.prepare('SELECT 1 AS ok').get() as { ok: number } | undefined;
      dbOk = row?.ok === 1;
    } catch {
      dbOk = false;
    }
    void reply.header('cache-control', 'no-store');
    if (!dbOk) {
      return reply.code(503).send({ ok: false, status: 'unhealthy', service: 'westworld-backend', db: 'unavailable' });
    }
    return { ok: true, status: 'ok', service: 'westworld-backend', db: 'ok', uptimeSeconds: Math.round(process.uptime()) };
  });

  app.get('/templates', async () => ({ templates: service.listTemplates() }));
  app.get('/templates/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { template: service.getTemplate(id) };
  });
  app.get('/srd/attribution', async () => ({ license: SRD_LICENSE }));
  app.get('/characters/options', async (req) => {
    const { templateId } = req.query as { templateId?: string };
    return service.characterOptions(templateId ?? 'fantasy');
  });

  // --- Admin-only engine API (protected by ADMIN_API_KEY) ---
  await app.register(async (admin) => {
    admin.addHook('preHandler', async (req) => {
      verifyAdminKey(req, adminApiKey);
    });
    admin.addHook('preValidation', async (req) => {
      if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
        if (req.body !== undefined && (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body))) {
          throw new GameError('VALIDATION_FAILED', 'Request body must be a JSON object');
        }
      }
    });

  admin.post('/templates', async (req, reply) => {
    const template = service.createCustomTemplate(req.body as Parameters<GameService['createCustomTemplate']>[0]);
    return reply.code(201).send({ template });
  });

  // --- SRD character sheets (admin engine API; the web app uses /api/play/*) ---
  admin.post('/worlds/:worldId/ability-rolls', async (req, reply) => {
    const { worldId } = req.params as { worldId: string };
    const body = (req.body ?? {}) as { seed?: number };
    return reply.code(201).send({ rollSet: service.rollAbilityScores({ worldId, seed: body.seed }) });
  });
  admin.post('/worlds/:worldId/sheet-characters', async (req, reply) => {
    const { worldId } = req.params as { worldId: string };
    const body = (req.body ?? {}) as { sessionId?: string; playerId?: string };
    if (!body.sessionId) throw new GameError('VALIDATION_FAILED', 'sessionId is required');
    const result = service.createSheetCharacter({ worldId, sessionId: body.sessionId, playerId: body.playerId, choices: body });
    return reply.code(201).send(result);
  });
  admin.get('/characters/:actorId/sheet', async (req) => {
    const { actorId } = req.params as { actorId: string };
    return service.getCharacterSheet(actorId);
  });
  admin.post('/sessions/:sessionId/characters/:actorId/level-up', async (req) => {
    const { sessionId, actorId } = req.params as { sessionId: string; actorId: string };
    return service.levelUpCharacter(sessionId, actorId, req.body);
  });
  admin.post('/sessions/:sessionId/characters/:actorId/roll', async (req) => {
    const { sessionId, actorId } = req.params as { sessionId: string; actorId: string };
    return service.rollFromSheet(sessionId, actorId, req.body, 'api');
  });

  admin.post('/players', async (req, reply) => {
    const body = (req.body ?? {}) as { displayName?: string };
    const player = service.createPlayer(body.displayName ?? '');
    return reply.code(201).send({ player });
  });
  admin.get('/players/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { player: service.getPlayer(id) };
  });

  admin.post('/worlds/generate-prompt', async (req) => {
    const body = (req.body ?? {}) as { concept: string; templateId: string };
    return { prompt: service.buildWorldGenPrompt(body.concept, body.templateId) };
  });

  admin.post('/worlds/generate', async (req, reply) => {
    const body = (req.body ?? {}) as {
      concept: string;
      templateId: string;
      createdBy?: string;
      sessionName?: string;
      seed?: number;
    };
    const result = await service.generateWorld(body);
    return reply.code(201).send(result);
  });

  admin.post('/worlds/from-generation', async (req, reply) => {
    const body = (req.body ?? {}) as {
      concept: string;
      templateId: string;
      generated: unknown;
      createdBy?: string;
      sessionName?: string;
      seed?: number;
    };
    const result = service.ingestGeneratedWorld(body);
    return reply.code(201).send(result);
  });

  admin.post('/worlds', async (req, reply) => {
    const body = (req.body ?? {}) as {
      name: string;
      concept: string;
      templateId: string;
      settingSummary?: string;
      createdBy?: string;
      sessionName?: string;
      seed?: number;
    };
    const result = service.createWorld(body);
    return reply.code(201).send(result);
  });

  admin.get('/worlds', async () => ({ worlds: service.listWorlds() }));

  admin.get('/worlds/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { world: service.getWorld(id) };
  });

  admin.get('/worlds/:id/sessions', async (req) => {
    const { id } = req.params as { id: string };
    return { sessions: service.listSessions(id) };
  });

  admin.post('/worlds/:id/sessions', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as { name?: string; seed?: number };
    const session = service.createSession(id, body.name ?? 'Session', body.seed);
    return reply.code(201).send({ session });
  });

  admin.get('/worlds/:id/characters', async (req) => {
    const { id } = req.params as { id: string };
    return { characters: service.listCharacters(id) };
  });

  admin.post('/worlds/:id/characters', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as {
      name: string;
      concept?: string;
      description?: string;
      playerId?: string;
      stats?: Record<string, number>;
      resources?: Record<string, { current: number; max?: number | null }>;
    };
    const character = service.createActor({ ...body, worldId: id, kind: 'pc' });
    return reply.code(201).send({ character });
  });

  admin.get('/worlds/:id/npcs', async (req) => {
    const { id } = req.params as { id: string };
    return { npcs: service.listNpcs(id) };
  });

  admin.post('/worlds/:id/npcs', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as {
      name: string;
      concept?: string;
      description?: string;
      stats?: Record<string, number>;
      resources?: Record<string, { current: number; max?: number | null }>;
    };
    const npc = service.createActor({ ...body, worldId: id, kind: 'npc' });
    return reply.code(201).send({ npc });
  });

  admin.get('/worlds/:id/items', async (req) => {
    const { id } = req.params as { id: string };
    return { items: service.listItemDefs(id) };
  });

  admin.post('/worlds/:id/items', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = (req.body ?? {}) as {
      name: string;
      description?: string;
      categoryId: string;
      properties?: Record<string, unknown>;
    };
    const item = service.createItemDef({ worldId: id, ...body });
    return reply.code(201).send({ item });
  });

  admin.get('/worlds/:id/events', async (req) => {
    const { id } = req.params as { id: string };
    const query = req.query as { sessionId?: string; limit?: string; offset?: string };
    return {
      events: service.getEventLog(id, {
        sessionId: query.sessionId,
        limit: query.limit ? Number(query.limit) : undefined,
        offset: query.offset ? Number(query.offset) : undefined,
      }),
    };
  });

  admin.get('/sessions/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { session: service.getSession(id) };
  });

  admin.get('/sessions/:id/state', async (req) => {
    const { id } = req.params as { id: string };
    return service.getState(id);
  });

  admin.get('/sessions/:id/narration', async (req) => {
    const { id } = req.params as { id: string };
    return { narration: service.getNarrationContext(id) };
  });

  admin.get('/sessions/:id/encounter', async (req) => {
    const { id } = req.params as { id: string };
    const state = service.getState(id);
    return { encounter: state.encounter };
  });

  admin.get('/sessions/:id/events', async (req) => {
    const { id } = req.params as { id: string };
    const session = service.getSession(id);
    const query = req.query as { limit?: string; offset?: string };
    return {
      events: service.getEventLog(session.worldId, {
        sessionId: id,
        limit: query.limit ? Number(query.limit) : undefined,
        offset: query.offset ? Number(query.offset) : undefined,
      }),
    };
  });

  admin.post('/sessions/:id/actions', async (req, reply) => {
    const { id } = req.params as { id: string };
    const result = service.proposeActions(id, req.body);
    if (!result.ok) {
      const status = result.error.code === 'VERSION_CONFLICT' ? 409 : 400;
      return reply.code(status).send(result);
    }
    return result;
  });

  admin.get('/characters/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { character: service.getActor(id) };
  });

  admin.get('/characters/:id/inventory', async (req) => {
    const { id } = req.params as { id: string };
    return { inventory: service.getInventory(id) };
  });

  admin.get('/characters/:id/resources', async (req) => {
    const { id } = req.params as { id: string };
    return { resources: service.getResources(id) };
  });
  });
};

export async function createApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({
    logger: options.logger ?? false,
    bodyLimit: 256 * 1024,
    trustProxy: options.trustProxy ?? false,
  });

  app.addHook('onRequest', async (_req, reply) => {
    void reply.header('x-content-type-options', 'nosniff');
    void reply.header('x-frame-options', 'DENY');
    void reply.header('referrer-policy', 'no-referrer');
    void reply.header(
      'content-security-policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'",
    );
    if (options.corsOrigin) {
      void reply.header('access-control-allow-origin', options.corsOrigin);
      void reply.header('access-control-allow-headers', 'content-type, if-match, x-player-token, x-admin-key, authorization');
      void reply.header('access-control-allow-methods', 'GET,POST,OPTIONS');
      if (_req.method === 'OPTIONS') {
        void reply.header('access-control-max-age', '86400');
        return reply.code(204).send();
      }
    }
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof GameError) {
      return reply.code(err.httpStatus).send({
        ok: false,
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    const unknown = err as { statusCode?: number; code?: string; message?: string };
    const status = unknown.statusCode ?? 500;
    const code = status === 400 ? 'VALIDATION_FAILED' : status === 413 ? 'PAYLOAD_TOO_LARGE' : 'INTERNAL_ERROR';
    const message = status >= 500 ? 'Internal server error' : unknown.message || 'Bad request';
    return reply.code(status).send({
      ok: false,
      error: { code, message },
    });
  });

  const play = options.play ?? new PlayService(options.service);
  await app.register(api, { prefix: '/api', service: options.service, adminApiKey: options.adminApiKey });
  await app.register(playRoutes, {
    prefix: '/api',
    play,
    corsOrigin: options.corsOrigin,
    sseHeartbeatMs: options.sseHeartbeatMs,
  });

  const publicDir = options.publicDir ?? path.resolve(process.cwd(), 'public');
  await app.register(fastifyStatic, {
    root: publicDir,
    prefix: '/',
    wildcard: false, // we'll add a GET / fallback
    index: ['index.html'],
  });
  app.setNotFoundHandler((req, reply) => {
    const url = req.url.split('?')[0] ?? '';
    if (url.startsWith('/api/')) {
      return reply.code(404).send({
        ok: false,
        error: { code: 'NOT_FOUND', message: `Not found: ${url}` },
      });
    }
    return reply.sendFile('index.html');
  });
  return app;
}
