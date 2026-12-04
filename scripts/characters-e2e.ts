/**
 * Character creator + sheet end-to-end check with screenshots.
 * Starts the server (mock LLM), hosts a fantasy game, drives the step-by-step
 * creator in headless Chromium at phone size, then taps rolls on the sheet.
 *   npx tsx scripts/characters-e2e.ts
 */
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { existsSync } from 'node:fs';
import { chromium, type Page } from 'playwright';

const PORT = Number(process.env.E2E_PORT ?? 3571);
const BASE = `http://127.0.0.1:${PORT}`;
const SCREEN_DIR = process.env.SCREEN_DIR ?? '/workspace/screenshots';
const DB = '/tmp/westworld-characters-e2e.db';

async function waitForHealth(timeoutMs = 20_000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      if ((await fetch(`${BASE}/api/health`)).ok) return;
    } catch {
      /* booting */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error('server not healthy');
}

async function api(p: string, body?: unknown, token?: string) {
  const headers: Record<string, string> = {};
  if (body) headers['content-type'] = 'application/json';
  if (token) headers['x-player-token'] = token;
  const res = await fetch(`${BASE}${p}`, { method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined });
  const data = (await res.json()) as any;
  if (!res.ok) throw new Error(`${p}: ${JSON.stringify(data)}`);
  return data;
}

function startServer(): ChildProcess {
  const child = spawn(process.execPath, ['--import', 'tsx', 'src/backend/server.ts'], {
    cwd: process.cwd(),
    env: { ...process.env, PORT: String(PORT), HOST: '127.0.0.1', LLM_PROVIDER: 'mock', DATABASE_PATH: DB },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr?.on('data', (b) => process.stderr.write(b));
  return child;
}

async function next(page: Page) {
  await page.click('#creator-next');
  await page.waitForTimeout(120);
}

async function main() {
  await rm(DB, { force: true });
  const server = startServer();
  try {
    await waitForHealth();
    const host = await api('/api/play/games', { templateId: 'fantasy', concept: 'A goblin ambush on the old forest road.', hostName: 'Jay', seed: 7 });
    const gameId = host.game.id as string;
    // A second player makes a wizard through the API so the party has a caster.
    const p2 = await api('/api/play/games/join', { inviteCode: host.game.inviteCode, displayName: 'Nyx' });
    await api(`/api/play/games/${gameId}/characters`, {
      name: 'Nyx Vell', raceId: 'elf', subraceId: 'high_elf', classId: 'wizard', backgroundId: 'acolyte', abilityMethod: 'point_buy',
      baseAbilities: { str: 8, dex: 14, con: 14, int: 15, wis: 12, cha: 8 }, classSkills: ['arcana', 'investigation'], racialCantrip: 'prestidigitation',
      cantrips: ['fire_bolt', 'mage_hand', 'light'], spells: ['magic_missile', 'shield', 'sleep', 'mage_armor'],
    }, p2.token);

    await mkdir(SCREEN_DIR, { recursive: true });
    const executablePath = process.env.CHROME_PATH ?? (existsSync('/usr/bin/google-chrome') ? '/usr/bin/google-chrome' : undefined);
    const browser = await chromium.launch({ executablePath, headless: true, args: ['--no-sandbox', '--disable-dev-shm-usage'] });
    const page = await browser.newPage({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2 });
    page.on('pageerror', (e) => console.error('pageerror', e.message));
    await page.addInitScript(({ token, id }) => { localStorage.setItem('ww_token', token); localStorage.setItem('ww_game', id); }, { token: host.token, id: gameId });
    await page.goto(BASE, { waitUntil: 'networkidle' });
    await page.click('#open-creator');
    await page.waitForSelector('[data-race="dwarf"]');
    await page.click('[data-race="dwarf"]');
    await next(page);
    await page.click('[data-class="fighter"]');
    await next(page);
    await page.click('[data-method="roll"]');
    await page.click('#roll-abilities');
    await page.waitForSelector('.abil select');
    await page.waitForTimeout(250);
    const creatorShot = path.join(SCREEN_DIR, 'character-creator.png');
    await page.screenshot({ path: creatorShot, fullPage: true });
    await next(page);
    await next(page); // background: acolyte
    await page.click('input[name=classSkill][value=athletics]');
    await page.click('input[name=classSkill][value=perception]');
    await next(page);
    await next(page); // equipment defaults
    await page.fill('[data-field="name"]', 'Brakka Stonehelm');
    await page.fill('[data-field="description"]', 'Gruff, loyal, hums old mining songs.');
    await page.click('#suggest-backstory');
    await page.waitForFunction(() => (document.querySelector('[data-field="backstory"]') as HTMLTextAreaElement)?.value.length > 20);
    await next(page);
    await page.click('#creator-create');
    await page.waitForSelector('#sheet .statrow', { timeout: 10_000 });
    await page.click('[data-mode="advantage"]');
    await page.locator('.skill-roll', { hasText: 'Athletics' }).click();
    await page.waitForSelector('#roll-toast');
    await page.waitForTimeout(300);
    const sheetShot = path.join(SCREEN_DIR, 'character-sheet.png');
    await page.setViewportSize({ width: 390, height: 1200 });
    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    await page.screenshot({ path: sheetShot });
    await page.screenshot({ path: path.join(SCREEN_DIR, 'character-sheet-full.png'), fullPage: true });
    const toast = await page.textContent('#roll-toast');
    console.log('Roll toast:', toast?.replace(/\s+/g, ' ').trim());

    const state = await api(`/api/play/games/${gameId}`, undefined, host.token);
    console.log('Party:', state.party.map((a: any) => `${a.name} ${JSON.stringify(state.sheets[a.id])}`).join(' | '));
    console.log('Last rolls:', state.rolls.slice(-3).map((r: any) => r.summary).join(' || '));
    console.log('Screenshots:', creatorShot, sheetShot);
    await browser.close();
  } finally {
    server.kill('SIGTERM');
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
