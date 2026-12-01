/**
 * Runs one piece of work per key at a time. Callers that ask for the same key while the work
 * is running all get the same result; nothing is run twice. The key is forgotten when the
 * work ends, whether it succeeded or failed, so a later call starts fresh. Pure.
 *
 * It works inside one server process. Two processes can still do the same work at once; the
 * database's unique index on the stored result settles that (see catalogImageStore).
 */
export function createSingleFlight<T>(): (key: string, work: () => Promise<T>) => Promise<T> {
  const running = new Map<string, Promise<T>>();
  return (key, work) => {
    const existing = running.get(key);
    if (existing) return existing;
    const started = (async () => work())().finally(() => {
      running.delete(key);
    });
    running.set(key, started);
    return started;
  };
}
