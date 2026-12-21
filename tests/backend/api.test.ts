import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../../src/backend/api/app.js';
import { GameService } from '../../src/backend/service.js';
import { clearCustomTemplates } from '../../src/backend/templates/index.js';

afterEach(() => {
  clearCustomTemplates();
});

describe('HTTP API', () => {
  it('lists templates, generates a world, and applies actions through the HTTP contract', async () => {
    const service = new GameService();
    const adminKey = 'test-admin-secret';
    const adminHeaders = { 'x-admin-key': adminKey };
    const app = await createApp({ service, adminApiKey: adminKey });

    const templates = await app.inject({ method: 'GET', url: '/api/templates' });
    expect(templates.statusCode).toBe(200);
    const listed = templates.json() as { templates: Array<{ id: string }> };
    expect(listed.templates.map((t) => t.id)).toEqual(
      expect.arrayContaining(['fantasy', 'scifi', 'spy', 'wwii']),
    );

    const health = await app.inject({ method: 'GET', url: '/api/health' });
    expect(health.json()).toMatchObject({ ok: true });

    const generated = await app.inject({
      method: 'POST',
      url: '/api/worlds/generate',
      headers: adminHeaders,
      payload: {
        concept: 'A Bond-style infiltration of a Monte Carlo arms auction.',
        templateId: 'spy',
        seed: 9,
      },
    });
    expect(generated.statusCode).toBe(201);
    const body = generated.json() as {
      session: { id: string; version: number };
      state: { actors: Array<{ id: string; kind: string; resources: { hp: { current: number } } }> };
    };
    const hero = body.state.actors.find((a) => a.kind === 'pc')!;

    const prompt = await app.inject({
      method: 'POST',
      url: '/api/worlds/generate-prompt',
      headers: adminHeaders,
      payload: { concept: 'A night in Cairo', templateId: 'spy' },
    });
    expect(prompt.statusCode).toBe(200);
    expect((prompt.json() as { prompt: { user: string } }).prompt.user).toContain('TEMPLATE_ID: spy');

    const damaged = await app.inject({
      method: 'POST',
      url: `/api/sessions/${body.session.id}/actions`,
      headers: adminHeaders,
      payload: {
        expectedVersion: body.session.version,
        proposedBy: 'test',
        actions: [{ type: 'damage', actorId: hero.id, amount: 3, damageType: 'blunt' }],
      },
    });
    expect(damaged.statusCode).toBe(200);
    const applied = damaged.json() as { ok: boolean; version: number; narration: unknown };
    expect(applied.ok).toBe(true);
    expect(applied.version).toBe(body.session.version + 1);

    const stale = await app.inject({
      method: 'POST',
      url: `/api/sessions/${body.session.id}/actions`,
      headers: adminHeaders,
      payload: {
        expectedVersion: body.session.version,
        actions: [{ type: 'damage', actorId: hero.id, amount: 1, damageType: 'blunt' }],
      },
    });
    expect(stale.statusCode).toBe(409);

    const snap = await app.inject({
      method: 'GET',
      url: `/api/sessions/${body.session.id}/narration`,
      headers: adminHeaders,
    });
    expect(snap.statusCode).toBe(200);
    expect((snap.json() as { narration: { session: { version: number } } }).narration.session.version).toBe(
      applied.version,
    );

    await app.close();
    service.close();
  });
});
