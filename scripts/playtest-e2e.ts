/**
 * End-to-end playtest on the box: two players, a few turns with the mock
 * storyteller, then a Playwright screenshot of the game screen.
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { chromium } from 'playwright';

const PORT = Number(process.env.E2E_PORT ?? 3567);
const BASE = `http://127.0.0.1:${PORT}`;
const SCREEN_DIR = '/workspace/screenshots';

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
      DATABASE_PATH: '/tmp/westworld-playtest-e2e.db',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stdout?.on('data', (b) => process.stdout.write(b));
  child.stderr?.on('data', (b) => process.stderr.write(b));
  return child;
}

async function main(): Promise<void> {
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
    const invite = created.inviteCode;
    console.log(`Created game ${gameId} invite=${invite}`);

    const joined = (await api('/api/play/games/join', {
      method: 'POST',
      body: JSON.stringify({ inviteCode: invite, displayName: 'Sam' }),
    })) as { token: string };
    const samToken = joined.token;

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
        backstory: 'A quiet professional with a licence the ministry pretends not to know about.',
      }),
    });
    await api(`/api/play/games/${gameId}/character`, {
      method: 'POST',
      token: samToken,
      body: JSON.stringify({
        name: 'Lila Chen',
        roleId: 'face',
        method: 'standard_array',
        stats: face.recommendedStats,
        backstory: 'Charm first, questions later.',
      }),
    });

    await api(`/api/play/games/${gameId}/start`, { method: 'POST', token: hostToken, body: '{}' });

    await api(`/api/play/games/${gameId}/intent`, {
      method: 'POST',
      token: hostToken,
      body: JSON.stringify({ text: 'I take a position on the balcony and fire at Kade.' }),
    });
    await api(`/api/play/games/${gameId}/intent`, {
      method: 'POST',
      token: samToken,
      body: JSON.stringify({ text: 'I slip toward the side door and watch the room.' }),
    });

    const hostState = (await api(`/api/play/games/${gameId}`, { token: hostToken })) as {
      game: { campaignSummary: string; turnRound: number; status: string };
      session: { version: number };
      story: Array<{ kind: string; text: string }>;
      rolls: unknown[];
      party: unknown[];
      opponents: Array<{ name: string; resources: { hp: { current: number } } }>;
      members: unknown[];
    };
    const samState = (await api(`/api/play/games/${gameId}`, { token: samToken })) as {
      session: { version: number };
      story: Array<{ text: string }>;
    };

    if (hostState.members.length !== 2) throw new Error('Expected 2 members');
    if (hostState.party.length !== 2) throw new Error('Expected 2 PCs');
    if (hostState.session.version !== samState.session.version) {
      throw new Error('Host and Sam see different session versions');
    }
    if (hostState.story.length !== samState.story.length) {
      throw new Error('Story feeds are out of sync');
    }
    if (!hostState.story.some((b) => b.kind === 'narration')) {
      throw new Error('Missing narration beats');
    }
    if (hostState.game.status !== 'playing') throw new Error('Game should be playing');
    console.log(
      `Sync OK  version=${hostState.session.version}  story beats=${hostState.story.length}  rolls=${hostState.rolls.length}  summary="${hostState.game.campaignSummary.slice(0, 80)}"`,
    );

    await mkdir(SCREEN_DIR, { recursive: true });
    const browser = await chromium.launch({
      args: ['--no-sandbox', '--disable-dev-shm-usage'],
    });
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
    await page.addInitScript(
      ({ token, id }) => {
        localStorage.setItem('ww_token', token);
        localStorage.setItem('ww_game', id);
      },
      { token: hostToken, id: gameId },
    );
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.waitForSelector('.story, .beat, .invite', { timeout: 15_000 });
    // Give fonts/layout a beat
    await page.waitForTimeout(500);
    const gamePath = path.join(SCREEN_DIR, 'game-screen.png');
    await page.screenshot({ path: gamePath, fullPage: true });
    console.log(`Wrote ${gamePath}`);

    const mobile = await browser.newPage({ viewport: { width: 390, height: 844 } });
    await mobile.addInitScript(
      ({ token, id }) => {
        localStorage.setItem('ww_token', token);
        localStorage.setItem('ww_game', id);
      },
      { token: samToken, id: gameId },
    );
    await mobile.goto(BASE, { waitUntil: 'networkidle' });
    await mobile.waitForSelector('.story, .beat, .invite', { timeout: 15_000 });
    await mobile.waitForTimeout(400);
    const mobilePath = path.join(SCREEN_DIR, 'game-screen-mobile.png');
    await mobile.screenshot({ path: mobilePath, fullPage: true });
    console.log(`Wrote ${mobilePath}`);
    await browser.close();

    await writeFile(
      path.join(SCREEN_DIR, 'e2e-summary.json'),
      JSON.stringify(
        {
          invite,
          gameId,
          version: hostState.session.version,
          storyBeats: hostState.story.length,
          rolls: hostState.rolls.length,
        },
        null,
        2,
      ),
    );
    console.log('Playtest e2e passed.');
  } finally {
    stop();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
