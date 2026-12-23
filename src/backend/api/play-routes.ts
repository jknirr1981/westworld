import type { FastifyPluginAsync, FastifyRequest } from 'fastify';
import type { PlayService } from '../play/play-service.js';
import type { CharacterCreateInput } from '../play/character-creation.js';
import type { ContentRating } from '../types.js';
import { GameError } from '../types.js';
import { registerSseConnection } from '../play/sse-connections.js';

/** Default SSE keep-alive interval (comment ping) — keeps Cloudflare/Railway proxies from idling out streams. */
export const DEFAULT_SSE_HEARTBEAT_MS = 25_000;

function tokenOf(req: FastifyRequest): string {
  const header = req.headers['x-player-token'];
  if (typeof header === 'string' && header.trim()) return header.trim();
  const query = (req.query as { token?: string }).token;
  if (query && query.trim()) return query.trim();
  const body = req.body as { token?: string } | undefined;
  if (body?.token && body.token.trim()) return body.token.trim();
  throw new GameError('UNAUTHORIZED', 'Missing player token', undefined, 401);
}

function bodyObj(req: FastifyRequest): Record<string, unknown> {
  if (!req.body || typeof req.body !== 'object' || Array.isArray(req.body)) return {};
  return req.body as Record<string, unknown>;
}

export const playRoutes: FastifyPluginAsync<{ play: PlayService; corsOrigin?: string; sseHeartbeatMs?: number }> = async (app, opts) => {
  const { play, corsOrigin } = opts;
  const heartbeatMs = opts.sseHeartbeatMs && opts.sseHeartbeatMs > 0 ? opts.sseHeartbeatMs : DEFAULT_SSE_HEARTBEAT_MS;

  app.addHook('preValidation', async (req) => {
    if (req.method === 'POST' || req.method === 'PUT' || req.method === 'PATCH') {
      if (req.body !== undefined && (req.body === null || typeof req.body !== 'object' || Array.isArray(req.body))) {
        throw new GameError('VALIDATION_FAILED', 'Request body must be a JSON object');
      }
    }
  });

  app.get('/play/templates', async () => {
    return {
      templates: play.games.listTemplates().map((t) => ({
        id: t.id,
        name: t.name,
        description: t.description,
        stats: t.stats,
        resources: t.resources,
        roles: t.roles ?? [],
        creation: t.creation,
        conditions: t.conditions,
        damageTypes: t.damageTypes,
        itemCategories: t.itemCategories,
      })),
    };
  });

  app.post('/play/games', async (req, reply) => {
    const body = bodyObj(req) as {
      templateId: string;
      concept: string;
      hostName: string;
      contentRating?: ContentRating;
      seed?: number;
    };
    const result = await play.createGame(body);
    return reply.code(201).send(result);
  });

  app.post('/play/games/join', async (req, reply) => {
    const body = bodyObj(req) as { inviteCode?: string; displayName?: string };
    const result = play.joinGame(body.inviteCode ?? '', body.displayName ?? '');
    return reply.code(201).send(result);
  });

  app.get('/play/games/:id', async (req) => {
    const { id } = req.params as { id: string };
    return play.getPlayState(id, tokenOf(req));
  });

  app.post('/play/games/:id/character', async (req, reply) => {
    const { id } = req.params as { id: string };
    const result = play.createCharacter(id, tokenOf(req), req.body as CharacterCreateInput);
    return reply.code(201).send(result);
  });

  // --- SRD character creation & sheets ---
  app.get('/play/games/:id/character-options', async (req) => {
    const { id } = req.params as { id: string };
    return play.characterOptions(id, tokenOf(req));
  });

  app.post('/play/games/:id/ability-rolls', async (req, reply) => {
    const { id } = req.params as { id: string };
    return reply.code(201).send(play.rollAbilityScores(id, tokenOf(req)));
  });

  app.post('/play/games/:id/characters', async (req, reply) => {
    const { id } = req.params as { id: string };
    return reply.code(201).send(play.createSheetCharacter(id, tokenOf(req), req.body));
  });

  app.get('/play/games/:id/characters/:actorId/sheet', async (req) => {
    const { id, actorId } = req.params as { id: string; actorId: string };
    return play.getCharacterSheet(id, tokenOf(req), actorId);
  });

  app.post('/play/games/:id/characters/:actorId/level-up', async (req) => {
    const { id, actorId } = req.params as { id: string; actorId: string };
    return play.levelUpCharacter(id, tokenOf(req), actorId, req.body);
  });

  app.post('/play/games/:id/characters/:actorId/roll', async (req) => {
    const { id, actorId } = req.params as { id: string; actorId: string };
    return play.sheetRoll(id, tokenOf(req), actorId, req.body);
  });

  app.post('/play/games/:id/backstory', async (req) => {
    const { id } = req.params as { id: string };
    return play.suggestBackstory(id, tokenOf(req), req.body);
  });

  app.post('/play/games/:id/intent', async (req) => {
    const { id } = req.params as { id: string };
    const body = bodyObj(req) as { text?: string };
    return play.submitIntent(id, tokenOf(req), typeof body.text === 'string' ? body.text : '');
  });

  app.post('/play/games/:id/start', async (req) => {
    const { id } = req.params as { id: string };
    return play.startGame(id, tokenOf(req));
  });

  app.post('/play/games/:id/resolve', async (req) => {
    const { id } = req.params as { id: string };
    return play.resolveTurn(id, tokenOf(req));
  });

  app.get('/play/games/:id/stream', async (req, reply) => {
    const { id } = req.params as { id: string };
    const token = tokenOf(req);
    // Auth check; also gives the first snapshot.
    const initial = play.getPlayState(id, token);

    reply.hijack();
    const raw = reply.raw;
    const headers: Record<string, string> = {
      'content-type': 'text/event-stream',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
    };
    if (corsOrigin) headers['access-control-allow-origin'] = corsOrigin;
    raw.writeHead(200, headers);
    const send = (event: string, data: unknown) => {
      raw.write(`event: ${event}\n`);
      raw.write(`data: ${JSON.stringify(data)}\n\n`);
    };
    send('state', initial);
    const unsubscribe = play.hub.subscribe(id, (evt) => {
      // Rebuild per-player state so "you" and save lists stay correct for every client.
      try {
        if (evt.type === 'state') {
          send('state', play.getPlayState(id, token));
        } else {
          send(evt.type, evt.payload ?? evt);
        }
      } catch {
        clearInterval(heartbeat);
        unsubscribe();
        try { raw.end(); } catch { /* ignore */ }
      }
    });
    let unregister: () => void = () => {};
    const cleanup = () => {
      clearInterval(heartbeat);
      unsubscribe();
      unregister();
    };
    const heartbeat = setInterval(() => {
      try {
        // SSE comment line: ignored by EventSource clients, but keeps proxies alive.
        raw.write(`: ping\n\n`);
      } catch {
        cleanup();
      }
    }, heartbeatMs);
    heartbeat.unref?.();
    unregister = registerSseConnection(() => {
      cleanup();
      try {
        raw.end();
      } catch {
        // ignore
      }
    });
    raw.on('close', cleanup);
    raw.on('error', cleanup);
  });

  app.post('/play/continue', async (req) => {
    const body = bodyObj(req) as { campaigns?: Array<{ gameId: string; token: string }> };
    return play.continueCampaigns(Array.isArray(body.campaigns) ? body.campaigns : []);
  });

  app.get('/play/games/:id/saves', async (req) => {
    const { id } = req.params as { id: string };
    return { saves: play.listSaves(id, tokenOf(req)) };
  });

  app.post('/play/games/:id/saves', async (req, reply) => {
    const { id } = req.params as { id: string };
    const body = bodyObj(req) as { name?: string };
    const result = play.createSave(id, tokenOf(req), typeof body.name === 'string' ? body.name : undefined);
    return reply.code(201).send(result);
  });

  app.post('/play/games/:id/saves/:saveId/restore', async (req) => {
    const { id, saveId } = req.params as { id: string; saveId: string };
    return play.restoreSave(id, tokenOf(req), saveId);
  });
};
