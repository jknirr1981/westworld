/**
 * Exercise save/load over the HTTP API with the mock storyteller, then
 * screenshot the Saves panel with Playwright.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const PORT = Number(process.env.E2E_PORT ?? 3571);
const BASE = `http://127.0.0.1:${PORT}`;
const SCREEN_DIR = '/workspace/screenshots';
const DB_PATH = '/tmp/westworld-saves-e2e.db';

async function waitForHealth(timeoutMs = 20_000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE}/api/health`);
      if (res.ok) return;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('Server did not become healthy in time');
}

async function api(pathName: string, opts: RequestInit & { token?: string } = {}) {
  const headers: Record<string, string> = { ...(opts.headers as Record<string, string> | undefined) };
  if (opts.body && typeof opts.body === 'string') headers['content-type'] = 'application/json';
  if (opts.token) headers['x-player-token'] = opts.token;
  const res = await fetch(`${BASE}${pathName}`, { ...opts, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(`${opts.method ?? 'GET'} ${pathName} failed: ${JSON.stringify(data)}`);
  }
  return data as Record<string, unknown>;
}

function startServer(): ChildProcess {
  const child = spawn('npm', ['start'], {
    cwd: path.resolve(process.cwd()),
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: '127.0.0.1',
      LLM_PROVIDER: 'mock',
      DATABASE_PATH: DB_PATH,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (b) => process.stdout.write(b));
  child.stderr?.on('data', (b) => process.stderr.write(b));
  return child;
}

async function main(): Promise<void> {
  await rm(DB_PATH, { force: true });
  await rm(`${DB_PATH}-wal`, { force: true });
  await rm(`${DB_PATH}-shm`, { force: true });
  const server = startServer();
  const stop = () => {
    server.kill('SIGTERM');
  };
  process.on('exit', stop);
  try {
    await waitForHealth();
    const created = (await api('/api/play/games', {
      method: 'POST',
      body: JSON.stringify({
        templateId: 'spy',
        concept: 'A James Bond-style infiltration of a Monte Carlo arms auction run by Viktor Kade.',
        hostName: 'Jay',
        contentRating: 'teen',
        seed: 42,
      }),
    })) as {
      token: string;
      inviteCode: string;
      game: { id: string };
      state: { template: { roles: Array<{ id: string; recommendedStats: Record<string, number> }> } };
    };
    const hostToken = created.token;
    const gameId = created.game.id;

    const joined = (await api('/api/play/games/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode: created.inviteCode, displayName: 'Sam' }),
    })) as { token: string };

    const operative = created.state.template.roles.find((r) => r.id === 'operative')!;
    const face = created.state.template.roles.find((r) => r.id === 'face')!;
    await api(`/api/play/games/${gameId}/character`, {
      method: 'POST',
      token: hostToken,
      body: JSON.stringify({
        name: 'Agent Vale',
        roleId: 'operative',
        method: 'standard_array',
        stats: operative.recommendedStats,
      }),
    });
    await api(`/api/play/games/${gameId}/character`, {
      method: 'POST',
      token: joined.token,
      body: JSON.stringify({
        name: 'Lila Chen',
        roleId: 'face',
        method: 'standard_array',
        stats: face.recommendedStats,
      }),
    });

    await api(`/api/play/games/${gameId}/start`, { method: 'POST', token: hostToken, body: '{}' });

    const before = (await api(`/api/play/games/${gameId}/saves`, {
      method: 'POST',
      token: hostToken,
      body: JSON.stringify({ name: 'Before the vault heist' }),
    })) as { save: { id: string; name: string }; state: { session: { version: number }; you: { character: { id: string; resources: { hp: { current: number } } } } } };

    await api(`/api/play/games/${gameId}/intent`, {
      method: 'POST',
      token: hostToken,
      body: JSON.stringify({ text: 'I take a position on the balcony and fire at Kade.' }),
    });
    await api(`/api/play/games/${gameId}/intent`, {
      method: 'POST',
      token: joined.token,
      body: JSON.stringify({ text: 'I slip toward the side door and watch the room.' }),
    });

    const mid = (await api(`/api/play/games/${gameId}`, { token: hostToken })) as {
      session: { version: number };
      you: { character: { resources: { hp: { current: number } } } };
      game: { campaignSummary: string; turnRound: number };
      saves: Array<{ name: string; kind: string }>;
    };
    if (mid.session.version <= before.state.session.version) {
      throw new Error('Expected session version to advance after the turn');
    }

    const restored = (await api(`/api/play/games/${gameId}/saves/${before.save.id}/restore`, {
      method: 'POST',
      token: hostToken,
      body: '{}',
    })) as {
      version: number;
      state: {
        session: { version: number };
        you: { character: { resources: { hp: { current: number } } } };
        story: Array<{ text: string }>;
        game: { turnRound: number };
      };
    };
    if (restored.version <= mid.session.version) {
      throw new Error(`Restore should bump version past ${mid.session.version}, got ${restored.version}`);
    }
    if (restored.state.you.character.resources.hp.current !== before.state.you.character.resources.hp.current) {
      throw new Error('HP did not revert after restore');
    }
    if (restored.state.game.turnRound !== 1) {
      throw new Error(`Turn should rewind to 1, got ${restored.state.game.turnRound}`);
    }
    if (!restored.state.story.some((b) => /Before the vault heist/.test(b.text))) {
      throw new Error('Missing restored-save story beat');
    }

    // Named save again so the panel shows a mix of manual and auto entries after rewind.
    await api(`/api/play/games/${gameId}/saves`, {
      method: 'POST',
      token: hostToken,
      body: JSON.stringify({ name: 'After the rewind check' }),
    });

    const listed = (await api(`/api/play/games/${gameId}/saves`, { token: hostToken })) as {
      saves: Array<{ name: string; kind: string }>;
    };
    if (!listed.saves.some((s) => s.name === 'Before the vault heist')) {
      throw new Error('Named save missing from list');
    }
    console.log(
      `Save/load OK  version ${before.state.session.version} -> ${mid.session.version} -> ${restored.version}; ${listed.saves.length} saves`,
    );

    await mkdir(SCREEN_DIR, { recursive: true });
    const browser = await chromium.launch({
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 1100 } });
    await page.addInitScript(
      ({ token, id }) => {
        localStorage.setItem('ww_token', token);
        localStorage.setItem('ww_game', id);
      },
      { token: hostToken, id: gameId },
    );
    await page.goto(BASE, { waitUntil: 'networkidle' });
    const panel = page.locator('#saves-panel');
    await panel.waitFor({ timeout: 15_000 });
    await page.waitForTimeout(400);
    await panel.scrollIntoViewIfNeeded();
    const shotPath = path.join(SCREEN_DIR, 'saves-panel.png');
    await panel.screenshot({ path: shotPath });
    console.log(`Wrote ${shotPath}`);
    await browser.close();
  } finally {
    stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
