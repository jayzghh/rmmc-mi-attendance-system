/**
 * Sequenced + deduped refresh coordinator (pure, no React).
 *
 * Production path for useInboxRemote.refresh(): regression tests import this
 * exact module, so the dedupe/stale behavior below IS the shipped behavior.
 *
 * - Overlapping refresh() calls share ONE in-flight network batch instead of
 *   flooding Supabase with duplicates.
 * - A slower earlier batch never overwrites a newer batch (generation guard);
 *   stale results resolve to null and callers keep current state.
 * - Failures resolve to null (callers keep previous items); the promise
 *   always settles so loading finishes and never retries by itself.
 * - invalidate() marks any in-flight batch stale (session change/sign-out).
 */

export type InboxBatch<T> = {
  received: T;
  sent: T;
};

export function createRefreshCoordinator<T>() {
  let seq = 0;
  let inFlight: Promise<InboxBatch<T> | null> | null = null;

  async function refresh(load: () => Promise<InboxBatch<T>>): Promise<InboxBatch<T> | null> {
    // Share the in-flight batch instead of sending a duplicate.
    if (inFlight) return inFlight;
    const mySeq = (seq += 1);
    inFlight = (async (): Promise<InboxBatch<T> | null> => {
      try {
        const batch = await load();
        if (mySeq !== seq) return null;
        return batch;
      } catch {
        return null;
      } finally {
        if (mySeq === seq) inFlight = null;
      }
    })();
    return inFlight;
  }

  function invalidate() {
    seq += 1;
    inFlight = null;
  }

  function currentSeq() {
    return seq;
  }

  return { refresh, invalidate, currentSeq };
}

export type SharedInboxCoordinator<T> = ReturnType<typeof createRefreshCoordinator<T>>;

const MAX_SHARED = 10;

const sharedCoordinators = new Map<string, SharedInboxCoordinator<never>>();

/**
 * One coordinator per session UUID shared across hook instances (header +
 * overlay). Concurrent refreshes from different mounted components share a
 * single network batch instead of each sending duplicates.
 */
export function getSharedInboxCoordinator<T>(sessionUid: string): SharedInboxCoordinator<T> {
  const uid = (sessionUid || "").trim();
  let existing = sharedCoordinators.get(uid) as SharedInboxCoordinator<T> | undefined;
  if (!existing) {
    existing = createRefreshCoordinator<T>();
    sharedCoordinators.set(uid, existing as SharedInboxCoordinator<never>);
    while (sharedCoordinators.size > MAX_SHARED) {
      const oldest = sharedCoordinators.keys().next();
      if (oldest.done) break;
      sharedCoordinators.delete(oldest.value);
    }
  }
  return existing;
}
