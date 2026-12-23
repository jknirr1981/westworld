import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/backend/api/app.js';
import { GameService } from '../../src/backend/service.js';
import { PlayService } from '../../src/backend/play/play-service.js';
import { openSseConnectionCount } from '../../src/backend/play/sse-connections.js';
import { createShutdown, parseTrustProxy } from '../../src/backend/shutdown.js';

const root = process.cwd();
const file = (p: string) => fs.readFileSync(path.resolve(root, p), 'utf8');

async function boot(opts: { trustProxy?: boolean; sseHeartbeatMs?: number } = {}) {
  const service = new GameService();
  const play = new PlayService(service);
  const app = await createApp({ service, play, ...opts });
  await app.listen({ port: 0, host: '127.0.0.1' });
  const addr = app.server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  return { service, play, app, base: `http://127.0.0.1:${port}` };
}

describe('hosting: health, SSE, shutdown, proxy', () => {
  it('GET /api/health returns 200 ok with a DB check, and 503 when the DB is closed', async () => {
    const { service, app } = await boot();
    const ok = await app.inject({ method: 'GET', url: '/api/health' });
    expect(ok.statusCode).toBe(200);
    expect(ok.json()).toMatchObject({ ok: true, status: 'ok', db: 'ok' });
    expect(ok.body).not.toMatch(/\.db|\/data|KEY/i);

    service.close();
    const bad = await app.inject({ method: 'GET', url: '/api/health' });
    expect(bad.statusCode).toBe(503);
    expect(bad.json()).toMatchObject({ ok: false, status: 'unhealthy' });
    await app.close();
  });

  it('SSE stream sets proxy headers and sends comment heartbeat pings', async () => {
    const { service, play, app, base } = await boot({ sseHeartbeatMs: 60 });
    const created = await play.createGame({ templateId: 'fantasy', concept: 'Tunnel test', hostName: 'Host', seed: 1 });
    const ctrl = new AbortController();
    const res = await fetch(`${base}/api/play/games/${created.game.id}/stream?token=${created.token}`, { signal: ctrl.signal });
    expect(res.status).toBe(200);
    expect(res.headers.get('x-accel-buffering')).toBe('no');
    expect(res.headers.get('cache-control')).toContain('no-cache');
    expect(res.headers.get('content-type')).toContain('text/event-stream');
    expect(openSseConnectionCount()).toBe(1);

    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let text = '';
    const deadline = Date.now() + 3000;
    while (!text.includes(': ping') && Date.now() < deadline) {
      const { value, done } = await reader.read();
      if (done) break;
      text += decoder.decode(value, { stream: true });
    }
    expect(text).toContain('event: state');
    expect(text).toContain(': ping');

    ctrl.abort();
    await new Promise((r) => setTimeout(r, 100));
    expect(openSseConnectionCount()).toBe(0);
    await app.close();
    service.close();
  });

  it('graceful shutdown ends SSE streams, closes the server and DB, exits 0, and is idempotent', async () => {
    const { service, play, app, base } = await boot();
    const created = await play.createGame({ templateId: 'fantasy', concept: 'Shutdown test', hostName: 'Host', seed: 2 });
    const res = await fetch(`${base}/api/play/games/${created.game.id}/stream?token=${created.token}`);
    expect(res.status).toBe(200);
    expect(openSseConnectionCount()).toBe(1);

    const exits: number[] = [];
    let dbClosed = 0;
    const shutdown = createShutdown({
      app,
      closeDb: () => {
        dbClosed += 1;
        service.close();
      },
      exit: (c) => exits.push(c),
    });
    const t0 = Date.now();
    await Promise.all([shutdown('SIGTERM'), shutdown('SIGINT'), shutdown('SIGTERM')]);
    expect(Date.now() - t0).toBeLessThan(5000);
    expect(exits).toEqual([0]);
    expect(dbClosed).toBe(1);
    expect(openSseConnectionCount()).toBe(0);
    expect(service.db.open).toBe(false);

    // Client sees the stream end.
    const reader = res.body!.getReader();
    let ended = false;
    const deadline = Date.now() + 2000;
    while (!ended && Date.now() < deadline) {
      const { done } = await reader.read();
      if (done) ended = true;
    }
    expect(ended).toBe(true);
  });

  it('trustProxy makes req.ip / req.protocol follow X-Forwarded-* only when enabled', async () => {
    expect(parseTrustProxy(undefined, 'production')).toBe(true);
    expect(parseTrustProxy(undefined, undefined)).toBe(false);
    expect(parseTrustProxy('false', 'production')).toBe(false);
    expect(parseTrustProxy('TRUE', undefined)).toBe(true);

    for (const trust of [true, false]) {
      const service = new GameService();
      const app = await createApp({ service, trustProxy: trust });
      app.get('/__test_ip', async (req) => ({ ip: req.ip, protocol: req.protocol }));
      await app.ready();
      const r = await app.inject({
        method: 'GET',
        url: '/__test_ip',
        headers: { 'x-forwarded-for': '203.0.113.9', 'x-forwarded-proto': 'https' },
        remoteAddress: '127.0.0.1',
      });
      const body = r.json() as { ip: string; protocol: string };
      if (trust) {
        expect(body.ip).toBe('203.0.113.9');
        expect(body.protocol).toBe('https');
      } else {
        expect(body.ip).toBe('127.0.0.1');
        expect(body.protocol).toBe('http');
      }
      await app.close();
      service.close();
    }
  });
});

describe('hosting: Docker and deploy files', () => {
  const personal = /Tikit|C:\\Users|jknirr1981@|AIza[0-9A-Za-z_-]{10}/i;

  it('Dockerfile is multi-stage, non-root, /data volume, healthcheck, prod command', () => {
    const df = file('Dockerfile');
    expect(df).toContain('FROM node:22-bookworm-slim AS builder');
    expect(df).toContain('FROM node:22-bookworm-slim AS runtime');
    const runtime = df.slice(df.indexOf('AS runtime'));
    expect(runtime).not.toMatch(/\bg\+\+|python3|make\b/);
    expect(df).toContain('npm run build');
    expect(df).toContain('npm prune --omit=dev');
    expect(runtime).toMatch(/^USER node$/m);
    expect(df).toContain('VOLUME ["/data"]');
    expect(df).toContain('DATABASE_PATH=/data/westworld.db');
    expect(df).toContain('EXPOSE 3000');
    expect(df).toContain('HEALTHCHECK');
    expect(df).toContain('/api/health');
    expect(df).toContain('CMD ["node", "dist/backend/server.js"]');
    expect(df).not.toMatch(personal);
  });

  it('.dockerignore excludes deps, builds, data, secrets, git and zips but keeps .env.example', () => {
    const di = file('.dockerignore').split(/\r?\n/).map((l) => l.trim());
    for (const p of ['node_modules', 'dist', 'data', '*.db*', '.env', '.git', 'tests', '*.zip']) expect(di).toContain(p);
    expect(di).toContain('!.env.example');
  });

  it('docker-compose.yml defines westworld + profiled tunnels, persistence and hardening', () => {
    const dc = file('docker-compose.yml');
    expect(dc).toMatch(/westworld:\s*\n\s*build: \./);
    expect(dc).toContain('restart: unless-stopped');
    expect(dc).toContain('westworld_data:/data');
    expect(dc).toContain('required: false');
    expect(dc).toContain('profiles: ["quick-tunnel"]');
    expect(dc).toContain('tunnel --no-autoupdate --url http://westworld:3000');
    expect(dc).toContain('profiles: ["named-tunnel"]');
    expect(dc).toContain('condition: service_healthy');
    expect(dc).toContain('no-new-privileges:true');
    expect(dc).toContain('init: true');
    expect(dc).not.toMatch(personal);
  });

  it('railway.toml uses the Dockerfile builder and /api/health with ON_FAILURE restarts', () => {
    const rt = file('railway.toml');
    expect(rt).toContain('builder = "DOCKERFILE"');
    expect(rt).toContain('healthcheckPath = "/api/health"');
    expect(rt).toContain('restartPolicyType = "ON_FAILURE"');
    expect(rt).toContain('/data');
    expect(rt).not.toMatch(personal);
  });

  it('.env.example documents hosting vars without secrets or personal paths', () => {
    const env = file('.env.example');
    for (const k of ['TRUST_PROXY', 'ADMIN_API_KEY', 'CORS_ORIGIN', 'CLOUDFLARE_TUNNEL_TOKEN']) expect(env).toContain(k);
    expect(env).not.toMatch(personal);
    expect(file('README.md')).toContain('Docker on a home Linux server');
    expect(file('README.md')).toContain('Deploying to Railway');
  });
});
