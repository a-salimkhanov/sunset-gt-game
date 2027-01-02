/** Longer than this nobody waits, ms. */
const PATIENCE = 20_000;
/** A page that closes may still finish requests of 64 KB in all. */
const PARTING = 60_000;

/** One question to the server. Null is "no answer": no connection, or it took too long. */
export type Ask = (method: string, path: string, body?: string | Uint8Array) => Promise<Response | null>;

export const ask: Ask = async (method, path, body) => {
  try {
    // From `origin`: a page that was opened with the login in its address may not ask for anything relative to it.
    return await fetch(`${location.origin}/api/${path}`, {
      method,
      body: body as BodyInit | undefined,
      cache: 'no-store',
      // What is on its way when the page closes still arrives.
      keepalive: !!body && body.length < PARTING,
      signal: AbortSignal.timeout(PATIENCE),
    });
  } catch {
    return null;
  }
};

/** What an answer says, or null when it is not JSON: a plain host may send its front page for everything. */
export const told = async <T>(answer: Response | null): Promise<T | null> => {
  try {
    return answer?.headers.get('Content-Type')?.startsWith('application/json') ? ((await answer.json()) as T) : null;
  } catch {
    return null;
  }
};
