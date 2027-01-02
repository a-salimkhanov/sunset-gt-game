import type { Refusal, RefusalAnswer } from '../src/net/types';

const STATUS: Record<Refusal, number> = { 'signed-out': 401, 'nickname-taken': 409, 'nickname-bad': 422, 'too-big': 413, bad: 400, 'too-often': 429, conflict: 409 };

const HEADERS = { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'X-Robots-Tag': 'noindex' };

/** `text` is JSON already. */
export const raw = (text: string, status = 200): Response => new Response(text, { status, headers: { ...HEADERS, 'Content-Type': 'application/json' } });
export const json = (data: unknown, status = 200): Response => raw(JSON.stringify(data), status);
export const empty = (status: number): Response => new Response(null, { status, headers: HEADERS });
export const refuse = (refusal: Refusal): Response => json({ refusal } satisfies RefusalAnswer, STATUS[refusal]);

/** The body, or null when it is longer than it may be. A length that was promised counts for nothing. */
export async function read(request: Request, most: number): Promise<Uint8Array | null> {
  if (Number(request.headers.get('Content-Length')) > most) return null;
  const parts: Uint8Array[] = [];
  let size = 0;
  const reader = request.body?.getReader();
  for (let next = await reader?.read(); next?.value; next = await reader!.read()) {
    size += next.value.length;
    if (size > most) {
      await reader!.cancel();
      return null;
    }
    parts.push(next.value);
  }
  const out = new Uint8Array(size);
  let at = 0;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

/** An object in JSON, or null. */
export function bag(bytes: Uint8Array): Record<string, unknown> | null {
  try {
    const v: unknown = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
    return typeof v === 'object' && v && !Array.isArray(v) ? (v as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

const base64url = (bytes: Uint8Array): string => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
/** 256 random bits, safe in a cookie and in an address. */
export const secret = (): string => base64url(crypto.getRandomValues(new Uint8Array(32)));
export const sha256 = async (text: string): Promise<Uint8Array> => new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
export const fingerprint = async (text: string): Promise<string> => base64url(await sha256(text));
