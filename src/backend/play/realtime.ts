export type RealtimeHandler = (event: RealtimeEvent) => void;

export interface RealtimeEvent {
  type: string;
  gameId: string;
  at: string;
  payload?: unknown;
}

/**
 * In-process pub/sub for a game's Web clients (SSE or tests).
 * Subscribers are dropped if they throw; reconnects simply subscribe again.
 */
export class RealtimeHub {
  private readonly rooms = new Map<string, Set<RealtimeHandler>>();

  subscribe(gameId: string, handler: RealtimeHandler): () => void {
    let set = this.rooms.get(gameId);
    if (!set) {
      set = new Set();
      this.rooms.set(gameId, set);
    }
    set.add(handler);
    return () => {
      set!.delete(handler);
      if (set!.size === 0) this.rooms.delete(gameId);
    };
  }

  subscriberCount(gameId: string): number {
    return this.rooms.get(gameId)?.size ?? 0;
  }

  broadcast(gameId: string, type: string, payload?: unknown): number {
    const event: RealtimeEvent = {
      type,
      gameId,
      at: new Date().toISOString(),
      payload,
    };
    const set = this.rooms.get(gameId);
    if (!set || set.size === 0) return 0;
    let delivered = 0;
    for (const handler of [...set]) {
      try {
        handler(event);
        delivered += 1;
      } catch {
        set.delete(handler);
      }
    }
    if (set.size === 0) this.rooms.delete(gameId);
    return delivered;
  }
}
