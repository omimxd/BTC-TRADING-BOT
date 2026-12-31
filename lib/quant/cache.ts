type Entry = { at: number; value: unknown }

const g = globalThis as typeof globalThis & { __quantMemo?: Map<string, Entry> }
const store = (g.__quantMemo ??= new Map<string, Entry>())

/** Small in-process TTL cache so repeated dashboard/API calls do not recompute the whole pipeline. */
export function memo<T>(key: string, ttlMs: number, compute: () => T): T {
  const hit = store.get(key)
  if (hit && Date.now() - hit.at < ttlMs) return hit.value as T
  const value = compute()
  store.set(key, { at: Date.now(), value })
  return value
}

export function invalidateMemo(prefix?: string) {
  if (!prefix) {
    store.clear()
    return
  }
  for (const key of store.keys()) {
    if (key.startsWith(prefix)) store.delete(key)
  }
}
