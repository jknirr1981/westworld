/**
 * SQL migrations. Written in portable SQLite dialect.
 * To move to Postgres later: swap the driver, change INTEGER booleans
 * (0/1) to BOOLEAN, and TEXT JSON columns to JSONB. Table/column names stay the same.
 */
export const MIGRATIONS: { id: string; sql: string }[] = [
  {
    id: '001_initial',
    sql: `
CREATE TABLE IF NOT EXISTS schema_migrations (
  id TEXT PRIMARY KEY,
  applied_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS players (
  id TEXT PRIMARY KEY,
  display_name TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS custom_templates (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  definition_json TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS worlds (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  concept TEXT NOT NULL,
  setting_summary TEXT NOT NULL DEFAULT '',
  template_id TEXT NOT NULL,
  template_snapshot TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (created_by) REFERENCES players(id)
);

CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  version INTEGER NOT NULL DEFAULT 0,
  seed INTEGER NOT NULL,
  rng_call_count INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (world_id) REFERENCES worlds(id)
);

CREATE TABLE IF NOT EXISTS actors (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL,
  player_id TEXT,
  kind TEXT NOT NULL,
  name TEXT NOT NULL,
  concept TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  stats_json TEXT NOT NULL,
  extras_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (world_id) REFERENCES worlds(id),
  FOREIGN KEY (player_id) REFERENCES players(id)
);

CREATE TABLE IF NOT EXISTS actor_resources (
  actor_id TEXT NOT NULL,
  resource_id TEXT NOT NULL,
  current INTEGER NOT NULL,
  max INTEGER,
  PRIMARY KEY (actor_id, resource_id),
  FOREIGN KEY (actor_id) REFERENCES actors(id)
);

CREATE TABLE IF NOT EXISTS actor_conditions (
  id TEXT PRIMARY KEY,
  actor_id TEXT NOT NULL,
  condition_id TEXT NOT NULL,
  remaining_rounds INTEGER,
  notes TEXT,
  applied_at TEXT NOT NULL,
  FOREIGN KEY (actor_id) REFERENCES actors(id)
);

CREATE TABLE IF NOT EXISTS item_defs (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL,
  name TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  category_id TEXT NOT NULL,
  properties_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (world_id) REFERENCES worlds(id)
);

CREATE TABLE IF NOT EXISTS inventory (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL,
  item_def_id TEXT NOT NULL,
  owner_actor_id TEXT NOT NULL,
  container_id TEXT,
  quantity INTEGER NOT NULL,
  equipped INTEGER NOT NULL DEFAULT 0,
  slot TEXT,
  notes TEXT,
  FOREIGN KEY (world_id) REFERENCES worlds(id),
  FOREIGN KEY (item_def_id) REFERENCES item_defs(id),
  FOREIGN KEY (owner_actor_id) REFERENCES actors(id),
  FOREIGN KEY (container_id) REFERENCES inventory(id)
);

CREATE TABLE IF NOT EXISTS encounters (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  name TEXT NOT NULL,
  status TEXT NOT NULL,
  round INTEGER NOT NULL DEFAULT 1,
  turn_order_json TEXT NOT NULL,
  current_turn_index INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  ended_at TEXT,
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE TABLE IF NOT EXISTS event_log (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL,
  session_id TEXT,
  at TEXT NOT NULL,
  type TEXT NOT NULL,
  actor_id TEXT,
  proposed_by TEXT,
  reason TEXT,
  payload_json TEXT NOT NULL,
  version_after INTEGER,
  FOREIGN KEY (world_id) REFERENCES worlds(id),
  FOREIGN KEY (session_id) REFERENCES sessions(id)
);

CREATE INDEX IF NOT EXISTS idx_sessions_world ON sessions(world_id);
CREATE INDEX IF NOT EXISTS idx_actors_world ON actors(world_id);
CREATE INDEX IF NOT EXISTS idx_inventory_owner ON inventory(owner_actor_id);
CREATE INDEX IF NOT EXISTS idx_events_world ON event_log(world_id, at);
CREATE INDEX IF NOT EXISTS idx_events_session ON event_log(session_id, at);
CREATE INDEX IF NOT EXISTS idx_encounters_session ON encounters(session_id);
`,
    },
  {
    id: '002_playtest',
    sql: `
CREATE TABLE IF NOT EXISTS games (
  id TEXT PRIMARY KEY,
  invite_code TEXT NOT NULL UNIQUE,
  world_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  host_player_id TEXT NOT NULL,
  content_rating TEXT NOT NULL DEFAULT 'teen',
  turn_mode TEXT NOT NULL DEFAULT 'all_submit',
  status TEXT NOT NULL,
  turn_round INTEGER NOT NULL DEFAULT 0,
  campaign_summary TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (world_id) REFERENCES worlds(id),
  FOREIGN KEY (session_id) REFERENCES sessions(id),
  FOREIGN KEY (host_player_id) REFERENCES players(id)
);

CREATE TABLE IF NOT EXISTS game_members (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  player_id TEXT NOT NULL,
  display_name TEXT NOT NULL,
  token TEXT NOT NULL UNIQUE,
  is_host INTEGER NOT NULL DEFAULT 0,
  actor_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (game_id) REFERENCES games(id),
  FOREIGN KEY (player_id) REFERENCES players(id),
  FOREIGN KEY (actor_id) REFERENCES actors(id),
  UNIQUE (game_id, player_id)
);

CREATE TABLE IF NOT EXISTS turn_intents (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  round INTEGER NOT NULL,
  member_id TEXT NOT NULL,
  actor_id TEXT,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL,
  FOREIGN KEY (game_id) REFERENCES games(id),
  UNIQUE (game_id, round, member_id)
);

CREATE TABLE IF NOT EXISTS story_beats (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  at TEXT NOT NULL,
  kind TEXT NOT NULL,
  speaker TEXT,
  text TEXT NOT NULL,
  payload_json TEXT,
  FOREIGN KEY (game_id) REFERENCES games(id)
);

CREATE TABLE IF NOT EXISTS roll_log (
  id TEXT PRIMARY KEY,
  game_id TEXT NOT NULL,
  session_id TEXT NOT NULL,
  at TEXT NOT NULL,
  actor_id TEXT,
  notation TEXT NOT NULL,
  result_json TEXT NOT NULL,
  summary TEXT NOT NULL,
  FOREIGN KEY (game_id) REFERENCES games(id)
);

CREATE TABLE IF NOT EXISTS llm_usage (
  id TEXT PRIMARY KEY,
  game_id TEXT,
  session_id TEXT,
  at TEXT NOT NULL,
  provider TEXT NOT NULL,
  model TEXT,
  purpose TEXT NOT NULL,
  input_tokens INTEGER NOT NULL,
  output_tokens INTEGER NOT NULL,
  total_tokens INTEGER NOT NULL,
  estimated_cost_usd REAL NOT NULL DEFAULT 0
);

CREATE INDEX IF NOT EXISTS idx_games_code ON games(invite_code);
CREATE INDEX IF NOT EXISTS idx_members_game ON game_members(game_id);
CREATE INDEX IF NOT EXISTS idx_members_token ON game_members(token);
CREATE INDEX IF NOT EXISTS idx_story_game ON story_beats(game_id, at);
CREATE INDEX IF NOT EXISTS idx_rolls_game ON roll_log(game_id, at);
CREATE INDEX IF NOT EXISTS idx_usage_game ON llm_usage(game_id);
`,
  },
  {
    id: '003_save_points',
    sql: `
CREATE TABLE IF NOT EXISTS save_points (
  id TEXT PRIMARY KEY,
  session_id TEXT NOT NULL,
  game_id TEXT,
  name TEXT NOT NULL,
  kind TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL,
  created_by TEXT,
  created_by_member_id TEXT,
  session_version INTEGER NOT NULL,
  snapshot_json TEXT NOT NULL,
  FOREIGN KEY (session_id) REFERENCES sessions(id),
  FOREIGN KEY (game_id) REFERENCES games(id)
);

CREATE INDEX IF NOT EXISTS idx_save_points_session ON save_points(session_id, created_at);
CREATE INDEX IF NOT EXISTS idx_save_points_game ON save_points(game_id, created_at);
`,
  },
  {
    id: '004_character_sheets',
    sql: `
CREATE TABLE IF NOT EXISTS character_sheets (
  actor_id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL,
  player_id TEXT,
  ruleset TEXT NOT NULL DEFAULT 'srd-5.1',
  genre_id TEXT NOT NULL,
  class_id TEXT NOT NULL,
  race_id TEXT NOT NULL,
  subrace_id TEXT,
  background_id TEXT NOT NULL,
  archetype_name TEXT NOT NULL,
  level INTEGER NOT NULL DEFAULT 1,
  state_json TEXT NOT NULL,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  FOREIGN KEY (actor_id) REFERENCES actors(id),
  FOREIGN KEY (world_id) REFERENCES worlds(id),
  FOREIGN KEY (player_id) REFERENCES players(id)
);

CREATE TABLE IF NOT EXISTS ability_roll_sets (
  id TEXT PRIMARY KEY,
  world_id TEXT NOT NULL,
  game_id TEXT,
  member_id TEXT,
  seed INTEGER NOT NULL,
  rolls_json TEXT NOT NULL,
  values_json TEXT NOT NULL,
  used_by_actor_id TEXT,
  created_at TEXT NOT NULL,
  FOREIGN KEY (world_id) REFERENCES worlds(id),
  FOREIGN KEY (game_id) REFERENCES games(id)
);

CREATE INDEX IF NOT EXISTS idx_character_sheets_world ON character_sheets(world_id);
CREATE INDEX IF NOT EXISTS idx_ability_rolls_game ON ability_roll_sets(game_id, member_id);
`,
  },
];
