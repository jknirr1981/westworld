import type {
  ContentRating,
  GameMemberRecord,
  GameRecord,
  GameStatus,
  LlmUsage,
  RollLogEntry,
  StoryBeat,
  UsageTotals,
} from '../types.js';
import { GameError } from '../types.js';
import type { Db } from './client.js';
import { newId, nowIso } from './client.js';

const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export function randomInviteCode(length = 6): string {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  let out = '';
  for (const b of bytes) out += CODE_ALPHABET[b % CODE_ALPHABET.length];
  return out;
}

function mapGame(row: {
  id: string;
  invite_code: string;
  world_id: string;
  session_id: string;
  host_player_id: string;
  content_rating: ContentRating;
  turn_mode: string;
  status: GameStatus;
  turn_round: number;
  campaign_summary: string;
  created_at: string;
  updated_at: string;
}): GameRecord {
  return {
    id: row.id,
    inviteCode: row.invite_code,
    worldId: row.world_id,
    sessionId: row.session_id,
    hostPlayerId: row.host_player_id,
    contentRating: row.content_rating,
    turnMode: row.turn_mode,
    status: row.status,
    turnRound: row.turn_round,
    campaignSummary: row.campaign_summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapMember(row: {
  id: string;
  game_id: string;
  player_id: string;
  display_name: string;
  token: string;
  is_host: number;
  actor_id: string | null;
  created_at: string;
}): GameMemberRecord {
  return {
    id: row.id,
    gameId: row.game_id,
    playerId: row.player_id,
    displayName: row.display_name,
    token: row.token,
    isHost: row.is_host === 1,
    actorId: row.actor_id,
    createdAt: row.created_at,
  };
}

export function insertGame(
  db: Db,
  input: {
    worldId: string;
    sessionId: string;
    hostPlayerId: string;
    contentRating?: ContentRating;
  },
): GameRecord {
  const id = newId();
  const ts = nowIso();
  let code = randomInviteCode();
  const stmt = db.prepare(
    `INSERT INTO games (id, invite_code, world_id, session_id, host_player_id, content_rating, turn_mode, status, turn_round, campaign_summary, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, 'all_submit', 'lobby', 0, '', ?, ?)`,
  );
  for (let i = 0; i < 8; i++) {
    try {
      stmt.run(
        id,
        code,
        input.worldId,
        input.sessionId,
        input.hostPlayerId,
        input.contentRating ?? 'teen',
        ts,
        ts,
      );
      return getGame(db, id)!;
    } catch (err) {
      const msg = (err as Error).message ?? '';
      if (!msg.includes('UNIQUE')) throw err;
      code = randomInviteCode();
    }
  }
  throw new GameError('INTERNAL_ERROR', 'Could not allocate a unique invite code', undefined, 500);
}

export function getGame(db: Db, id: string): GameRecord | undefined {
  const row = db.prepare('SELECT * FROM games WHERE id = ?').get(id) as
    | Parameters<typeof mapGame>[0]
    | undefined;
  return row ? mapGame(row) : undefined;
}

export function getGameByCode(db: Db, code: string): GameRecord | undefined {
  const row = db
    .prepare('SELECT * FROM games WHERE invite_code = ?')
    .get(code.trim().toUpperCase()) as Parameters<typeof mapGame>[0] | undefined;
  return row ? mapGame(row) : undefined;
}

export function requireGame(db: Db, id: string): GameRecord {
  const game = getGame(db, id);
  if (!game) throw new GameError('ENTITY_NOT_FOUND', `Game not found: ${id}`, { gameId: id }, 404);
  return game;
}

export function requireGameByCode(db: Db, code: string): GameRecord {
  const game = getGameByCode(db, code);
  if (!game) {
    throw new GameError('ENTITY_NOT_FOUND', `No game found for invite code ${code}`, { code }, 404);
  }
  return game;
}

export function updateGame(
  db: Db,
  id: string,
  patch: Partial<Pick<GameRecord, 'status' | 'turnRound' | 'campaignSummary'>>,
): GameRecord {
  const current = requireGame(db, id);
  db.prepare(
    `UPDATE games SET status = ?, turn_round = ?, campaign_summary = ?, updated_at = ? WHERE id = ?`,
  ).run(
    patch.status ?? current.status,
    patch.turnRound ?? current.turnRound,
    patch.campaignSummary ?? current.campaignSummary,
    nowIso(),
    id,
  );
  return requireGame(db, id);
}

export function insertMember(
  db: Db,
  input: {
    gameId: string;
    playerId: string;
    displayName: string;
    isHost?: boolean;
    token?: string;
  },
): GameMemberRecord {
  const id = newId();
  const token = input.token ?? newId();
  const ts = nowIso();
  db.prepare(
    `INSERT INTO game_members (id, game_id, player_id, display_name, token, is_host, actor_id, created_at)
     VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
  ).run(id, input.gameId, input.playerId, input.displayName, token, input.isHost ? 1 : 0, ts);
  return getMember(db, id)!;
}

export function getMember(db: Db, id: string): GameMemberRecord | undefined {
  const row = db.prepare('SELECT * FROM game_members WHERE id = ?').get(id) as
    | Parameters<typeof mapMember>[0]
    | undefined;
  return row ? mapMember(row) : undefined;
}

export function getMemberByToken(db: Db, token: string): GameMemberRecord | undefined {
  const row = db.prepare('SELECT * FROM game_members WHERE token = ?').get(token) as
    | Parameters<typeof mapMember>[0]
    | undefined;
  return row ? mapMember(row) : undefined;
}

export function listMembers(db: Db, gameId: string): GameMemberRecord[] {
  const rows = db
    .prepare('SELECT * FROM game_members WHERE game_id = ? ORDER BY created_at')
    .all(gameId) as Parameters<typeof mapMember>[0][];
  return rows.map(mapMember);
}

export function setMemberActor(db: Db, memberId: string, actorId: string | null): GameMemberRecord {
  db.prepare('UPDATE game_members SET actor_id = ? WHERE id = ?').run(actorId, memberId);
  return getMember(db, memberId)!;
}

export function listAllIntents(db: Db, gameId: string): Array<{
  id: string;
  gameId: string;
  sessionId: string;
  round: number;
  memberId: string;
  actorId: string | null;
  text: string;
  createdAt: string;
}> {
  const rows = db
    .prepare(
      `SELECT id, game_id, session_id, round, member_id, actor_id, text, created_at
       FROM turn_intents WHERE game_id = ? ORDER BY round, created_at`,
    )
    .all(gameId) as Array<{
    id: string;
    game_id: string;
    session_id: string;
    round: number;
    member_id: string;
    actor_id: string | null;
    text: string;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    gameId: r.game_id,
    sessionId: r.session_id,
    round: r.round,
    memberId: r.member_id,
    actorId: r.actor_id,
    text: r.text,
    createdAt: r.created_at,
  }));
}

export function upsertIntent(
  db: Db,
  input: {
    gameId: string;
    sessionId: string;
    round: number;
    memberId: string;
    actorId: string | null;
    text: string;
  },
): { id: string; text: string } {
  const existing = db
    .prepare(
      'SELECT id FROM turn_intents WHERE game_id = ? AND round = ? AND member_id = ?',
    )
    .get(input.gameId, input.round, input.memberId) as { id: string } | undefined;
  const ts = nowIso();
  if (existing) {
    db.prepare('UPDATE turn_intents SET text = ?, actor_id = ?, created_at = ? WHERE id = ?').run(
      input.text,
      input.actorId,
      ts,
      existing.id,
    );
    return { id: existing.id, text: input.text };
  }
  const id = newId();
  db.prepare(
    `INSERT INTO turn_intents (id, game_id, session_id, round, member_id, actor_id, text, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.gameId,
    input.sessionId,
    input.round,
    input.memberId,
    input.actorId,
    input.text,
    ts,
  );
  return { id, text: input.text };
}

export function listIntents(
  db: Db,
  gameId: string,
  round: number,
): Array<{ id: string; memberId: string; actorId: string | null; text: string; createdAt: string }> {
  const rows = db
    .prepare(
      `SELECT id, member_id, actor_id, text, created_at FROM turn_intents
       WHERE game_id = ? AND round = ? ORDER BY created_at`,
    )
    .all(gameId, round) as Array<{
    id: string;
    member_id: string;
    actor_id: string | null;
    text: string;
    created_at: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    memberId: r.member_id,
    actorId: r.actor_id,
    text: r.text,
    createdAt: r.created_at,
  }));
}

export function insertStoryBeat(
  db: Db,
  input: {
    gameId: string;
    sessionId: string;
    kind: StoryBeat['kind'];
    speaker?: string | null;
    text: string;
    payload?: unknown;
  },
): StoryBeat {
  const id = newId();
  const at = nowIso();
  db.prepare(
    `INSERT INTO story_beats (id, game_id, session_id, at, kind, speaker, text, payload_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.gameId,
    input.sessionId,
    at,
    input.kind,
    input.speaker ?? null,
    input.text,
    JSON.stringify(input.payload ?? {}),
  );
  return {
    id,
    gameId: input.gameId,
    sessionId: input.sessionId,
    at,
    kind: input.kind,
    speaker: input.speaker ?? null,
    text: input.text,
    payload: input.payload ?? {},
  };
}

export function listStory(db: Db, gameId: string, limit = 200): StoryBeat[] {
  const rows = db
    .prepare(
      `SELECT * FROM (
        SELECT * FROM story_beats WHERE game_id = ? ORDER BY at DESC, id DESC LIMIT ?
      ) recent ORDER BY at ASC, id ASC`,
    )
    .all(gameId, limit) as Array<{
    id: string;
    game_id: string;
    session_id: string;
    at: string;
    kind: StoryBeat['kind'];
    speaker: string | null;
    text: string;
    payload_json: string | null;
  }>;
  return rows.map((r) => ({
    id: r.id,
    gameId: r.game_id,
    sessionId: r.session_id,
    at: r.at,
    kind: r.kind,
    speaker: r.speaker,
    text: r.text,
    payload: r.payload_json ? (JSON.parse(r.payload_json) as unknown) : {},
  }));
}

export function insertRoll(
  db: Db,
  input: {
    gameId: string;
    sessionId: string;
    actorId?: string | null;
    notation: string;
    result: unknown;
    summary: string;
  },
): RollLogEntry {
  const id = newId();
  const at = nowIso();
  db.prepare(
    `INSERT INTO roll_log (id, game_id, session_id, at, actor_id, notation, result_json, summary)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    input.gameId,
    input.sessionId,
    at,
    input.actorId ?? null,
    input.notation,
    JSON.stringify(input.result ?? {}),
    input.summary,
  );
  return {
    id,
    gameId: input.gameId,
    sessionId: input.sessionId,
    at,
    actorId: input.actorId ?? null,
    notation: input.notation,
    result: input.result ?? {},
    summary: input.summary,
  };
}

export function listRolls(db: Db, gameId: string, limit = 100): RollLogEntry[] {
  const rows = db
    .prepare(`SELECT * FROM (
        SELECT * FROM roll_log WHERE game_id = ? ORDER BY at DESC, id DESC LIMIT ?
      ) recent ORDER BY at ASC, id ASC`)
    .all(gameId, limit) as Array<{
    id: string;
    game_id: string;
    session_id: string;
    at: string;
    actor_id: string | null;
    notation: string;
    result_json: string;
    summary: string;
  }>;
  return rows.map((r) => ({
    id: r.id,
    gameId: r.game_id,
    sessionId: r.session_id,
    at: r.at,
    actorId: r.actor_id,
    notation: r.notation,
    result: JSON.parse(r.result_json) as unknown,
    summary: r.summary,
  }));
}

export function insertUsage(
  db: Db,
  input: {
    gameId?: string | null;
    sessionId?: string | null;
    provider: string;
    model?: string;
    purpose: string;
    usage: LlmUsage;
  },
): void {
  db.prepare(
    `INSERT INTO llm_usage (id, game_id, session_id, at, provider, model, purpose, input_tokens, output_tokens, total_tokens, estimated_cost_usd)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    newId(),
    input.gameId ?? null,
    input.sessionId ?? null,
    nowIso(),
    input.provider,
    input.model ?? null,
    input.purpose,
    input.usage.inputTokens,
    input.usage.outputTokens,
    input.usage.totalTokens,
    input.usage.estimatedCostUsd,
  );
}

export function usageTotals(db: Db, gameId: string): UsageTotals {
  const row = db
    .prepare(
      `SELECT
         COALESCE(SUM(input_tokens), 0) AS input_tokens,
         COALESCE(SUM(output_tokens), 0) AS output_tokens,
         COALESCE(SUM(total_tokens), 0) AS total_tokens,
         COALESCE(SUM(estimated_cost_usd), 0) AS estimated_cost_usd,
         COUNT(*) AS calls
       FROM llm_usage WHERE game_id = ?`,
    )
    .get(gameId) as {
    input_tokens: number;
    output_tokens: number;
    total_tokens: number;
    estimated_cost_usd: number;
    calls: number;
  };
  return {
    inputTokens: row.input_tokens,
    outputTokens: row.output_tokens,
    totalTokens: row.total_tokens,
    estimatedCostUsd: row.estimated_cost_usd,
    calls: row.calls,
  };
}
