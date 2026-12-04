/**
 * Domain types for the Westworld genre-agnostic game backend.
 * The AI narrates; this layer owns all numbers and state.
 */

export class GameError extends Error {
  readonly code: string;
  readonly details?: unknown;
  readonly httpStatus: number;

  constructor(
    code: string,
    message: string,
    details?: unknown,
    httpStatus = 400,
  ) {
    super(message);
    this.name = 'GameError';
    this.code = code;
    this.details = details;
    this.httpStatus = httpStatus;
  }
}

export class ConflictError extends GameError {
  constructor(message: string, details?: unknown) {
    super('VERSION_CONFLICT', message, details, 409);
    this.name = 'ConflictError';
  }
}

export interface StatDefinition {
  id: string;
  name: string;
  description?: string;
  min: number;
  max: number;
  default: number;
}

export interface ResourceDefinition {
  id: string;
  name: string;
  description?: string;
  min: number;
  default: number;
  /** If true, the resource has a per-actor maximum (HP, shields, cover). */
  hasMax: boolean;
  defaultMax?: number;
  /** Optional absolute cap applied on top of a personal max. */
  absoluteMax?: number;
}

export interface NamedCatalogEntry {
  id: string;
  name: string;
  description?: string;
}

export interface GenreTemplate {
  id: string;
  name: string;
  description: string;
  stats: StatDefinition[];
  resources: ResourceDefinition[];
  itemCategories: NamedCatalogEntry[];
  currencies: NamedCatalogEntry[];
  damageTypes: NamedCatalogEntry[];
  conditions: NamedCatalogEntry[];
  /** Stat used for initiative (SRD-style modifier: floor((score-10)/2)). */
  initiativeStat: string;
  /** Resource treated as hit points for combat and death. */
  primaryHealthResource: string;
  /** When 'srd', damage/heal/initiative/death use the existing 5e engine. */
  engineBridge?: 'srd';
  builtIn: boolean;
  roles?: RoleDefinition[];
  creation?: CreationRules;
}

export type ActorKind = 'pc' | 'npc';

export type SessionStatus = 'lobby' | 'active' | 'paused' | 'ended';

export type EncounterStatus = 'idle' | 'active' | 'ended';

export interface PlayerRecord {
  id: string;
  displayName: string;
  createdAt: string;
}

export interface WorldRecord {
  id: string;
  name: string;
  concept: string;
  settingSummary: string;
  templateId: string;
  templateSnapshot: GenreTemplate;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SessionRecord {
  id: string;
  worldId: string;
  name: string;
  status: SessionStatus;
  version: number;
  seed: number;
  rngCallCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ActorRecord {
  id: string;
  worldId: string;
  playerId: string | null;
  kind: ActorKind;
  name: string;
  concept: string;
  description: string;
  stats: Record<string, number>;
  extras: ActorExtras;
  createdAt: string;
  updatedAt: string;
}

export interface ActorExtras {
  isDead: boolean;
  isStable: boolean;
  deathSaveSuccesses?: number;
  deathSaveFailures?: number;
  armorClass?: number;
  proficiencyBonus?: number;
  speed?: number;
  levelOrCr?: string;
  [key: string]: unknown;
}

export interface ResourceValue {
  actorId: string;
  resourceId: string;
  current: number;
  max: number | null;
}

export interface ConditionInstance {
  id: string;
  actorId: string;
  conditionId: string;
  remainingRounds: number | null;
  notes: string | null;
  appliedAt: string;
}

export interface ItemUseEffect {
  consume?: boolean;
  heal?: number;
  restoreResource?: { resourceId: string; amount: number };
  spendResource?: { resourceId: string; amount: number };
  applyCondition?: string;
  removeCondition?: string;
}

export interface ItemProperties {
  stackable?: boolean;
  unique?: boolean;
  weight?: number;
  damageDice?: string;
  damageType?: string;
  damageBonus?: number;
  weaponAbility?: string;
  proficient?: boolean;
  ranged?: boolean;
  armorBonus?: number;
  isContainer?: boolean;
  onUse?: ItemUseEffect;
  [key: string]: unknown;
}

export interface RoleDefinition {
  id: string;
  name: string;
  description: string;
  recommendedStats: Record<string, number>;
  startingGear: Array<{
    name: string;
    categoryId: string;
    description?: string;
    quantity?: number;
    equipped?: boolean;
    properties?: ItemProperties;
  }>;
}

export interface CreationRules {
  /** One value per stat; the player assigns the set. */
  standardArray: number[];
  pointBuyBudget: number;
  pointBuyStart: number;
  pointBuyMin: number;
  pointBuyMax: number;
  /** 'srd' uses 5e point-buy costs from 8; 'flat' charges 1 per point above start. */
  pointBuyMethod: 'srd' | 'flat';
}

export interface ItemDefRecord {
  id: string;
  worldId: string;
  name: string;
  description: string;
  categoryId: string;
  properties: ItemProperties;
  createdAt: string;
}

export interface InventoryInstance {
  id: string;
  worldId: string;
  itemDefId: string;
  ownerActorId: string;
  containerId: string | null;
  quantity: number;
  equipped: boolean;
  slot: string | null;
  notes: string | null;
}

export interface EncounterRecord {
  id: string;
  sessionId: string;
  name: string;
  status: EncounterStatus;
  round: number;
  turnOrder: string[];
  currentTurnIndex: number;
  createdAt: string;
  updatedAt: string;
  endedAt: string | null;
}

export interface EventLogEntry {
  id: string;
  worldId: string;
  sessionId: string | null;
  at: string;
  type: string;
  actorId: string | null;
  proposedBy: string | null;
  reason: string | null;
  payload: unknown;
  versionAfter: number | null;
}

export interface InventoryView extends InventoryInstance {
  item: ItemDefRecord;
}

export interface ActorSnapshot {
  id: string;
  worldId: string;
  playerId: string | null;
  kind: ActorKind;
  name: string;
  concept: string;
  description: string;
  stats: Record<string, number>;
  resources: Record<string, { current: number; max: number | null }>;
  conditions: ConditionInstance[];
  extras: ActorExtras;
  inventory: InventoryView[];
  createdAt: string;
  updatedAt: string;
}

export interface SessionSnapshot {
  world: WorldRecord;
  session: SessionRecord;
  actors: ActorSnapshot[];
  itemDefs: ItemDefRecord[];
  encounter: EncounterRecord | null;
  recentEvents: EventLogEntry[];
}

export interface NarrationActor {
  id: string;
  name: string;
  kind: ActorKind;
  isDead: boolean;
  resources: Record<string, string>;
  conditions: string[];
  equipped: string[];
  inventorySummary: string;
  stats: Record<string, number>;
}

export interface NarrationContext {
  world: {
    id: string;
    name: string;
    genre: string;
    templateId: string;
    settingSummary: string;
  };
  session: {
    id: string;
    name: string;
    status: SessionStatus;
    version: number;
  };
  encounter: {
    id: string;
    name: string;
    status: EncounterStatus;
    round: number;
    currentActorId: string | null;
    currentActorName: string | null;
    turnOrder: string[];
  } | null;
  actors: NarrationActor[];
  recentEvents: Array<{ at: string; type: string; summary: string }>;
}

export interface AppliedAction {
  type: string;
  summary: string;
  payload?: unknown;
}

export interface ProposeActionsInput {
  expectedVersion: number;
  actions: ActionProposal[];
  reason?: string;
  proposedBy?: string;
}

export interface ProposeActionsSuccess {
  ok: true;
  version: number;
  applied: AppliedAction[];
  state: SessionSnapshot;
  narration: NarrationContext;
}

export interface ProposeActionsFailure {
  ok: false;
  error: { code: string; message: string; details?: unknown };
  version: number;
}

export type ProposeActionsResult = ProposeActionsSuccess | ProposeActionsFailure;

export type ActionProposal =
  | {
      type: 'damage';
      actorId: string;
      amount: number;
      damageType?: string;
      source?: string;
    }
  | { type: 'heal'; actorId: string; amount: number; source?: string }
  | {
      type: 'add_item';
      actorId: string;
      itemDefId?: string;
      item?: {
        name: string;
        description?: string;
        categoryId: string;
        properties?: ItemProperties;
      };
      quantity: number;
      containerId?: string;
    }
  | { type: 'remove_item'; instanceId: string; quantity: number }
  | {
      type: 'transfer_item';
      instanceId: string;
      toActorId: string;
      quantity: number;
    }
  | { type: 'equip_item'; instanceId: string; equipped: boolean; slot?: string }
  | {
      type: 'spend_resource';
      actorId: string;
      resourceId: string;
      amount: number;
    }
  | {
      type: 'restore_resource';
      actorId: string;
      resourceId: string;
      amount: number;
    }
  | {
      type: 'set_resource';
      actorId: string;
      resourceId: string;
      current: number;
      max?: number;
    }
  | {
      type: 'apply_condition';
      actorId: string;
      conditionId: string;
      remainingRounds?: number;
      notes?: string;
    }
  | { type: 'remove_condition'; actorId: string; conditionId: string }
  | { type: 'use_item'; instanceId: string }
  | {
      type: 'spawn_npc';
      npc: {
        name: string;
        concept?: string;
        description?: string;
        stats?: Record<string, number>;
        resources?: Record<string, { current: number; max?: number | null }>;
        inventory?: Array<{
          itemDefId?: string;
          item?: {
            name: string;
            description?: string;
            categoryId: string;
            properties?: ItemProperties;
          };
          quantity: number;
        }>;
      };
    }
  | { type: 'start_encounter'; actorIds: string[]; name?: string }
  | { type: 'end_encounter' }
  | { type: 'next_turn' }
  | { type: 'set_stat'; actorId: string; statId: string; value: number }
  | { type: 'kill'; actorId: string }
  | { type: 'stabilize'; actorId: string }
  | {
      type: 'check';
      actorId: string;
      /** Template stat id; for actors with a character sheet also an SRD ability (str/strength) or skill id. */
      statId?: string;
      /** Skill id (e.g. 'stealth') — uses the character sheet modifier. */
      skillId?: string;
      /** Saving throw instead of an ability check (character sheets only). */
      save?: boolean;
      dc?: number;
      proficient?: boolean;
      mode?: 'normal' | 'advantage' | 'disadvantage';
    }
  | { type: 'roll_dice'; notation: string; actorId?: string; reason?: string }
  | {
      /** Roll straight from a character sheet: checks, saves, skills, attacks, damage, spells. */
      type: 'sheet_roll';
      actorId: string;
      kind: 'ability' | 'save' | 'skill' | 'initiative' | 'attack' | 'damage' | 'spell_attack' | 'spell_damage' | 'spell_heal';
      key?: string;
      mode?: 'normal' | 'advantage' | 'disadvantage';
      crit?: boolean;
      dc?: number;
    }
  | {
      /** Weapon attack using the attacker's sheet: to-hit vs target AC, then damage on a hit. */
      type: 'attack';
      actorId: string;
      targetId: string;
      attackId?: string;
      mode?: 'normal' | 'advantage' | 'disadvantage';
    };

export interface GeneratedCharacterDraft {
  name: string;
  concept?: string;
  description?: string;
  kind?: ActorKind;
  stats?: Record<string, number>;
  resources?: Record<string, { current: number; max?: number | null }>;
  inventory?: Array<{
    name: string;
    categoryId: string;
    description?: string;
    quantity?: number;
    equipped?: boolean;
    properties?: ItemProperties;
  }>;
}

export interface GeneratedWorldDraft {
  name: string;
  setting: {
    title?: string;
    summary: string;
    tone?: string;
    era?: string;
  };
  characters: GeneratedCharacterDraft[];
  npcs: GeneratedCharacterDraft[];
  items?: Array<{
    name: string;
    categoryId: string;
    description?: string;
    properties?: ItemProperties;
  }>;
}

export type ContentRating = 'teen' | 'mature';

export type GameStatus = 'lobby' | 'playing' | 'ended';

export interface LlmUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
}

export interface GameRecord {
  id: string;
  inviteCode: string;
  worldId: string;
  sessionId: string;
  hostPlayerId: string;
  contentRating: ContentRating;
  turnMode: string;
  status: GameStatus;
  turnRound: number;
  campaignSummary: string;
  createdAt: string;
  updatedAt: string;
}

export interface GameMemberRecord {
  id: string;
  gameId: string;
  playerId: string;
  displayName: string;
  token: string;
  isHost: boolean;
  actorId: string | null;
  createdAt: string;
}

export interface StoryBeat {
  id: string;
  gameId: string;
  sessionId: string;
  at: string;
  kind: 'narration' | 'action' | 'system' | 'roll' | 'join';
  speaker: string | null;
  text: string;
  payload: unknown;
}

export interface RollLogEntry {
  id: string;
  gameId: string;
  sessionId: string;
  at: string;
  actorId: string | null;
  notation: string;
  result: unknown;
  summary: string;
}

export interface UsageTotals {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  estimatedCostUsd: number;
  calls: number;
}

export interface NarratorTurnResult {
  narration: string;
  applied: AppliedAction[];
  rejected?: { code: string; message: string; details?: unknown };
  retries: number;
  summary: string;
  version: number;
  usage: LlmUsage;
}


export type SaveKind = 'manual' | 'auto';

export interface SavePointRecord {
  id: string;
  sessionId: string;
  gameId: string | null;
  name: string;
  kind: SaveKind;
  createdAt: string;
  createdBy: string | null;
  createdByMemberId: string | null;
  sessionVersion: number;
}

export interface SavedActorState {
  record: ActorRecord;
  resources: ResourceValue[];
  conditions: ConditionInstance[];
  inventory: InventoryInstance[];
}

export interface SavedIntent {
  id: string;
  gameId: string;
  sessionId: string;
  round: number;
  memberId: string;
  actorId: string | null;
  text: string;
  createdAt: string;
}

export interface SaveSnapshot {
  capturedAt: string;
  session: SessionRecord;
  world: Pick<WorldRecord, 'id' | 'name' | 'concept' | 'settingSummary' | 'templateId'>;
  game: Pick<GameRecord, 'id' | 'status' | 'turnRound' | 'campaignSummary'>;
  members: Array<{ id: string; actorId: string | null }>;
  actors: SavedActorState[];
  itemDefs: ItemDefRecord[];
  encounters: EncounterRecord[];
  storyBeats: StoryBeat[];
  rolls: RollLogEntry[];
  intents: SavedIntent[];
  lastStoryBeatId: string | null;
  /** Character sheets (added in migration 004; absent in older saves). */
  characterSheets?: Array<{
    actorId: string;
    worldId: string;
    playerId: string | null;
    state: unknown;
    createdAt: string;
    updatedAt: string;
  }>;
}

export interface SavePointDetail extends SavePointRecord {
  snapshot: SaveSnapshot;
}

export interface ContinueCampaign {
  gameId: string;
  inviteCode: string;
  worldName: string;
  status: GameStatus;
  turnRound: number;
  updatedAt: string;
  you: { displayName: string; isHost: boolean };
  latestSave: SavePointRecord | null;
}
