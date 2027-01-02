/** localStorage behind try/catch: private windows and blocked storage must not break the game. */
export const PREFIX = 'sunset-gt.';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    return raw === null ? fallback : (JSON.parse(raw) as T);
  } catch {
    return fallback;
  }
}

/** Everybody who wants to hear what this tab changes. Other tabs hear of it through the `storage` event. */
const listeners = new Set<(key: string, gone: boolean) => void>();
export function onSave(fn: (key: string, gone: boolean) => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

/** False while the browser refuses to keep anything: storage blocked or full. */
export let saving = true;

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    saving = true;
    for (const fn of listeners) fn(key, false);
  } catch {
    // The value lives until the page closes; the career screens say so.
    saving = false;
  }
}

export function erase(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
    for (const fn of listeners) fn(key, true);
  } catch {
    // Storage is blocked: nothing was saved either.
  }
}
