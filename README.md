# Westworld Rules Engine + Game Backend

Authoritative game state for the Westworld project (`jknirr1981/westworld`).

This package owns **all numbers and state**: characters, HP and other resources, inventory, encounters, and an audit log. A built-in **storyteller** writes the prose and proposes actions; it never writes numbers itself. A narrator (Discord bot, web client, or LLM) should **read** a session snapshot and **propose structured actions**. The backend validates them, applies them atomically, logs them, and returns authoritative state for the AI to narrate from.

## The contract: AI tells the story, backend owns the numbers

1. A player supplies a **campaign concept** and picks a **genre template** (fantasy, sci-fi, modern/spy, WWII, or a custom one).
2. An optional LLM turns that concept into a setting, characters, NPCs, and starting gear (JSON only).
3. The backend **validates** that JSON against the template (zod) and **persists** the world in SQLite.
4. From then on the AI never invents HP, ammo, inventory counts, or other figures. It submits action proposals such as `damage`, `heal`, `add_item`, `spend_resource`, `use_item`, or `start_encounter`.
5. The backend accepts or rejects each proposal (entity exists, no negative inventory, resources stay in range, optimistic session version matches), applies a valid batch in one transaction, appends an event log, and returns a full state snapshot plus a compact **narration context**.

```mermaid
flowchart LR
  Player["Player concept"] --> API
  Narrator["AI narrator / Discord / web"] -->|"structured actions only"| API
  API["HTTP API / GameService"] --> Engine["Action engine + validators"]
  Engine --> DB[(SQLite — source of truth)]
  Engine --> SRD["Existing 5e SRD rules engine<br/>fantasy template only"]
  DB -->|"authoritative snapshot<br/>+ narration context"| Narrator
  LLM["Optional LLM<br/>OpenAI-compatible / mock"] -->|"JSON draft"| API
  API -->|"world-gen prompt"| LLM
```

## Legal / SRD footing

- The **fantasy** template uses only open **D&D 5e System Reference Document (SRD)** / CC-BY SRD mechanical concepts (ability scores, AC, HP, conditions, attack rolls, damage, death saves, etc.).
- It does **not** copy proprietary Wizards of the Coast book text, adventures, or non-SRD monsters/spells.
- Sci-fi, spy, and WWII templates are original mechanical sketches, not licensed properties.
- You are responsible for complying with the SRD license when you publish or ship derivative works.

## Requirements

- Node.js 18+ (tested on 24)

## Install

```bash
npm install
```

## Scripts

| Script | Description |
|--------|-------------|
| `npm test` | Run vitest (engine + backend) |
| `npm run build` | Compile TypeScript to `dist/` |
| `npm run demo` | Seeded 2v2 SRD combat demo |
| `npm run demo:backend` | Spy + sci-fi end-to-end flows with the mock LLM |
| `npm start` / `npm run server` | HTTP API + playtest web app on port 3000 (override with `PORT`) |

## Quick start — rules engine

```ts
import {
  createSeededRng,
  createFighterPc,
  createGoblin,
  createEncounter,
  startEncounter,
  attack,
  nextTurn,
  serializeSession,
  createSession,
  setEncounter,
} from 'westworld-rules-engine';

const rng = createSeededRng(42);
const fighter = createFighterPc();
const goblin = createGoblin();

let enc = createEncounter('enc-1', [fighter, goblin]);
enc = startEncounter(enc, rng);

const result = attack(enc, fighter.id, goblin.id, 0, rng);
enc = result.encounter;
enc = nextTurn(enc);

let session = createSession('s1', 'My game', 42, [fighter, goblin]);
session = setEncounter(session, enc);
const json = serializeSession(session); // send to Discord/web clients
```

## Quick start — backend library

```ts
import { GameService, MockLlmProvider } from 'westworld-rules-engine/backend';

const service = new GameService({
  databasePath: './data/westworld.db', // or omit for in-memory
  llm: new MockLlmProvider(),          // default if no LLM_API_KEY
});

const world = await service.generateWorld({
  concept: 'A James Bond-style infiltration of a Monte Carlo arms auction.',
  templateId: 'spy',
});

const result = service.proposeActions(world.session.id, {
  expectedVersion: world.session.version, // required — optimistic concurrency
  proposedBy: 'narrator',
  reason: 'Opening shot from the balcony',
  actions: [
    { type: 'spend_resource', actorId: /* pc id */, resourceId: 'ammo', amount: 1 },
    { type: 'damage', actorId: /* npc id */, amount: 5, damageType: 'ballistic' },
  ],
});

if (result.ok) {
  // result.narration is what the AI should read before speaking
  // result.state is the full authoritative snapshot
}
```

## How to run the server

```bash
npm install
npm start
# Westworld listening on http://0.0.0.0:3000
```

Then open `http://localhost:3000` for the playtest app. The JSON API is under `/api`.

Default database file: `./data/westworld.db` (created automatically). Override with `DATABASE_PATH`.

If no LLM key is set, world generation and the storyteller use the built-in **mock** provider (offline, deterministic, no API spend). That is enough to run tests, the demo, and a full local playtest.

### Env vars

Copy `.env.example` to `.env`. Nothing is required for a mock playtest.

| Variable | Meaning |
|----------|---------|
| `LLM_PROVIDER` | `mock`, `gemini`, or `openai`. If unset, a Gemini key wins, then `LLM_API_KEY`, else mock. |
| `GEMINI_API_KEY` | Free Google AI Studio key. |
| `GEMINI_MODEL` | Default **`gemini-3.5-flash-lite`** (free-tier Flash-Lite). |
| `LLM_API_KEY` | Bearer token for an OpenAI-compatible endpoint (xAI, etc.). |
| `LLM_BASE_URL` | Base URL including `/v1` (default `https://api.openai.com/v1`). xAI: `https://api.x.ai/v1`. |
| `LLM_MODEL` | Model name for the OpenAI-compatible provider (default `gpt-4o-mini`). |
| `PORT` | HTTP port (default `3000`). |
| `HOST` | Bind address (default `0.0.0.0`). |
| `DATABASE_PATH` | SQLite file path (default `./data/westworld.db`). |

The LLM drafts the world and narrates turns. It never writes HP or inventory itself.

## Play with your group

You can run a 2–6 player test night for free on a Windows laptop (Jay’s machine is `Tikitaki`, folder `C:\Users\Tikit`). Friends join from a phone or laptop browser.

### 1. Get the code running

In Command Prompt or PowerShell, from the project folder (after you unzip or `git clone` `jknirr1981/westworld`):

```bat
cd C:\Users\Tikit\westworld
npm install
copy .env.example .env
```

### 2. Optional: free Gemini key (better narration)

1. Open [Google AI Studio](https://aistudio.google.com/apikey) and sign in with a Google account.
2. Click **Get API key** / **Create API key**. You do not need a paid Cloud billing account for the free tier.
3. Edit `.env` in Notepad and set:

```
LLM_PROVIDER=gemini
GEMINI_API_KEY=your_key_here
GEMINI_MODEL=gemini-3.5-flash-lite
```

`gemini-3.5-flash-lite` is the default free-tier model (Gemini API `generateContent` at `https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent`). Skip this step to play entirely offline with the mock storyteller.

### 3. Start the server

```bat
npm start
```

On this laptop, open [http://localhost:3000](http://localhost:3000). Create a game, pick a genre, type a concept, and copy the 6-character invite code.

### 4. Share with friends on the same Wi-Fi

In Command Prompt:

```bat
ipconfig
```

Find the **IPv4 Address** for your Wi-Fi adapter (often `192.168.x.x` or `10.x.x.x`). Friends on the same network should open:

```
http://THAT-IP:3000
```

Windows Firewall may ask for permission the first time Node listens on port 3000; allow it on private networks. If friends cannot connect, allow the port once in an elevated Command Prompt:

```bat
netsh advfirewall firewall add rule name="Westworld playtest" dir=in action=allow protocol=TCP localport=3000
```

### 5. Share over the internet (free Cloudflare quick tunnel)

No Cloudflare account is required for a quick tunnel.

```bat
winget install --id Cloudflare.cloudflared
cloudflared tunnel --url http://localhost:3000
```

Leave that window open. cloudflared prints an `https://….trycloudflare.com` URL. Send that to your players. Keep `npm start` running as well.

### At the table

- Host creates the world and shares the invite code (or the tunnel URL plus the code).
- Everyone types a display name, makes a character (role + standard array or point-buy), then the host hits **Start the game**.
- Each player writes what their character does. When everyone has submitted, the storyteller resolves the turn automatically; the host can also hit **Resolve turn**.
- Refreshing the page rejoins the same game (name token is stored in the browser). All screens stay in sync over Server-Sent Events.
- Use **Save game** in the Saves panel to make a named save (leave the name blank and it is labeled `Autosave - <time>`). The engine also keeps a rolling auto-save after the opening and after each resolved turn (the last 5 auto-saves).
- The **host** can hit **Load** on a save (with a confirmation). That rewinds the story, the campaign summary, and everyone's stats, health, and inventory to that point, then bumps the session version and notifies every screen.
- **Leave table** returns you to the home screen without ending the game. Home and Join show a **Continue campaign** list of games this browser has joined, including each one's latest save.

Token use and an estimated list-price cost are stored per game in the database (useful later for pricing tiers). On the Gemini free tier you are not billed for those tokens.

## Genre templates

Every world is bound to a **template snapshot** (so later catalog edits cannot rewrite a live campaign):

- Configurable **stats** (STR/DEX…, or Hacking/Piloting, or Stealth/Marksmanship)
- Configurable **resources** (HP, shields, ammo, credits, sanity/nerve, cover, heat, etc.)
- Item categories, currencies, damage types, condition catalog
- `initiativeStat` and `primaryHealthResource`
- Optional `engineBridge: 'srd'` — the fantasy template delegates damage, healing, death saves, and initiative to the existing SRD engine

Built-in templates: `fantasy`, `scifi`, `spy`, `wwii`. You can also `POST /api/templates` with a custom definition.

## API endpoints

All JSON, prefixed with `/api`.

| Method | Path | Purpose |
|--------|------|---------|
| GET | `/api/health` | Liveness |
| GET | `/api/templates` | List genre templates |
| GET | `/api/templates/:id` | One template |
| POST | `/api/templates` | Register a custom template |
| POST | `/api/players` | Create a player account `{ displayName }` |
| GET | `/api/players/:id` | Get a player |
| POST | `/api/worlds/generate-prompt` | `{ concept, templateId }` → LLM prompt (run the model yourself) |
| POST | `/api/worlds/generate` | Concept + template → LLM (or mock) → validate → persist |
| POST | `/api/worlds/from-generation` | `{ concept, templateId, generated }` validate + persist an LLM JSON payload |
| POST | `/api/worlds` | Manually create an empty world + session |
| GET | `/api/worlds` | List worlds |
| GET | `/api/worlds/:id` | World + template snapshot |
| GET | `/api/worlds/:id/sessions` | Sessions in a world |
| POST | `/api/worlds/:id/sessions` | Start another session |
| GET | `/api/worlds/:id/characters` | Player characters |
| POST | `/api/worlds/:id/characters` | Create a PC |
| GET | `/api/worlds/:id/npcs` | NPCs / opponents |
| POST | `/api/worlds/:id/npcs` | Create an NPC |
| GET | `/api/worlds/:id/items` | Item definitions |
| POST | `/api/worlds/:id/items` | Create an item definition |
| GET | `/api/worlds/:id/events` | Append-only event log (`?sessionId&limit&offset`) |
| GET | `/api/sessions/:id` | Session metadata (includes `version`) |
| GET | `/api/sessions/:id/state` | Full authoritative snapshot |
| GET | `/api/sessions/:id/narration` | Compact narration context for the AI |
| GET | `/api/sessions/:id/encounter` | Current/latest encounter |
| GET | `/api/sessions/:id/events` | Event log for one session |
| POST | `/api/sessions/:id/actions` | **Action proposals** (see below) |
| GET | `/api/characters/:id` | Character / NPC snapshot |
| GET | `/api/characters/:id/inventory` | Inventory |
| GET | `/api/characters/:id/resources` | Resource tracks |
| GET | `/api/play/templates` | Templates with roles and creation rules |
| POST | `/api/play/games` | Host: create a game from a concept |
| POST | `/api/play/games/join` | Join with `{ inviteCode, displayName }` |
| GET | `/api/play/games/:id` | Play state (header `x-player-token`) |
| POST | `/api/play/games/:id/character` | Create a character |
| POST | `/api/play/games/:id/intent` | Submit a turn action |
| POST | `/api/play/games/:id/start` | Host starts the game |
| POST | `/api/play/games/:id/resolve` | Host advances the turn |
| GET | `/api/play/games/:id/stream` | SSE live updates (`?token=`) |
| POST | `/api/play/continue` | `{ campaigns: [{ gameId, token }] }` → continue-campaign list with latest saves |
| GET | `/api/play/games/:id/saves` | List save points for a game |
| POST | `/api/play/games/:id/saves` | Create a named save (`{ name? }`) |
| POST | `/api/play/games/:id/saves/:saveId/restore` | Host: load a save (atomic rewind + version bump) |

### Action proposals

`POST /api/sessions/:id/actions`

```json
{
  "expectedVersion": 3,
  "proposedBy": "narrator",
  "reason": "She fires twice from the balcony",
  "actions": [
    { "type": "spend_resource", "actorId": "…", "resourceId": "ammo", "amount": 2 },
    { "type": "damage", "actorId": "…", "amount": 7, "damageType": "ballistic" }
  ]
}
```

`expectedVersion` must match `session.version`. On success the version increments and the new snapshot is returned. On a stale version the API responds **409** with `VERSION_CONFLICT` and makes no changes. A batch is atomic: if any action fails, none of them apply.

Supported action types: `damage`, `heal`, `add_item`, `remove_item`, `transfer_item`, `equip_item`, `spend_resource`, `restore_resource`, `set_resource`, `apply_condition`, `remove_condition`, `use_item`, `spawn_npc`, `start_encounter`, `end_encounter`, `next_turn`, `set_stat`, `kill`, `stabilize`.

Rejection codes include `ENTITY_NOT_FOUND`, `NEGATIVE_INVENTORY`, `RESOURCE_RANGE`, `UNKNOWN_STAT`, `UNKNOWN_RESOURCE`, `UNKNOWN_CONDITION`, `UNKNOWN_DAMAGE_TYPE`, `UNKNOWN_CATEGORY`, `ENCOUNTER_STATE`, `VALIDATION_FAILED`.

## Storage

SQLite via **better-sqlite3**, with a small in-repo migrator (`src/backend/db/migrations.ts`). Schema is portable to Postgres later: table and column names stay the same; swap the driver, store JSON columns as `JSONB`, and use `BOOLEAN` instead of `0/1` integers. No paid services are required.

## Architecture (source layout)

```
src/
  dice/            Seeded RNG, d20, NdM, advantage/disadvantage
  creatures/       Creature model, HP, conditions, sample SRD stat blocks
  combat/          Encounter, initiative, attacks, death saves
  checks/          Ability checks & saving throws
  state/           Session state JSON serialize/deserialize
  index.ts         Public rules-engine API
  demo.ts          CLI 2v2 SRD demo
  demo-backend.ts  Spy + sci-fi backend demo
  backend/
    templates/     Genre templates (fantasy / sci-fi / spy / WWII / custom)
    schema/        Zod validators for world-gen JSON and actions
    db/            SQLite client, migrations, repositories
    actions/       Action validation + atomic apply
    srd-bridge.ts  Actor ↔ existing SRD Creature adapter
    ai/            Mock + Gemini + OpenAI-compatible providers, world-gen prompts
    narrator/      Storyteller prompts, JSON contract, retry loop
    play/          Invite codes, character creation, turn submissions, SSE hub, save points
    api/           Fastify HTTP app + play routes
    service.ts     GameService library facade
    server.ts      Process entry
    index.ts       Public backend API (`westworld-rules-engine/backend`)
  public/          Mobile-friendly playtest web app
tests/             Vitest — engine, backend, narrator, play
```

## How to push to GitHub

From the repo root (this project is meant to live in `jknirr1981/westworld`):

```bash
npm install
npm test
npm run build
npm run demo:backend
git add .
git commit -m "Add genre-agnostic game backend and SQLite state store"
git push
```

Do not commit `node_modules/`, `dist/`, `data/`, or `*.db` files (they are gitignored).

## Out of scope

Discord integration, real user accounts, billing, a full spell list or bestiary.

## License

MIT (engine and backend code). D&D SRD content remains under its own license terms.
