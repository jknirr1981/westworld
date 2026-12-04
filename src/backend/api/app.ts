import Fastify, { type FastifyInstance, type FastifyPluginAsync } from 'fastify';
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
}

const api: FastifyPluginAsync<{ service: GameService }> = async (app, opts) => {
  const { service } = opts;

  app.get('/health', async () => ({ ok: true, service: 'westworld-backend' }));

  app.get('/templates', async () => ({ templates: service.listTemplates() }));
  app.get('/templates/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { template: service.getTemplate(id) };
  });
  app.post('/templates', async (req, reply) => {
    const template = service.createCustomTemplate(req.body as Parameters<GameService['createCustomTemplate']>[0]);
    return reply.code(201).send({ template });
  });

  // --- SRD character sheets (no auth; for tools and tests — the web app uses /play routes) ---
  app.get('/srd/attribution', async () => ({ license: SRD_LICENSE }));
  app.get('/characters/options', async (req) => {
    const { templateId } = req.query as { templateId?: string };
    return service.characterOptions(templateId ?? 'fantasy');
  });
  app.post('/worlds/:worldId/ability-rolls', async (req, reply) => {
    const { worldId } = req.params as { worldId: string };
    const body = (req.body ?? {}) as { seed?: number };
    return reply.code(201).send({ rollSet: service.rollAbilityScores({ worldId, seed: body.seed }) });
  });
  app.post('/worlds/:worldId/sheet-characters', async (req, reply) => {
    const { worldId } = req.params as { worldId: string };
    const body = (req.body ?? {}) as { sessionId?: string; playerId?: string };
    if (!body.sessionId) throw new GameError('VALIDATION_FAILED', 'sessionId is required');
    const result = service.createSheetCharacter({ worldId, sessionId: body.sessionId, playerId: body.playerId, choices: body });
    return reply.code(201).send(result);
  });
  app.get('/characters/:actorId/sheet', async (req) => {
    const { actorId } = req.params as { actorId: string };
    return service.getCharacterSheet(actorId);
  });
  app.post('/sessions/:sessionId/characters/:actorId/level-up', async (req) => {
    const { sessionId, actorId } = req.params as { sessionId: string; actorId: string };
    return service.levelUpCharacter(sessionId, actorId, req.body);
  });
  app.post('/sessions/:sessionId/characters/:actorId/roll', async (req) => {
    const { sessionId, actorId } = req.params as { sessionId: string; actorId: string };
    return service.rollFromSheet(sessionId, actorId, req.body, 'api');
  });

  app.post('/players', async (req, reply) => {
    const body = req.body as { displayName?: string };
    const player = service.createPlayer(body.displayName ?? '');
    return reply.code(201).send({ player });
  });
  app.get('/players/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { player: service.getPlayer(id) };
  });

  app.post('/worlds/generate-prompt', async (req) => {
    const body = req.body as { concept: string; templateId: string };
    return { prompt: service.buildWorldGenPrompt(body.concept, body.templateId) };
  });

  app.post('/worlds/generate', async (req, reply) => {
    const body = req.body as {
      concept: string;
      templateId: string;
      createdBy?: string;
      sessionName?: string;
      seed?: number;
    };
    const result = await service.generateWorld(body);
    return reply.code(201).send(result);
  });

  app.post('/worlds/from-generation', async (req, reply) => {
    const body = req.body as {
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

  app.post('/worlds', async (req, reply) => {
    const body = req.body as {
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

  app.get('/worlds', async () => ({ worlds: service.listWorlds() }));

  app.get('/worlds/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { world: service.getWorld(id) };
  });

  app.get('/worlds/:id/sessions', async (req) => {
    const { id } = req.params as { id: string };
    return { sessions: service.listSessions(id) };
  });

  app.post('/worlds/:id/sessions', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as { name?: string; seed?: number };
    const session = service.createSession(id, body.name ?? 'Session', body.seed);
    return reply.code(201).send({ session });
  });

  app.get('/worlds/:id/characters', async (req) => {
    const { id } = req.params as { id: string };
    return { characters: service.listCharacters(id) };
  });

  app.post('/worlds/:id/characters', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as {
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

  app.get('/worlds/:id/npcs', async (req) => {
    const { id } = req.params as { id: string };
    return { npcs: service.listNpcs(id) };
  });

  app.post('/worlds/:id/npcs', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as {
      name: string;
      concept?: string;
      description?: string;
      stats?: Record<string, number>;
      resources?: Record<string, { current: number; max?: number | null }>;
    };
    const npc = service.createActor({ ...body, worldId: id, kind: 'npc' });
    return reply.code(201).send({ npc });
  });

  app.get('/worlds/:id/items', async (req) => {
    const { id } = req.params as { id: string };
    return { items: service.listItemDefs(id) };
  });

  app.post('/worlds/:id/items', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = req.body as {
      name: string;
      description?: string;
      categoryId: string;
      properties?: Record<string, unknown>;
    };
    const item = service.createItemDef({ worldId: id, ...body });
    return reply.code(201).send({ item });
  });

  app.get('/worlds/:id/events', async (req) => {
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

  app.get('/sessions/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { session: service.getSession(id) };
  });

  app.get('/sessions/:id/state', async (req) => {
    const { id } = req.params as { id: string };
    return service.getState(id);
  });

  app.get('/sessions/:id/narration', async (req) => {
    const { id } = req.params as { id: string };
    return { narration: service.getNarrationContext(id) };
  });

  app.get('/sessions/:id/encounter', async (req) => {
    const { id } = req.params as { id: string };
    const state = service.getState(id);
    return { encounter: state.encounter };
  });

  app.get('/sessions/:id/events', async (req) => {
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

  app.post('/sessions/:id/actions', async (req, reply) => {
    const { id } = req.params as { id: string };
    const result = service.proposeActions(id, req.body);
    if (!result.ok) {
      const status = result.error.code === 'VERSION_CONFLICT' ? 409 : 400;
      return reply.code(status).send(result);
    }
    return result;
  });

  app.get('/characters/:id', async (req) => {
    const { id } = req.params as { id: string };
    return { character: service.getActor(id) };
  });

  app.get('/characters/:id/inventory', async (req) => {
    const { id } = req.params as { id: string };
    return { inventory: service.getInventory(id) };
  });

  app.get('/characters/:id/resources', async (req) => {
    const { id } = req.params as { id: string };
    return { resources: service.getResources(id) };
  });
};

export async function createApp(options: AppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: options.logger ?? false });

  app.addHook('onRequest', async (_req, reply) => {
    void reply.header('access-control-allow-origin', '*');
    void reply.header('access-control-allow-headers', 'content-type, if-match, x-player-token');
    void reply.header('access-control-allow-methods', 'GET,POST,OPTIONS');
  });

  app.setErrorHandler((err, _req, reply) => {
    if (err instanceof GameError) {
      return reply.code(err.httpStatus).send({
        ok: false,
        error: { code: err.code, message: err.message, details: err.details },
      });
    }
    const unknown = err as { statusCode?: number; message?: string };
    const status = unknown.statusCode ?? 500;
    return reply.code(status).send({
      ok: false,
      error: {
        code: 'INTERNAL_ERROR',
        message: unknown.message || 'Internal error',
      },
    });
  });

  const play = options.play ?? new PlayService(options.service);
  await app.register(api, { prefix: '/api', service: options.service });
  await app.register(playRoutes, { prefix: '/api', play });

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
