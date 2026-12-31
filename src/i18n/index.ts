import { PREFIX, load, save } from '../core/storage';
import { en } from './en';
import type { Texts } from './texts';

export { stop } from './numbers';
export type { Pair, Texts } from './texts';

/** The name of the game, the same everywhere. */
export const TITLE = 'Sunset GT';

export const LANGS = ['en', 'ru', 'az', 'tr'] as const;
export type Lang = (typeof LANGS)[number];
/** Every language in its own words: whoever is lost finds the way back. */
export const LANG_NAMES: Readonly<Record<Lang, string>> = { en: 'English', ru: 'Русский', az: 'Azərbaycanca', tr: 'Türkçe' };

/** Only the language of the player is loaded. English comes with the game, so nothing can leave a screen without words. */
const FILES: Readonly<Record<Lang, () => Promise<Texts>>> = {
  en: () => Promise.resolve(en),
  ru: async () => (await import('./ru')).ru,
  az: async () => (await import('./az')).az,
  tr: async () => (await import('./tr')).tr,
};

const KEY = 'lang';
/** Its entry in localStorage, to hear of a change in another tab. */
export const LANG_KEY = PREFIX + KEY;

/**
 * All texts in the language of now. It is replaced as a whole, so read `T.x` where the text is shown and never keep a part
 * of it: a constant at the top of a module would stay in the first language.
 */
export let T: Texts = en;
export let lang: Lang = 'en';
/** The last one asked for: files may arrive in another order. */
let wanted: Lang = lang;
const listeners = new Set<() => void>();

const known = (v: unknown): v is Lang => (LANGS as readonly unknown[]).includes(v);

/** What the player has chosen in the settings, or null. */
export const chosen = (): Lang | null => {
  const v = load<unknown>(KEY, null);
  return known(v) ? v : null;
};

/** A choice always wins. Without one it is the language of the browser if it is one of ours, otherwise English. */
export const preferred = (browser = navigator.language): Lang => {
  const own = browser.toLowerCase().split('-')[0];
  return chosen() ?? (known(own) ? own : 'en');
};

/** Switches the texts and tells everybody who shows some. Rejects when the file cannot be had; the old language stays. */
export async function speak(l: Lang): Promise<void> {
  wanted = l;
  let texts: Texts;
  try {
    texts = await FILES[l]();
  } catch (e) {
    if (wanted === l) wanted = lang;
    throw e;
  }
  if (wanted !== l) return;
  T = texts;
  lang = l;
  // For screen readers, and for i and İ wherever the browser changes the case.
  if (typeof document !== 'undefined') document.documentElement.lang = l;
  for (const fn of listeners) fn();
}

/** The next language in the list, kept for the next visit once it is there. */
export async function turnLanguage(dir: number): Promise<void> {
  const l = LANGS[(LANGS.indexOf(wanted) + dir + LANGS.length) % LANGS.length];
  await speak(l);
  if (lang === l) save(KEY, l);
}

/** Calls `fn` after every change of the language. Returns the way to stop it. */
export function onLanguage(fn: () => void): () => void {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

export const number = (v: number): string => T.number(v);
export const money = (v: number): string => T.money(v);
