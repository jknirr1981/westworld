/**
 * Registry of open Server-Sent Events responses so the process can end them
 * cleanly on shutdown (otherwise app.close() would wait forever on live streams).
 */
export type SseCloser = () => void;

const open = new Set<SseCloser>();

export function registerSseConnection(close: SseCloser): () => void {
  open.add(close);
  return () => {
    open.delete(close);
  };
}

export function openSseConnectionCount(): number {
  return open.size;
}

/** End every open SSE stream. Returns how many were closed. */
export function closeAllSseConnections(): number {
  const closers = [...open];
  open.clear();
  for (const close of closers) {
    try {
      close();
    } catch {
      // Already closed.
    }
  }
  return closers.length;
}
