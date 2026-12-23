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
- Character creation (classes, races, the Acolyte background, skills, armor, weapons, cantrips and level 1–2 spells) uses **only SRD 5.1** content under **CC-BY-4.0**. Class, race, and spell descriptions are short paraphrases written for this app, not book text. Subclasses are the single SRD subclass per class. See [SRD attribution](#srd-51-attribution-cc-by-40).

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
| `npx tsx scripts/characters-e2e.ts` | Drives the character creator + sheet in headless Chrome and saves screenshots to `/workspace/screenshots` (set `CHROME_PATH` if Chrome is elsewhere) |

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
| `NODE_ENV` | Set to `production` in Docker/Railway. |
| `TRUST_PROXY` | Trust `X-Forwarded-*` from a reverse proxy. Default: `true` in production, otherwise `false`. |
| `SSE_HEARTBEAT_MS` | Live-update keep-alive ping interval (default `25000`). |
| `ADMIN_API_KEY` | Optional secret for the raw engine API. Unset means those routes return 401. |
| `CORS_ORIGIN` | Optional allowed browser origin. Unset means same-origin only. |

The LLM drafts the world and narrates turns. It never writes HP or inventory itself.

## Play with your group

You can run a 2–6 player test night for free on a Windows, macOS, or Linux laptop. Friends join from a phone or laptop browser.

### 1. Get the code running

In Command Prompt or PowerShell, from the project folder (after you unzip or `git clone` `jknirr1981/westworld`):

```bat
cd C:\path\to\westworld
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
- Everyone types a display name and taps **Create character (step by step)** (see [Characters](#characters-srd-51-character-sheets)), then the host hits **Start the game**. **Quick create** is still there for a fast, sheet-less character using the genre's simple stats.
- Each player writes what their character does. When everyone has submitted, the storyteller resolves the turn automatically; the host can also hit **Resolve turn**.
- Refreshing the page rejoins the same game (name token is stored in the browser). All screens stay in sync over Server-Sent Events.
- Use **Save game** in the Saves panel to make a named save (leave the name blank and it is labeled `Autosave - <time>`). The engine also keeps a rolling auto-save after the opening and after each resolved turn (the last 5 auto-saves).
- The **host** can hit **Load** on a save (with a confirmation). That rewinds the story, the campaign summary, and everyone's stats, health, and inventory to that point, then bumps the session version and notifies every screen.
- **Leave table** returns you to the home screen without ending the game. Home and Join show a **Continue campaign** list of games this browser has joined, including each one's latest save.

Token use and an estimated list-price cost are stored per game in the database (useful later for pricing tiers). On the Gemini free tier you are not billed for those tokens.

## Hosting with Docker

You do **not** need a static IP address or router port-forwarding. A Cloudflare Tunnel makes an outbound connection from your server to Cloudflare, and players connect through that.

### Docker on a home Linux server (Pop!_OS / Ubuntu) + Cloudflare Tunnel

1. Install Docker Engine and the Compose plugin ([Docker docs for Ubuntu](https://docs.docker.com/engine/install/ubuntu/); Pop!_OS uses the same steps).
2. Get the code and start it:

```bash
git clone https://github.com/jknirr1981/westworld.git
cd westworld
cp .env.example .env      # optional: add GEMINI_API_KEY for real AI narration
docker compose up -d --build
```

The game is then at `http://<server-ip>:3000` for anyone on your home Wi-Fi. The SQLite database lives in the named volume `westworld_data` (mounted at `/data`), so it survives rebuilds and restarts. Check health with `curl http://localhost:3000/api/health`.

3. Share over the internet — pick one:

**Quick tunnel** (free, no Cloudflare account; the URL changes on restart):

```bash
docker compose --profile quick-tunnel up -d --build
docker compose logs tunnel-quick    # look for the https://….trycloudflare.com URL
```

**Named tunnel** (permanent address on your own domain): create a tunnel in the Cloudflare Zero Trust dashboard, add a public hostname that points to `http://westworld:3000`, put its token in `.env` as `CLOUDFLARE_TUNNEL_TOKEN=...`, then:

```bash
docker compose --profile named-tunnel up -d --build
```

Useful commands: `docker compose logs -f westworld`, `docker compose down` (keeps the volume), `docker compose pull && docker compose up -d --build` after `git pull`.

The container runs as a non-root user with a read-only filesystem (only `/data` and `/tmp` are writable), and shuts down cleanly on `docker stop`.

### Deploying to Railway (Free plan)

1. In [Railway](https://railway.com), create a new project and choose **Deploy from GitHub repo** → `jknirr1981/westworld`. Railway reads `railway.toml` and builds the `Dockerfile`.
2. Add a **Volume** to the service and set its mount path to `/data`.
3. Under **Variables**, set:
   - `DATABASE_PATH=/data/westworld.db`
   - `GEMINI_API_KEY=<your free Google AI Studio key>` (and optionally `LLM_PROVIDER=gemini`)
   - optionally `ADMIN_API_KEY=<a long random secret>`
4. Under **Settings → Networking**, click **Generate Domain**. Open that URL to play.

Railway injects `PORT` itself, and `/api/health` is used as the health check.

## Characters (SRD 5.1 character sheets)

Players pick a **class** and the engine applies the 5e SRD rules for it: hit points, proficiencies, saving throws, features by level, spell slots, attacks, and AC. Nobody has to do the math.

### Step-by-step creator (phone friendly)

1. **Origin** — race and subrace (Dwarf, Elf, Halfling, Human, Dragonborn, Gnome, Half-Elf, Half-Orc, Tiefling). Racial ability bonuses and traits are applied automatically. Non-fantasy genres offer Human and a flexible **Specialist** origin (+1 to two abilities, one bonus skill; not SRD, written for this app).
2. **Class** — all 12 SRD classes, each with its SRD subclass, shown under the genre's archetype name (see below). Fighters pick a fighting style.
3. **Abilities** — **roll 4d6 drop lowest** (rolled on the server with a logged seed; every roll and re-roll lands in the table's dice log), **standard array** (15, 14, 13, 12, 10, 8), or **27-point buy** (8–15).
4. **Background** — Acolyte (SRD) or a custom background with two skills of your choice.
5. **Skills** — the class's skill picks (plus Half-Elf / Specialist picks, and Rogue expertise).
6. **Gear** — the class's SRD starting-equipment choices, renamed for the genre (a longsword becomes a *mono-sword* in sci-fi, a *sword cane* in spy, an *officer’s sabre* in WWII). Armor, a weapon, and a shield are equipped automatically.
7. **Powers** — cantrips and level-1 spells for casters that start at level 1.
8. **Details** — name, alignment, appearance, personality, and backstory, with an optional **✨ Suggest a backstory** button (uses the storyteller AI).
9. **Review** — then the engine builds the character and opens the sheet.

Illegal choices (wrong number of skills, skills not on the class list, spells off-list or above your level, an over-budget point buy, scores that don't match the server roll, ASIs above 20…) are rejected by Zod + rule checks with a readable error.

### The sheet

Full sheet with **tap-to-roll** on abilities, saving throws, all 18 skills, initiative, weapon attacks (to-hit and damage), spell attacks, spell damage and healing, plus an **Adv / Normal / Dis** toggle. Every roll uses the engine's seeded session RNG, is written to the event log and the dice log, and is broadcast to every screen over SSE. The owner (or the host) can roll; everyone can view party sheets.

Derived stats: ability modifiers, proficiency bonus, HP (max hit die at level 1, then roll or take the average each level), AC (armor + Dex cap, shield, Unarmored Defense for Barbarian/Monk, Draconic Resilience, Defense style), initiative, speed (heavy-armor Strength penalty, Monk and Barbarian speed), saves, skills (expertise, Jack of All Trades, Remarkable Athlete), passive Perception, weapon attacks (finesse, Monk martial arts, Archery/Dueling, Champion crit range), spell save DC, spell attack bonus, spell slots (full, half, and pact casters), class resources (Rage, Ki, Sneak Attack dice, etc.), and features up to the current level.

**Level up** (owner or host): HP by roll or average, Ability Score Improvements at the right levels (exactly +2, max 20), subclass unlocks, new cantrips/spells, expertise, fighting styles, Lore bard bonus skills.

### How the engine uses sheets

The AI narrator still only *proposes* actions; the engine resolves them with sheet values:

- `{"type":"check","actorId","skillId":"stealth","dc":13}` — rolls the PC's real Stealth modifier. `statId` + `"save": true` rolls a saving throw. `mode` can be `advantage` / `disadvantage`.
- `{"type":"attack","actorId","targetId","attackId"}` — rolls to hit against the target's AC (its sheet AC, or `extras.armorClass`, or 10), then rolls and applies damage on a hit (doubled dice on a crit).
- `{"type":"sheet_roll","actorId","kind","key","mode"}` — any sheet roll (ability, save, skill, initiative, attack, damage, spell_attack, spell_damage, spell_heal).

The narrator's state now includes each PC's level, archetype, AC, proficient skills, attacks (with `attackId`), and spell DC. Sheet stats are also projected onto the genre's own stats (e.g. spy *Agility* ← DEX), so older actions and templates keep working.

### Genre archetypes (same mechanics, new names)

| SRD class | Sci-fi | Spy | WWII |
|---|---|---|---|
| Fighter | Soldier | Operative | Infantry |
| Rogue | Pilot | Infiltrator | Saboteur |
| Wizard | Hacker | Tech | Codebreaker |
| Cleric | Medic | Handler | Medic |
| Bard | Envoy | Face | Radio Operator |
| Barbarian | Shock Trooper | Enforcer | Assault Trooper |
| Druid | Xenobiologist | Chemist | Partisan |
| Monk | Zero-G Brawler | Martial Artist | Commando |
| Paladin | Guardian | Bodyguard | Officer |
| Ranger | Scout | Marksman | Sniper |
| Sorcerer | Psion | Wildcard | Demolitions Expert |
| Warlock | Augment | Double Agent | Intelligence Agent |

Custom templates get the SRD names by default; they can be renamed in code with `genreProfileFor(template, { fighter: 'Gunslinger', … })`. Spells are presented under the genre's "powers" label (Tech & psionic powers, Gadgets & tricks, Field techniques).

### Character API

Play routes (send the player token in `x-player-token`):

| Method | Path | What it does |
|---|---|---|
| GET | `/api/play/games/:id/character-options` | Races, classes (with genre archetype names), backgrounds, skills, equipment choices, spells, SRD license |
| POST | `/api/play/games/:id/ability-rolls` | Server rolls 4d6-drop-lowest ×6; logged + broadcast; returns `rollSet.id` to use at creation |
| POST | `/api/play/games/:id/characters` | Create a sheet character (body = choices; see `characterChoicesSchema`) |
| GET | `/api/play/games/:id/characters/:actorId/sheet` | Full computed sheet |
| POST | `/api/play/games/:id/characters/:actorId/level-up` | `{ hpMethod, asi?, fightingStyle?, expertise?, bonusSkills?, cantrips?, spells? }` |
| POST | `/api/play/games/:id/characters/:actorId/roll` | `{ kind, key?, mode?, crit?, dc? }` — logged to the dice log and broadcast over SSE (`roll` + `state` events) |
| POST | `/api/play/games/:id/backstory` | `{ name, raceId, classId, backgroundId, notes }` → AI-suggested backstory |

Generic routes (for tools and tests): `GET /api/characters/options?templateId=`, `POST /api/worlds/:worldId/ability-rolls`, `POST /api/worlds/:worldId/sheet-characters` (body = choices + `sessionId`), `GET /api/characters/:actorId/sheet`, `POST /api/sessions/:sessionId/characters/:actorId/level-up`, `POST /api/sessions/:sessionId/characters/:actorId/roll`, `GET /api/srd/attribution`.

Example creation body:

```json
{
  "name": "Brakka", "raceId": "dwarf", "subraceId": "hill_dwarf", "classId": "fighter",
  "backgroundId": "acolyte", "abilityMethod": "standard_array",
  "baseAbilities": { "str": 15, "dex": 13, "con": 14, "int": 8, "wis": 12, "cha": 10 },
  "classSkills": ["athletics", "perception"], "fightingStyle": "defense",
  "equipment": { "armor": "chain", "weapons": "sword_board" }
}
```

### Storage

Migration `004_character_sheets` adds `character_sheets` (one row per PC, keyed to `actors.id`, with class/race/level columns plus the full choice state as JSON) and `ability_roll_sets` (server-side rolls, each usable once). Gear lives in the normal inventory tables and HP in the normal resources table, so AC and attacks always reflect what is actually equipped. Save points capture and restore sheets. Plain SQL types only, so it ports to Postgres the same way as the rest of the schema.

### Current limits

- Spell slot spending, short/long rests, and per-day resource tracking are not tracked by the engine yet (slots and uses are shown; the narrator keeps track in the story).
- Spells cover cantrips and levels 1–2 (higher-level casters can still pick only those). Wizards' spellbook vs prepared list is simplified to a single "prepared" list; Bard Magical Secrets and spell swapping on level-up are not modeled.
- Multiclassing, feats, and non-SRD subclasses/races/backgrounds are not included.

### SRD 5.1 attribution (CC-BY-4.0)

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

Westworld is not affiliated with or endorsed by Wizards of the Coast. The same notice is returned by `GET /api/srd/attribution`, included in the character-options payload and on every sheet, and shown in the web app.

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
  characters/      SRD 5.1 data (classes, races, spells, gear), builder, derived stats, genre archetypes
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
    characters/    Sheet persistence/sync + character service (create, level up, sheet rolls)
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

Discord integration, real user accounts, billing, spells above level 2, multiclassing, feats, or a full bestiary.

## License

MIT (engine and backend code). SRD 5.1 content is used under CC-BY-4.0 — see [SRD 5.1 attribution](#srd-51-attribution-cc-by-40).
