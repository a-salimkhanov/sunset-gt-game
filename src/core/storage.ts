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

/** False while the browser refuses to keep anything: storage blocked or full. */
export let saving = true;

export function save(key: string, value: unknown): void {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
    saving = true;
  } catch {
    // The value lives until the page closes; the career screens say so.
    saving = false;
  }
}

export function erase(key: string): void {
  try {
    localStorage.removeItem(PREFIX + key);
  } catch {
    // Storage is blocked: nothing was saved either.
  }
}
