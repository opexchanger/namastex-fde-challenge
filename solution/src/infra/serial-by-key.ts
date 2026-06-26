/**
 * Per-key serial lane — guarantees at most one task runs at a time for each key.
 *
 * Used by the inbound webhook adapter to serialize turns per lead (R9). Each call
 * to `enqueue(key, task)` chains `task` onto the key's tail so tasks for the same
 * key execute sequentially. Different keys run concurrently (no cross-key blocking).
 *
 * DESIGN NOTES
 * - Errors are isolated: a rejected task does not break the chain — the next
 *   queued task still runs (`.then(task, task)` pattern).
 * - No memory leak: the map entry is deleted when a key's chain drains
 *   (compare-and-delete guards against a new enqueue racing with cleanup).
 * - In-memory only. Known boundaries:
 *     • A crash mid-queue loses pending turns.
 *     • Two server instances each keep their own lane (no cross-instance serialization).
 *   For durability / multi-instance, replace with a DB-backed queue + worker.
 */

const lanes = new Map<string, Promise<unknown>>();

/**
 * Enqueue an async `task` to run serially under the given `key`.
 * Returns the task's own promise (resolves/rejects with the task's value).
 */
export function enqueue<T>(key: string, task: () => Promise<T>): Promise<T> {
  const prev = lanes.get(key) ?? Promise.resolve();

  // Chain: task runs after prev settles, regardless of prev's outcome.
  const next = prev.then(task, task);

  lanes.set(key, next);

  // Cleanup: remove the entry when the chain drains.
  // Compare-and-delete: only remove if no new task was enqueued after us.
  next.then(
    () => {
      if (lanes.get(key) === next) lanes.delete(key);
    },
    () => {
      if (lanes.get(key) === next) lanes.delete(key);
    },
  );

  return next;
}
